///|
test "canonical href absolute path and percent identity" {
  assert_eq(@core.canonical_href("HTTP://EXAMPLE.COM:80/c/%61.ics","http://example.com/c/"),"/c/a.ics")
  assert_eq(@core.canonical_href("/c/%E6%97%A5.ics","http://example.com/c/"),@core.canonical_href("/c/日.ics","http://example.com/c/"))
  assert_eq(@core.canonical_href("/c/a%3bb.ics","http://example.com/c/"),"/c/a%3Bb.ics")
  let old : @core.Snapshot = {token:"t",resources:[{href:"http://example.com/c/%61.ics",etag:"e",body:"QQ=="}]}
  assert_eq(@core.begin_at(old,"http://example.com/c/").old.resources[0].href,"/c/a.ics")
}
///|
test "href rejects separator traversal and foreign origins" {
  for href in ["/c/a%2fb","/c/a%5cb","/c/%2e%2e/secret","/c/../secret","/c/%252e","/c//a","//evil/c/a","https://evil/c/a","/else/a","/c/a?x","/c/a#x"] {
    assert_true(try {ignore(@core.canonical_href(href,"http://example.com/c/"));false} catch {_=>true})
  }
}
///|
test "absolute collection 507 and equivalent duplicate resource" {
  let b = @core.parse_report("<multistatus xmlns='DAV:'><sync-token>next</sync-token><response><href>http://example.com/c/</href><status>HTTP/1.1 507 Insufficient Storage</status></response></multistatus>","http://example.com/c/")
  assert_true(b.truncated)
  assert_true(try {ignore(@core.parse_report("<multistatus xmlns='DAV:'><response><href>/c/a</href><status>HTTP/1.1 404 Not Found</status></response><response><href>http://example.com/c/%61</href><status>HTTP/1.1 404 Not Found</status></response></multistatus>","http://example.com/c/"));false} catch {_=>true})
}
