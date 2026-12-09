///| This is a separate MoonBit module consuming only the public library API.
fn main {
  try {
    let s = @davsync.begin({token:"",resources:[]})
    println(@davsync.report_request(s.token))
    // An application supplies its real transport response here; this example is offline.
    let report = "<D:multistatus xmlns:D='DAV:'><D:sync-token>opaque-demo</D:sync-token><D:response><D:href>/calendar/demo.ics</D:href><D:propstat><D:prop><D:getetag>&quot;v1&quot;</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></D:multistatus>"
    let fetching = @davsync.accept_report(s,207,report,"/calendar/")
    let snapshot = @davsync.finish(fetching,[{href:"/calendar/demo.ics",etag:"\"v1\"",body:"QkVHSU46VkNBTEVOREFSDQo="}])
    println("Resources: " + snapshot.resources.length().to_string())
    println("Checkpoint: " + snapshot.token)
  } catch { e => println(e.to_string()) }
}
