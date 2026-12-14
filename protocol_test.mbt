///|
test "reject ambiguous resource status and conflicting validators" {
  let ok = "<propstat><prop><getetag>&quot;a&quot;</getetag></prop><status>HTTP/1.1 200 OK</status></propstat>"
  let gone = "<status>HTTP/1.1 404 Not Found</status>"
  for body in [gone + ok, gone + gone, "<status>bad 404 Not Found</status>", ok + ok.replace(old="&quot;a", new="&quot;b")] {
    let xml = "<multistatus xmlns='DAV:'><response><href>/c/a</href>" + body + "</response></multistatus>"
    assert_true(try { ignore(parse_report(xml, "/c/")); false } catch { _ => true })
  }
  for etag in ["\"", "\"a\",\"b\"", "\"a b\""] {
    assert_true(try { ignore(write_condition(etag)); false } catch { _ => true })
  }
}

///|
test "only incremental listings can report deleted resources" {
  let xml = "<multistatus xmlns='DAV:'><sync-token>x</sync-token><response><href>/c/a</href><status>HTTP/1.1 404 Not Found</status></response></multistatus>"
  let first = begin({token:"",resources:[]})
  let delta = begin({token:"old",resources:[]})
  let check = accept_report(first,207,xml,"/c/")
  assert_true(check.fallback && check.phase == "report")
  for s in [check, accept_report(delta,405,"","/c/")] {
    assert_true(try { ignore(accept_report(s,207,xml,"/c/")); false } catch { _ => true })
  }
  assert_true(accept_report(delta,207,xml,"/c/").changes[0].deleted)
}
