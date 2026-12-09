///|
test "DAV expanded names and root opaque token" {
  let b = parse_report("<m:multistatus xmlns:m='DAV:' xmlns:x='urn:wrong'><x:sync-token>fake</x:sync-token><m:sync-token>opaque&amp;z</m:sync-token><m:response><m:href>/c/a.ics</m:href><m:propstat><m:prop><m:getetag>&quot;e&quot;</m:getetag></m:prop><m:status>HTTP/1.1 200 OK</m:status></m:propstat></m:response></m:multistatus>", "/c/")
  assert_eq(b.token, "opaque&z")
  assert_eq(b.changes[0].etag, "\"e\"")
}
///|
test "507 continuation and response deletion" {
  let b = parse_report("<multistatus xmlns='DAV:'><sync-token>next</sync-token><response><href>/c/</href><status>HTTP/1.1 507 Insufficient Storage</status></response><response><href>/c/a</href><status>HTTP/1.1 404 Not Found</status></response></multistatus>", "/c/")
  assert_true(b.truncated)
  assert_true(b.changes[0].deleted)
  assert_true(try { ignore(commit({token:"old",resources:[]},b,[],true)); false } catch {_=>true})
}
///|
test "property 404 never means resource deletion" {
  assert_true(try {
    ignore(parse_report("<multistatus xmlns='DAV:'><response><href>/c/a</href><propstat><prop><getetag/></prop><status>HTTP/1.1 404 Not Found</status></propstat></response></multistatus>", "/c/"))
    false
  } catch {_=>true})
}
///|
test "full scan deletion barrier and ETag race" {
  let old : Snapshot = {token:"opaque-old",resources:[{href:"/c/a",etag:"e1",body:"QQ=="}]}
  let b : Batch = {token:"opaque-new",changes:[{href:"/c/b",etag:"e2",deleted:false}],truncated:false}
  assert_true(try { ignore(commit(old,b,[],true)); false } catch {_=>true})
  assert_eq(old.resources.length(),1)
  assert_true(try { ignore(commit(old,b,[{href:"/c/b",etag:"changed",body:"Qg=="}],true));false } catch {_=>true})
  let next = commit(old,b,[{href:"/c/b",etag:"e2",body:"Qg=="}],true)
  assert_eq(next.resources.length(),1)
  assert_eq(next.resources[0].href,"/c/b")
  assert_eq(next.token,"opaque-new")
}
///|
test "invalid-token namespace and conditional write" {
  assert_true(invalid_token("<error xmlns='DAV:'><valid-sync-token/></error>"))
  assert_false(invalid_token("<error xmlns='evil'><valid-sync-token/></error>"))
  assert_eq(write_condition("\"abc\""),"\"abc\"")
  assert_true(try {ignore(write_condition("W/\"abc\""));false} catch {_=>true})
  assert_true(report_request("<opaque&token>").contains("&lt;opaque&amp;token&gt;"))
}
///|
test "DTD external entity refused" {
  assert_true(try {ignore(parse_report("<!DOCTYPE a [<!ENTITY x SYSTEM 'file:///secret'>]><multistatus xmlns='DAV:'>&x;</multistatus>","/c/"));false} catch {_=>true})
}
