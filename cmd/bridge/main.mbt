///|
extern "js" fn input() -> String = "() => globalThis.__davsyncInput"
///|
extern "js" fn output(s : String) -> Unit = "(s) => { globalThis.__davsyncOutput = s }"
///|
struct Request {
  op : String
  xml : String
  collection : String
  old : @core.Snapshot
  batch : @core.Batch
  fetched : Array[@core.Resource]
  full : Bool
  token : String
  session : @core.Session
  status : Int
} derive(@json.FromJson)
///|
fn main {
  try {
    let r : Request = @json.from_json(@json.parse(input()))
    let result : Json = match r.op {
      "begin" => @json.ToJson::to_json(@core.begin_at(r.old,r.collection))
      "accept" => @json.ToJson::to_json(@core.accept_report(r.session,r.status,r.xml,r.collection))
      "plan" => {
        let p = @core.plan(r.session)
        ({"fetch": @json.ToJson::to_json(p.fetch), "reused": p.reuse.length(), "removed": p.remove.length()} : Json)
      }
      "finish" => @json.ToJson::to_json(@core.finish(r.session,r.fetched))
      "parse" => @json.ToJson::to_json(@core.parse_report(r.xml, r.collection))
      "invalid-token" => @json.ToJson::to_json(@core.invalid_token(r.xml))
      "request" => @json.ToJson::to_json(@core.report_request(r.token))
      "condition" => @json.ToJson::to_json(@core.write_condition(r.token))
      "commit" => @json.ToJson::to_json(@core.commit(r.old, r.batch, r.fetched, r.full))
      _ => { "error": "unknown operation" }
    }
    output(({ "ok": result } : Json).stringify())
  } catch {
    @core.AuthenticationFailed(status) => output(({"error":"listing HTTP " + status.to_string(),"code":"AUTH"} : Json).stringify())
    @core.ETagMismatch(href) => output(({"error":"ETag mismatch: " + href,"code":"CONFLICT"} : Json).stringify())
    @core.MissingResource(href) => output(({"error":"missing GET: " + href,"code":"MISSING"} : Json).stringify())
    @core.LimitExceeded(name) => output(({"error":name,"code":"LIMIT"} : Json).stringify())
    @core.Invalid(message) => output(({ "error": message } : Json).stringify())
    e => output(({ "error": e.to_string() } : Json).stringify())
  }
}
