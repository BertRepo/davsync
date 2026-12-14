///|
#derive(Debug)
pub(all) suberror IcalError {
  Invalid(String)
  Unsupported(String)
}

///|
#derive(Debug, Eq)
pub struct Event {
  uid : String
  summary : String
  description : String
  location : String
  start : String
  end : String
  all_day : Bool
}

///|
fn unescape(value : String) -> String raise IcalError {
  let out = StringBuilder()
  let mut escaped = false
  for c in value {
    if escaped {
      match c {
        'n' | 'N' => out.write_char('\n')
        '\\' | ',' | ';' => out.write_char(c)
        _ => raise Invalid("invalid TEXT escape")
      }
      escaped = false
    } else if c == '\\' { escaped = true } else { out.write_char(c) }
  }
  if escaped { raise Invalid("unfinished TEXT escape") }
  out.to_string()
}

///|
fn finish(props : Map[String, (String, Bool)]) -> Event raise IcalError {
  guard props.get("UID") is Some((uid,_)) && uid != "" else { raise Invalid("missing UID") }
  guard props.get("DTSTART") is Some((start,all_day)) else { raise Invalid("missing DTSTART") }
  let end = match props.get("DTEND") {
    None => if all_day { tomorrow(start) } else { start }
    Some((v,date)) => {
      if date != all_day || v <= start { raise Invalid("invalid DTEND") }
      v
    }
  }
  fn text(key : String) -> String {
    match props.get(key) { Some((v,_)) => v; None => "" }
  }
  {uid, start, end, all_day, summary:text("SUMMARY"), location:text("LOCATION"), description:text("DESCRIPTION")}
}

///|
fn property(props : Map[String, (String, Bool)], head : String, value : String) -> Unit raise IcalError {
  let parts = head.to_upper().split(";").to_array()
  let key = parts[0].to_owned()
  if props.contains(key) { raise Invalid("duplicate " + key) }
  match key {
    "RRULE" | "EXRULE" | "RDATE" | "EXDATE" | "RECURRENCE-ID" | "DURATION" | "TZID" => raise Unsupported(key)
    "STATUS" => if value.to_upper() == "CANCELLED" { raise Unsupported("CANCELLED") }
    "DTSTART" | "DTEND" => {
      let mut date = false
      for p in parts[1:] {
        if p.has_prefix("TZID=") { raise Unsupported("TZID") }
        if p == "VALUE=DATE" { date = true } else if p != "VALUE=DATE-TIME" { raise Unsupported(p.to_owned()) }
      }
      if parts.length() > 2 { raise Invalid("duplicate VALUE") }
      let v = value.to_upper()
      validate(v, date)
      props[key] = (v,date)
    }
    "UID" | "SUMMARY" | "DESCRIPTION" | "LOCATION" => {
      for p in parts[1:] {
        if p != "VALUE=TEXT" && !p.has_prefix("LANGUAGE=") { raise Unsupported(p.to_owned()) }
      }
      props[key] = (unescape(value),false)
    }
    _ => ()
  }
}

///|
/// Read one calendar in source order. Unsupported events fail the whole resource.
pub fn parse(text : String) -> Array[Event] raise IcalError {
  if text.length() > 1048576 { raise Invalid("calendar too large") }
  read(@utf8.encode(text))
}

///|
fn read(data : Bytes) -> Array[Event] raise IcalError {
  if data.length() > 1048576 { raise Invalid("calendar too large") }
  // Producers sometimes fold a line inside a UTF-8 sequence.
  let out = @buffer.Buffer()
  let mut i = 0
  while i < data.length() {
    if data[i] == b'\r' {
      i += 1
      if i == data.length() || data[i] != b'\n' { raise Invalid("stray carriage return") }
    }
    if data[i] == b'\n' && i+1 < data.length() && (data[i+1] == b' ' || data[i+1] == b'\t') {
      i += 2
    } else {
      out.write_byte(data[i])
      i += 1
    }
  }
  let lines = @utf8.decode(out.to_bytes()) catch { _ => raise Invalid("invalid UTF-8") }
  let events : Array[Event] = []
  let props : Map[String,(String,Bool)] = Map([])
  let mut component = ""
  for line in lines.split("\n") {
    if line.is_empty() { continue }
    guard line.split_once(":") is Some((head,value)) && !head.is_empty() else { raise Invalid("invalid content line") }
    let name = head.to_upper().to_owned()
    if name == "BEGIN" {
      let child = value.to_upper().to_owned()
      match (component,child) {
        ("", "VCALENDAR") | ("VCALENDAR", "VEVENT") | ("VEVENT", "VALARM") => component = child
        (_, "VTIMEZONE") => raise Unsupported("VTIMEZONE")
        _ => raise Invalid("unexpected component " + child)
      }
    } else if name == "END" {
      if component != value.to_upper().to_owned() { raise Invalid("mismatched END") }
      component = match component {
        "VALARM" => "VEVENT"
        "VEVENT" => { events.push(finish(props)); props.clear(); "VCALENDAR" }
        "VCALENDAR" => "done"
        _ => raise Invalid("unexpected END")
      }
    } else if component == "VEVENT" {
      property(props,name,value.to_owned())
    } else if component != "VCALENDAR" && component != "VALARM" { raise Invalid("property outside calendar") }
  }
  if component != "done" || events.is_empty() { raise Invalid("incomplete or empty calendar") }
  events
}

///|
/// Read the original bytes stored in Resource.body.
pub fn parse_base64(body : String) -> Array[Event] raise IcalError {
  if body.length() > 1398104 { raise Invalid("calendar too large") }
  let data = @base64.decode(body,ignore_whitespace=false) catch { _ => raise Invalid("invalid base64") }
  read(data)
}
