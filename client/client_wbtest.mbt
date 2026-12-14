///|
let url = "https://example.org/c/"

///|
fn listing(token : String, resources : String) -> Response {
  let xml = "<multistatus xmlns='DAV:'>\{resources}<sync-token>\{token}</sync-token></multistatus>"
  {status:207,etag:"",body:@utf8.encode(xml)}
}

///|
fn item(name : String) -> String {
  "<response><href>/c/\{name}.ics</href><propstat><prop><getetag>\"abc\"</getetag></prop><status>HTTP/1.1 200 OK</status></propstat></response>"
}

///|
async test "first download and unchanged incremental sync isolate returned snapshots" {
  let calls = []
  let transport : Transport = {send: req => {
    calls.push(req.verb+req.depth)
    if req.verb == "GET" {
      assert_eq(req.if_match,"\"abc\"")
      assert_eq(req.url,url+"a.ics")
      {status:200,etag:req.if_match,body:b"\x00\xff"}
    } else if req.body.contains("t1") {
      listing("t2", "")
    } else {
      listing("t1",item("a"))
    }
  }}
  let client = Client::new(url,transport~)
  let progress = []
  let first = client.sync(progress=e => progress.push(e))
  assert_eq(first.downloaded_bytes,2)
  assert_eq(first.snapshot.resources[0].body,"AP8=")
  first.snapshot.resources.clear()
  let second = client.sync()
  assert_eq(second.snapshot.resources.length(),1)
  assert_eq(second.downloaded,0)
  assert_eq(second.requests,1)
  assert_eq(second.snapshot.token,"t2")
  assert_true(progress == [Listed(1),Downloaded(1,1),Saving])
  assert_true(calls == ["REPORT0","GET","REPORT0"])
}

///|
async test "fallback uses Depth 1 and reuses matching resources" {
  let transport : Transport = {send: req => match req.verb {
    "REPORT" => {status:405,etag:"",body:b""}
    "PROPFIND" => {
      assert_eq(req.depth,"1")
      {status:207,etag:"",body:@utf8.encode("<multistatus xmlns='DAV:'>"+item("a")+"</multistatus>")}
    }
    _ => {status:200,etag:req.if_match,body:b"ok"}
  }}
  let client = Client::new(url,transport~)
  assert_eq(client.sync().downloaded,1)
  let second = client.sync()
  assert_eq(second.reused,1)
  assert_eq(second.requests,2)
}

///|
async test "cancellation before save and GET conflict both preserve checkpoint" {
  let store = memory_store()
  (store.save)(url,{token:"previous",resources:[]})
  let mut status = 200
  let transport : Transport = {send: req => if req.verb == "GET" {
    {status,etag:req.if_match,body:b"ok"}
  } else { listing("new",item("a")) }}
  let client = Client::new(url,store~,transport~)
  let result = try Ok(client.sync(progress=e => if e is Saving {client.cancel()})) catch {e => Err(e)}
  assert_true(result is Err(Cancelled))
  status = 412
  assert_true(failure(client) is Conflict("/c/a.ics"))
  assert_eq((store.load)(url).unwrap().token,"previous")
  status = 200
  assert_eq(client.sync().snapshot.token,"new")
}

///|
async test "HTTP, storage and size failures stay distinguishable" {
  let denied = Client::new(url,transport={send:_ => {status:401,etag:"",body:b""}})
  assert_true(failure(denied) is Http("REPORT",_,401))
  let store : Store = {load:_ => None,save:(_,_) => fail("disk full")}
  let empty = Client::new(url,store~,transport={send:_ => listing("t","")})
  assert_true(failure(empty) is Storage("save",_))
  let big = Client::new(url,transport={send:req => {status:207,etag:"",body:Bytes::make(req.max_bytes+1,0)}})
  assert_true(failure(big) is Limit(_))
}

///|
async test "more than 255 downloads respect the configured concurrency" {
  let xml = StringBuilder()
  for i in 0..<260 { xml.write_string(item(i.to_string())) }
  let mut active = 0
  let mut peak = 0
  let transport : Transport = {send:req => {
    if req.verb != "GET" {return listing("token",xml.to_string())}
    active += 1
    if active > peak { peak = active }
    @async.sleep(1)
    active -= 1
    {status:200,etag:req.if_match,body:b"x"}
  }}
  let client = Client::new(url,transport~,concurrency=3)
  let r = client.sync()
  assert_eq(peak,3)
  assert_eq(r.requests,261)
  assert_eq(r.downloaded,260)
  assert_eq(r.downloaded_bytes,260)
  assert_eq(r.snapshot.resources.length(),260)
}

///|
async fn failure(client : Client) -> ClientError {
  ignore(client.sync()) catch { e => return e }
  fail("expected failure")
}
