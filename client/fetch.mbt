///|
extern "js" fn valid_collection(url : String) -> Bool =
  #| url => {
  #|   try {
  #|     const u = new URL(url)
  #|     return /^https?:\/\/[^/?#]+\//i.test(url) && !/[?#\\\s]/.test(url) &&
  #|       !u.username && !u.password && u.pathname.endsWith('/')
  #|   } catch { return false }
  #| }

///|
extern "js" fn resolve(collection : String, path : String) -> String =
  #| (collection, path) => new URL(collection).origin + path

///|
priv struct RawResponse {
  status : Int
  etag : String
  stream : @js_async.JsReadableStream
}

///|
extern "js" fn fetch(req : Request, auth : String, signal : @js_async.AbortSignal) -> @js_async.Promise[RawResponse] =
  #| async (req, auth, signal) => {
  #|   const headers = {}
  #|   if (auth) headers.Authorization = auth
  #|   if (req.depth) {
  #|     headers.Depth = req.depth
  #|     headers['Content-Type'] = 'application/xml; charset=utf-8'
  #|   }
  #|   if (req.if_match) headers['If-Match'] = req.if_match
  #|   const r = await fetch(req.url, { method: req.verb, headers,
  #|     body: req.body || undefined, redirect: 'error', signal })
  #|   return {status: r.status, etag: r.headers.get('etag') || '',
  #|     stream: r.body || new ReadableStream({start(c) { c.close() }})}
  #| }

///|
pub fn fetch_transport(authorization~ : String = "", timeout_ms~ : Int = 15000) -> Transport {
  {send: req => {
    if timeout_ms < 1 { raise InvalidConfig("timeout_ms must be positive") }
    @async.with_timeout(timeout_ms, () => {
      let ctl = @js_async.AbortController()
      errdefer ctl.abort()
      let res = fetch(req,authorization,ctl.signal()).wait(abort_controller=ctl)
      let stream = @js_async.ReadableStream::from_js(res.stream)
      defer stream.close()
      let body = Buffer()
      while stream.read() is Some(chunk) {
        if chunk.length() > req.max_bytes - body.length() { raise Limit(req.url) }
        body.write_bytesview(chunk)
      }
      {status:res.status,etag:res.etag,body:body.to_bytes()}
    },error=Timeout(req.url))
  }}
}

///|
pub fn basic_auth(user : String, password : String) -> String {
  "Basic " + @base64.encode(@utf8.encode(user + ":" + password))
}
