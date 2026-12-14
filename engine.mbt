///| Recoverable in-memory transaction. No partial page becomes a durable checkpoint.
pub(all) struct Session {
  old : Snapshot
  full : Bool
  fallback : Bool
  token : String
  changes : Array[Change]
  pages : Int
  phase : String
} derive(Debug, ToJson, @json.FromJson)

///|
pub fn begin(old : Snapshot) -> Session {
  {old, full:old.token == "", fallback:false, token:old.token, changes:[], pages:0, phase:"report"}
}

///| RFC6578 transition function: HTTP alone does not imply token invalidation.
pub fn accept_report(s : Session, http : Int, xml : String, collection : String) -> Session raise {
  if s.phase != "report" { raise Invalid("unexpected REPORT in phase " + s.phase) }
  if s.pages >= 64 { raise Invalid("page budget exceeded") }
  let pages = s.pages + 1
  if !s.fallback && (http == 403 || http == 412) && invalid_token(xml) {
    if s.full { raise Invalid("server rejected initial sync token") }
    return {old:s.old,full:true,fallback:false,token:"",changes:[],pages,phase:"report"}
  }
  if !s.fallback && (http == 405 || http == 501) {
    return {old:s.old,full:true,fallback:true,token:"",changes:[],pages,phase:"report"}
  }
  if http == 401 || http == 403 { raise AuthenticationFailed(http) }
  if http != 207 { raise Invalid("listing HTTP " + http.to_string()) }
  let b = parse_report(xml,collection)
  if !s.fallback && b.token == "" { raise Invalid("REPORT missing sync-token") }
  if s.token == "" && b.changes.any(c => c.deleted) {
    if s.fallback { raise Invalid("unexpected deletion in PROPFIND") }
    // Radicale can include tombstones in an initial REPORT. Confirm membership separately.
    return {old:s.old,full:true,fallback:true,token:"",changes:[],pages,phase:"report"}
  }
  let updated : Map[String, Bool] = {}
  for c in b.changes { updated[c.href] = true }
  let changes = s.changes.filter(c => !updated.contains(c.href))
  for c in b.changes { changes.push(c) }
  if changes.length() > 10000 { raise Invalid("resource budget exceeded") }
  if b.truncated && (s.fallback || b.token == s.token) {
    raise Invalid("continuation did not advance")
  }
  {
    old:s.old,full:s.full,fallback:s.fallback,
    token:if s.fallback {""} else {b.token}, changes,pages,
    phase:if b.truncated {"report"} else {"fetch"},
  }
}

///|
pub fn finish(s : Session, fetched : Array[Resource]) -> Snapshot raise SyncError {
  if s.phase != "fetch" { raise Invalid("complete scan barrier: report not complete") }
  commit(s.old,{token:s.token,changes:s.changes,truncated:false},fetched,s.full)
}
