///|
/// Count containers before allocating a JSON tree, as in the SARIF merger.
fn evidence_too_deep(text : String) -> Bool {
  let mut depth = 0
  let mut quoted = false
  let mut escaped = false
  for c in text {
    if escaped {
      escaped = false
    } else if quoted && c == '\\' {
      escaped = true
    } else if c == '"' {
      quoted = !quoted
    } else if !quoted {
      match c {
        '[' | '{' => {
          depth += 1
          if depth > 128 {
            return true
          }
        }
        ']' | '}' => depth -= 1
        _ => ()
      }
    }
  }
  false
}

///|
/// Generated manifests, CLI traces and SARIF use integer counts, indices,
/// ports and source positions. Check the tokens before a JS decoder can
/// round a fraction, underflow an exponent, or merge two different indices.
fn check_evidence(value : Json) -> Unit raise ReviewError {
  match value {
    Number(n, repr~) => {
      guard repr is Some(raw) &&
        n.abs() <= 9007199254740991.0 &&
        raw != "-0" &&
        raw
        .strip_prefix("-")
        .unwrap_or(raw[:])
        .iter()
        .all(c => c.is_ascii_digit()) else {
        raise Rejected("中的数字必须是精确整数")
      }
    }
    Object(fields) =>
      for child in fields.values() {
        check_evidence(child)
      }
    Array(items) =>
      for child in items {
        check_evidence(child)
      }
    _ => ()
  }
}

///|
/// Keep key order, whitespace and escaping independent of the JS runtime.
/// Return only a fixed reason, never a key or value from the supplied report.
#export_name("evidenceError")
pub fn evidence_error(text : String) -> String {
  if evidence_too_deep(text) {
    return "嵌套过深"
  }
  let value = @json.parse(
    text,
    reject_duplicate_keys=true,
    preserve_number_repr=true,
  ) catch {
    _ => return "不是有效的 JSON 或含重复字段"
  }
  check_evidence(value) catch {
    Rejected(message) => return message
    InvalidLocation => return "证据格式无效"
  }
  ""
}
