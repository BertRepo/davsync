///|
fn number(s : String, pos : Int, count : Int) -> Int raise IcalError {
  let mut result = 0
  for i = pos; i < pos + count; i = i + 1 {
    let digit = s[i].to_int() - 48
    if digit < 0 || digit > 9 { raise Invalid("expected decimal digits") }
    result = result * 10 + digit
  }
  result
}

///|
fn days(year : Int, month : Int) -> Int {
  match month {
    2 => if year % 400 == 0 || (year % 4 == 0 && year % 100 != 0) { 29 } else { 28 }
    4 | 6 | 9 | 11 => 30
    _ => 31
  }
}

///|
fn validate(value : String, date : Bool) -> Unit raise IcalError {
  if date {
    if value.length() != 8 { raise Invalid("expected YYYYMMDD") }
  } else {
    if value.length() == 15 && value[8] == 'T' { raise Unsupported("floating time") }
    if value.length() != 16 || value[8] != 'T' || value[15] != 'Z' ||
        number(value,9,2) > 23 || number(value,11,2) > 59 || number(value,13,2) > 59 {
      raise Invalid("expected YYYYMMDDTHHMMSSZ")
    }
  }
  let y = number(value,0,4)
  let m = number(value,4,2)
  let d = number(value,6,2)
  if y == 0 || m < 1 || m > 12 || d < 1 || d > days(y,m) { raise Invalid("invalid date") }
}

///|
fn tomorrow(s : String) -> String raise IcalError {
  let y = number(s,0,4)
  let m = number(s,4,2)
  let d = number(s,6,2)
  let next = if d < days(y,m) { y * 10000 + m * 100 + d + 1 } else if m < 12 { y * 10000 + (m + 1) * 100 + 1 } else { (y + 1) * 10000 + 101 }
  if next > 99999999 { raise Unsupported("year beyond 9999") }
  let padded = (100000000 + next).to_string()
  padded[1:].to_owned()
}

///|
fn instant(s : String) -> String {
  if s.length() == 8 { s + "T000000Z" } else { s }
}

///|
/// Select overlaps with [from, until). Date-only bounds use UTC midnight.
pub fn between(events : Array[Event], from : String, until : String) -> Array[Event] raise IcalError {
  validate(from, from.length() == 8)
  validate(until, until.length() == 8)
  let lo = instant(from)
  let hi = instant(until)
  if lo >= hi { raise Invalid("empty or reversed interval") }
  events.filter(fn(e) {
    let a = instant(e.start)
    let b = instant(e.end)
    a < hi && (if a == b { a >= lo } else { b > lo })
  })
}
