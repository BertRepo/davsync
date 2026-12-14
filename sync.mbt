///| DavSync owns protocol decisions; the host owns only HTTP and durable bytes.
pub(all) suberror SyncError { Invalid(String)
  AuthenticationFailed(Int)
  ETagMismatch(String)
  MissingResource(String)
  LimitExceeded(String)
} derive(Debug)

///|
pub(all) struct Change {
  href : String
  etag : String
  deleted : Bool
} derive(Debug, Eq, ToJson, @json.FromJson)

///|
pub(all) struct Batch {
  token : String
  changes : Array[Change]
  truncated : Bool
} derive(Debug, Eq, ToJson, @json.FromJson)

///| Raw ICS is base64 so JSON cannot normalize CRLF or arbitrary octets.
pub(all) struct Resource {
  href : String
  etag : String
  body : String
} derive(Debug, Eq, ToJson, @json.FromJson)

///|
pub(all) struct Snapshot {
  token : String
  resources : Array[Resource]
} derive(Debug, Eq, ToJson, @json.FromJson)

///|
fn children(e : @webdav.XmlElement, name : String) -> Array[@webdav.XmlElement] {
  e.content.filter_map(fn(c) {
    match c {
      Element(x) => if x.uri == "DAV:" && x.name == name { Some(x) } else { None }
      _ => None
    }
  })
}

///|
fn text(e : @webdav.XmlElement, name : String) -> String {
  let xs = children(e, name)
  if xs.length() == 1 { xs[0].text_content() } else { "" }
}

///|
fn status(s : String, n : String) -> Bool {
  let parts = s.split(" ").collect()
  parts.length() >= 3 && (parts[0] == "HTTP/1.1" || parts[0] == "HTTP/1.0") && parts[1] == n && !s.contains("\r") && !s.contains("\n")
}

///| Root token and DAV namespace are deliberately handled independently of prefixes.
pub fn parse_report(xml : String, collection : String) -> Batch raise {
  if xml.length() > 2097152 { raise Invalid("XML exceeds 2 MiB") }
  let root = @webdav.parse_xml(xml)
  if root.uri != "DAV:" || root.name != "multistatus" {
    raise Invalid("expected DAV multistatus")
  }
  let tokens = children(root, "sync-token")
  if tokens.length() > 1 { raise Invalid("duplicate sync-token") }
  let token = text(root, "sync-token")
  if token.length() > 8192 { raise Invalid("token too large") }
  let changes : Array[Change] = []
  let collection_identity = canonical_href(collection,collection)
  let seen : Map[String, Bool] = {}
  let mut truncated = false
  for response in children(root, "response") {
    let href = canonical_href(text(response, "href"),collection)
    if href == "" || href.length() > 8192 { raise Invalid("invalid href") }
    let direct = text(response, "status")
    let statuses = children(response, "status")
    let props = children(response, "propstat")
    if statuses.length() > 0 && (statuses.length() != 1 || direct == "" || props.length() > 0) {
      raise Invalid("ambiguous response status")
    }
    if href == collection_identity {
      if status(direct, "507") { truncated = true }
      else if direct != "" && !status(direct, "200") { raise Invalid("collection failure") }
      continue
    }
    if changes.length() >= 10000 { raise Invalid("too many resources") }
    if seen.contains(href) { raise Invalid("duplicate href") }
    seen[href] = true
    if status(direct, "404") {
      changes.push({ href, etag: "", deleted: true })
      continue
    }
    if direct != "" && !status(direct, "200") { raise Invalid("resource failure") }
    let mut etag = ""
    let mut is_collection = false
    for ps in props {
      if status(text(ps, "status"), "200") {
        for prop in children(ps, "prop") {
          let candidate = text(prop, "getetag")
          if children(prop, "getetag").length() > 1 || (candidate != "" && etag != "" && candidate != etag) {
            raise Invalid("ambiguous ETag")
          }
          if candidate != "" { etag = candidate }
          for rt in children(prop, "resourcetype") {
            if children(rt, "collection").length() > 0 { is_collection = true }
          }
        }
      }
    }
    if is_collection { continue }
    if etag == "" || etag.length() > 8192 { raise Invalid("missing successful ETag; propstat 404 is not deletion") }
    ignore(write_condition(etag))
    changes.push({ href, etag, deleted: false })
  }
  if truncated && token == "" { raise Invalid("truncated report without continuation token") }
  { token, changes, truncated }
}

///| Detect only the expanded DAV valid-sync-token error, not arbitrary HTTP 403.
pub fn invalid_token(xml : String) -> Bool {
  try {
    if xml.length() > 2097152 { return false }
    let e = @webdav.parse_xml(xml)
    e.uri == "DAV:" && e.name == "error" && children(e, "valid-sync-token").length() == 1
  } catch { _ => false }
}

///|
fn escape(s : String) -> String {
  s.replace(old="&", new="&amp;").replace(old="<", new="&lt;").replace(old=">", new="&gt;").replace(old="\"", new="&quot;").replace(old="'", new="&apos;")
}

///|
pub fn report_request(token : String) -> String raise SyncError {
  if token.length() > 8192 { raise Invalid("token too large") }
  "<?xml version='1.0'?><D:sync-collection xmlns:D='DAV:'><D:sync-token>" + escape(token) + "</D:sync-token><D:sync-level>1</D:sync-level><D:prop><D:getetag/></D:prop></D:sync-collection>"
}

///| A full scan may remove old records only after all pages and GETs succeeded.
///| Any missing body, ETag race, truncation or budget overflow aborts the transaction.
pub fn commit(old : Snapshot, batch : Batch, fetched : Array[Resource], full : Bool) -> Snapshot raise SyncError {
  if batch.truncated { raise Invalid("complete scan barrier: continuation pending") }
  if batch.changes.length() > 10000 || fetched.length() > 10000 { raise Invalid("resource budget") }
  let bodies : Map[String, Resource] = {}
  let changes : Map[String, Change] = {}
  for c in batch.changes {
    if changes.contains(c.href) { raise Invalid("duplicate change") }
    changes[c.href] = c
  }
  for r in fetched {
    if bodies.contains(r.href) { raise Invalid("duplicate fetched href") }
    guard changes.get(r.href) is Some(c) && !c.deleted else { raise Invalid("unexpected GET") }
    bodies[r.href] = r
  }
  let next = []
  for r in old.resources {
    match changes.get(r.href) {
      None => if !full { next.push(r) }
      Some(c) if !c.deleted && c.etag == r.etag && !bodies.contains(r.href) => {
        ignore(write_condition(r.etag))
        bodies[r.href] = r
      }
      _ => ()
    }
  }
  for c in batch.changes {
    if c.deleted { continue }
    guard bodies.get(c.href) is Some(r) else { raise MissingResource(c.href) }
    if r.etag != c.etag { raise ETagMismatch(c.href) }
    next.push(r)
  }
  if next.length() > 10000 { raise LimitExceeded("snapshot resources") }
  let mut total = 0
  for r in next {
    if r.body.length() > 1398104 { raise Invalid("ICS exceeds 1 MiB encoded budget") }
    total += r.body.length()
    if total > 89478488 { raise Invalid("snapshot exceeds 64 MiB body budget") }
  }
  { token: batch.token, resources: next }
}

///| Conditional writes never silently overwrite. The host must send this exact header.
pub fn write_condition(etag : String) -> String raise SyncError {
  if etag.length() < 2 || etag.has_prefix("W/") || etag.contains("\r") || etag.contains("\n") || !etag.has_prefix("\"") || !etag.has_suffix("\"") {
    raise Invalid("a strong quoted ETag is required")
  }
  for i = 1; i < etag.length() - 1; i = i + 1 {
    let c = etag[i].to_int()
    if c < 33 || c == 34 || c == 127 || c > 255 { raise Invalid("invalid strong ETag") }
  }
  etag
}
