///| Canonical identity is an origin-checked, encoded absolute path.
///| Percent-encoded unreserved octets collapse; reserved octets retain their meaning.
fn ascii_lower(s : String) -> String {
  let out = StringBuilder()
  for c in s {
    out.write_char(if c >= 'A' && c <= 'Z' { (c.to_int()+32).unsafe_to_char() } else {c})
  }
  out.to_string()
}
///|
fn url_parts(s : String) -> (String,String) raise SyncError {
  if s.has_prefix("/") && !s.has_prefix("//") { return ("",s) }
  let xs = s.split("/").collect()
  if xs.length() < 4 || (ascii_lower(xs[0].to_owned()) != "http:" && ascii_lower(xs[0].to_owned()) != "https:") || xs[1] != "" || xs[2] == "" || xs[2].contains("@") {
    raise Invalid("absolute HTTP URI or absolute path required")
  }
  let scheme = ascii_lower(xs[0].to_owned())
  let mut authority = ascii_lower(xs[2].to_owned())
  if (scheme == "http:" && authority.has_suffix(":80")) || (scheme == "https:" && authority.has_suffix(":443")) {
    let segments = authority.split(":").collect()
    // Only strip a default port from a non-IPv6 authority.
    if segments.length() == 2 { authority = segments[0].to_owned() }
  }
  let out = StringBuilder()
  for i in 3..<xs.length() {out.write_string("/");out.write_string(xs[i].to_owned())}
  (scheme + "//" + authority,out.to_string())
}
///|
fn hex_digit(c : Char) -> Int {
  if c >= '0' && c <= '9' {c.to_int()-48}
  else if c >= 'A' && c <= 'F' {c.to_int()-55}
  else if c >= 'a' && c <= 'f' {c.to_int()-87}
  else {-1}
}
///|
fn canonical_path(path : String) -> String raise SyncError {
  if path.length() > 8192 || path.contains("?") || path.contains("#") || path.contains("\\") || path.contains("//") {raise Invalid("ambiguous href path")}
  let bytes = @utf8.encode(path)
  let hex = "0123456789ABCDEF".to_array()
  let out = StringBuilder()
  let mut i = 0
  while i < bytes.length() {
    let mut n = bytes[i].to_int()
    let encoded = n == 37
    if encoded {
      if i+2 >= bytes.length() {raise Invalid("malformed href escape")}
      let hi = hex_digit(bytes[i+1].to_int().unsafe_to_char())
      let lo = hex_digit(bytes[i+2].to_int().unsafe_to_char())
      if hi < 0 || lo < 0 {raise Invalid("malformed href escape")}
      n = hi*16+lo
      if n == 47 || n == 92 || n == 37 {raise Invalid("encoded separator or nested escape")}
      i += 2
    }
    if n < 32 || n == 127 {raise Invalid("href control byte")}
    let unreserved = (n >= 65 && n <= 90) || (n >= 97 && n <= 122) || (n >= 48 && n <= 57) || n == 45 || n == 46 || n == 95 || n == 126
    if unreserved || (!encoded && n == 47) || (!encoded && n < 128 && ":@!$&'()*+,;=".contains(n.unsafe_to_char().to_string())) {
      out.write_char(n.unsafe_to_char())
    } else {out.write_string("%");out.write_char(hex[n/16]);out.write_char(hex[n%16])}
    i += 1
  }
  let result = out.to_string()
  for segment in result.split("/") {
    if segment == "." || segment == ".." {raise Invalid("href traversal")}
  }
  result
}
///|
pub fn canonical_href(href : String, collection : String) -> String raise SyncError {
  let (origin,base) = url_parts(collection)
  let (remote,path) = url_parts(href)
  if remote != "" && remote != origin {raise Invalid("cross-origin href")}
  let base = canonical_path(base)
  let path = canonical_path(path)
  if !base.has_suffix("/") || !path.has_prefix(base) {raise Invalid("href escapes configured collection")}
  path
}
///| Upgrade snapshot identities at the same boundary used for response and GET identities.
pub fn begin_at(old : Snapshot, collection : String) -> Session raise SyncError {
  let resources : Array[Resource] = []
  let seen : Map[String, Bool] = {}
  for r in old.resources {
    let href = canonical_href(r.href,collection)
    if seen.contains(href) {raise Invalid("duplicate canonical snapshot identity")}
    seen[href] = true
    resources.push({href,etag:r.etag,body:r.body})
  }
  begin({token:old.token,resources})
}
