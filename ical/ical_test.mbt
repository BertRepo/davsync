///|
test "read a DavSync snapshot body using only the public API" {
  let body = "QkVHSU46VkNBTEVOREFSCkJFR0lOOlZFVkVOVApVSUQ6YQpEVFNUQVJUOjIwMjYxMjAxVDEwMDAwMFoKRU5EOlZFVkVOVApFTkQ6VkNBTEVOREFSCg=="
  let events = @ical.parse_base64(body)
  let agenda = @ical.between(events, "20261201", "20270101")
  assert_eq(agenda.length(), 1)
  assert_eq(agenda[0].uid, "a")
  assert_eq(agenda[0].start, "20261201T100000Z")
}
