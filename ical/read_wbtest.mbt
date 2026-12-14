///|
fn calendar(body : String) -> String {
  "BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:a\n" +
  body +
  "\nEND:VEVENT\nEND:VCALENDAR\n"
}

///|
test "base64 snapshot and text preserve folded escaped fields" {
  let s = calendar(
    "DTSTART:20261201T100000Z\r\nDTEND:20261201T113000Z\r\nSUMMARY;LANGUAGE=zh:会\r\n 议\\, A\\; B\r\nDESCRIPTION:line\\nnext\n\t: test\nLOCATION:A\\\\B\nBEGIN:VALARM\nDESCRIPTION:ignored\nEND:VALARM",
  )
  let e = parse(s)[0]
  assert_true(parse_base64(@base64.encode(@utf8.encode(s)))[0] == e)
  assert_eq(e.uid, "a")
  assert_eq(e.summary, "会议, A; B")
  assert_eq(e.description, "line\nnext: test")
  assert_eq(e.location, "A\\B")
  assert_eq(e.end, "20261201T113000Z")
  assert_false(e.all_day)
}

///|
test "unfold bytes before UTF-8 decoding" {
  let data = b"BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:x\nDTSTART:20260101T120000Z\nSUMMARY:\xe4\r\n \xb8\xad\nEND:VEVENT\nEND:VCALENDAR"
  assert_eq(parse_base64(@base64.encode(data))[0].summary, "中")
}

///|
test "default exclusive ends follow Gregorian dates" {
  for
    pair in [
      ("20240228", "20240229"),
      ("20240229", "20240301"),
      ("21000228", "21000301"),
      ("20261231", "20270101"),
    ] {
    let e = parse(calendar("dtstart;value=date:" + pair.0))[0]
    assert_true(e.all_day)
    assert_eq(e.end, pair.1)
  }
}

///|
test "half-open overlaps include point events at the lower bound only" {
  let events = parse(
    calendar(
      "DTSTART;VALUE=DATE:20261201\nDTEND;VALUE=DATE:20261203\nEND:VEVENT\nBEGIN:VEVENT\nUID:b\nDTSTART:20261203T000000Z",
    ),
  )
  assert_eq(events.length(), 2)
  assert_eq(between(events, "20261202", "20261203").length(), 1)
  let hits = between(events, "20261203", "20261203T000001Z")
  assert_eq(hits.length(), 1)
  assert_eq(hits[0].uid, "b")
  assert_eq(between(events, "20261203T000001Z", "20261204").length(), 0)
  assert_true(
    (Ok(between(events, "20261201", "20261201")) catch { e => Err(e) })
    is Err(_),
  )
}

///|
test "reject recurrence, time zones, floating times and duration" {
  for
    p in [
      "RRULE:FREQ=WEEKLY", "EXDATE:20261201T000000Z", "RDATE:20261201T000000Z", "RECURRENCE-ID:20261201T000000Z",
      "DURATION:PT1H", "STATUS:CANCELLED",
    ] {
    assert_true(
      (Ok(parse(calendar("DTSTART:20261201T000000Z\n" + p))) catch {
        e => Err(e)
      })
      is Err(Unsupported(_)),
    )
  }
  assert_true(
    (Ok(parse(calendar("DTSTART;TZID=Asia/Shanghai:20261201T120000"))) catch {
      e => Err(e)
    })
    is Err(Unsupported("TZID")),
  )
  assert_true(
    (Ok(parse(calendar("DTSTART:20261201T120000"))) catch { e => Err(e) })
    is Err(Unsupported(_)),
  )
}

///|
test "invalid bytes, incomplete components and contradictory dates fail" {
  for bad in ["!", "/w=="] {
    assert_true(
      (Ok(parse_base64(bad)) catch { e => Err(e) }) is Err(Invalid(_)),
    )
  }
  for
    v in [
      "", "DTSTART;VALUE=DATE:20230229", "DTSTART:20261201T240000Z", "DTSTART:20261201T000000Z\nDTEND;VALUE=DATE:20261202",
      "DTSTART;VALUE=DATE:20261201\nDTEND;VALUE=DATE:20261201", "DTSTART:20261201T000000Z\nDTSTART:20261201T010000Z",
    ] {
    assert_true(
      (Ok(parse(calendar(v))) catch { e => Err(e) }) is Err(Invalid(_)),
    )
  }
  assert_true(
    (Ok(parse("BEGIN:VCALENDAR\nBEGIN:VEVENT")) catch { e => Err(e) })
    is Err(Invalid(_)),
  )
}
