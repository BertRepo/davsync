///|
#derive(Debug, ToJson)
pub struct SyncPlan {
  fetch : Array[Change]
  reuse : Array[Resource]
  remove : Array[String]
}

///| Only a complete listing can establish which cached resources disappeared.
pub fn plan(s : Session) -> SyncPlan raise SyncError {
  if s.phase != "fetch" { raise Invalid("listing incomplete") }
  let cached : Map[String, Resource] = {}
  for r in s.old.resources { cached[r.href] = r }
  let listed : Map[String, Bool] = {}
  let fetch = []
  let reuse = []
  let remove = []
  for c in s.changes {
    listed[c.href] = !c.deleted
    if c.deleted { continue }
    let strong = try { ignore(write_condition(c.etag)); true } catch { _ => false }
    match cached.get(c.href) {
      Some(r) if strong && r.etag == c.etag => reuse.push(r)
      _ => fetch.push(c)
    }
  }
  for r in s.old.resources {
    match listed.get(r.href) {
      Some(false) => remove.push(r.href)
      None if s.full => remove.push(r.href)
      _ => ()
    }
  }
  {fetch, reuse, remove}
}
