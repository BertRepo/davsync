///|
#derive(Debug)
pub(all) suberror ClientError {
  InvalidConfig(String)
  Busy
  Cancelled
  Network(String)
  Timeout(String)
  Http(String, String, Int)
  Conflict(String)
  Limit(String)
  Protocol(@dav.SyncError)
  InvalidResponse(String)
  Storage(String, String)
}

///|
pub(all) struct Request {
  verb : String
  url : String
  depth : String
  body : String
  if_match : String
  max_bytes : Int
}

///|
pub(all) struct Response {
  status : Int
  etag : String
  body : Bytes
}

///|
pub(all) struct Transport {
  send : async (Request) -> Response
}

///|
pub(all) struct Store {
  load : async (String) -> @dav.Snapshot?
  save : async (String, @dav.Snapshot) -> Unit
}

///|
fn copy_snapshot(s : @dav.Snapshot) -> @dav.Snapshot {
  { token: s.token, resources: s.resources.copy() }
}

///|
pub fn memory_store() -> Store {
  let cache : Map[String, @dav.Snapshot] = Map([])
  {
    load: url => cache.get(url).map(copy_snapshot),
    save: (url, snapshot) => cache[url] = copy_snapshot(snapshot),
  }
}

///|
#derive(Debug, Eq)
pub enum Progress {
  Listed(Int)
  Downloaded(Int, Int)
  Saving
}

///|
#derive(Debug)
pub struct SyncResult {
  snapshot : @dav.Snapshot
  full : Bool
  pages : Int
  requests : Int
  downloaded : Int
  reused : Int
  removed : Int
  downloaded_bytes : Int
}

///|
pub struct Client {
  priv collection : String
  priv transport : Transport
  priv store : Store
  priv concurrency : Int
  priv mut busy : Bool
  priv mut cancelled : Bool
}

///|
pub fn Client::new(collection : String, transport~ : Transport = fetch_transport(), store~ : Store = memory_store(), concurrency~ : Int = 4) -> Client raise ClientError {
  if !valid_collection(collection) {
    raise InvalidConfig("expected absolute HTTP(S) collection URL ending in /")
  }
  if concurrency < 1 || concurrency > 32 { raise InvalidConfig("concurrency must be 1..32") }
  ignore(@dav.canonical_href(collection, collection)) catch {
    e => raise Protocol(e)
  }
  {collection,transport,store,concurrency,busy:false,cancelled:false}
}

///| Cooperative cancellation stops new requests and prevents entering save.
pub fn Client::cancel(self : Client) -> Unit {
  if self.busy { self.cancelled = true }
}

///|
fn Client::check(self : Client) -> Unit raise ClientError {
  if self.cancelled || @async.is_being_cancelled() { raise Cancelled }
}

///|
async fn Client::send(self : Client, req : Request) -> Response raise ClientError {
  self.check()
  let res = (self.transport.send)(req) catch {
    ClientError::_ as e => raise e
    e => { self.check(); raise Network(e.to_string()) }
  }
  self.check()
  if res.body.length() > req.max_bytes { raise Limit(req.url) }
  res
}

///|
async fn Client::list(self : Client, s : @dav.Session) -> @dav.Session raise ClientError {
  let verb = if s.fallback { "PROPFIND" } else { "REPORT" }
  let body = if s.fallback {
    "<D:propfind xmlns:D='DAV:'><D:prop><D:getetag/><D:resourcetype/></D:prop></D:propfind>"
  } else {
    @dav.report_request(s.token) catch { e => raise Protocol(e) }
  }
  let res = self.send({verb,url:self.collection,depth:if s.fallback {"1"} else {"0"},body,if_match:"",max_bytes:2097152})
  let xml = @utf8.decode(res.body) catch {
    _ => if res.status != 207 { "" } else { raise InvalidResponse("invalid UTF-8 listing") }
  }
  @dav.accept_report(s,res.status,xml,self.collection) catch {
    e => {
      if res.status != 207 { raise Http(verb,self.collection,res.status) }
      match e {
        @dav.SyncError::_ as err => raise Protocol(err)
        _ => raise InvalidResponse(e.to_string())
      }
    }
  }
}

///|
async fn Client::get(self : Client, c : @dav.Change) -> Bytes raise ClientError {
  let url = resolve(self.collection,c.href)
  let etag = @dav.write_condition(c.etag) catch { e => raise Protocol(e) }
  let r = self.send({verb:"GET",url,depth:"",body:"",if_match:etag,max_bytes:1048576})
  if r.status == 412 || (r.status == 200 && r.etag != etag) { raise Conflict(c.href) }
  if r.status != 200 { raise Http("GET",url,r.status) }
  r.body
}

///|
pub async fn Client::sync(self : Client, progress~ : (Progress) -> Unit = _ => ()) -> SyncResult raise ClientError {
  if self.busy { raise Busy }
  self.busy = true
  self.cancelled = false
  defer { self.busy = false }
  let old = (self.store.load)(self.collection) catch { e => raise Storage("load",e.to_string()) }
  self.check()
  let mut s = @dav.begin_at(old.unwrap_or({token:"",resources:[]}),self.collection) catch { e => raise Protocol(e) }
  while s.phase == "report" {
    s = self.list(s)
    progress(Listed(s.pages))
    self.check()
  }
  let p = @dav.plan(s) catch { e => raise Protocol(e) }
  let mut downloaded_bytes = 0
  let mut done = 0
  let jobs : Array[async () -> @dav.Resource] = p.fetch.map(c => () => {
    let data = self.get(c)
    if data.length() > 67108864 - downloaded_bytes { raise Limit("snapshot") }
    downloaded_bytes += data.length()
    let resource : @dav.Resource = {href:c.href,etag:c.etag,body:@base64.encode(data)}
    done += 1
    progress(Downloaded(done,p.fetch.length()))
    self.check()
    resource
  })
  let fetched = @async.all(jobs,max_concurrency=self.concurrency) catch {
    ClientError::_ as e => raise e
    e => { self.check(); raise Network(e.to_string()) }
  }
  let snapshot = @dav.finish(s,fetched) catch { e => raise Protocol(e) }
  progress(Saving)
  self.check()
  (self.store.save)(self.collection,copy_snapshot(snapshot)) catch { e => raise Storage("save",e.to_string()) }
  {snapshot,full:s.full,pages:s.pages,requests:s.pages+done,downloaded:done,reused:p.reuse.length(),removed:p.remove.length(),downloaded_bytes}
}
