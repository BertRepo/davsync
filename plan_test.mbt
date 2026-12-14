///|
test "recovery reuses only a matching strong validator at the same href" {
  let old : Snapshot = {token:"expired",resources:[
    {href:"/c/%61",etag:"\"a\"",body:"QQ=="},
    {href:"/c/b",etag:"\"old\"",body:"Qg=="},
    {href:"/c/d",etag:"\"d\"",body:"RA=="},
  ]}
  let initial = begin_at(old,"/c/")
  let recovery = accept_report(initial,403,"<error xmlns='DAV:'><valid-sync-token/></error>","/c/")
  let changes = ["a","b","c"].map(name => "<response><href>/c/\{name}</href><propstat><prop><getetag>&quot;\{name}&quot;</getetag></prop><status>HTTP/1.1 200 OK</status></propstat></response>").join("")
  let s = accept_report(recovery,207,"<multistatus xmlns='DAV:'><sync-token>new</sync-token>\{changes}</multistatus>","/c/")
  let p = plan(s)
  assert_eq(p.remove,["/c/d"])
  assert_eq(p.reuse[0].body,"QQ==")
  assert_eq(p.fetch.map(c => c.href),["/c/b","/c/c"])
  let next = finish(s,p.fetch.map(c => {href:c.href,etag:c.etag,body:"Wg=="}))
  assert_eq(next.resources.map(r => r.body),["QQ==","Wg==","Wg=="])
  assert_eq(old.token,"expired")
}
