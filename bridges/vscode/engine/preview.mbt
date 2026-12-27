///|
/// Only check for a synthesized INPUT declaration if a query actually
/// depends on default ACCEPT. Never infer an access change from a fragment.
fn mark_assumptions(
  pairs : Array[Json],
  side : String,
  rules : String,
  family : String,
) -> Unit raise ReviewError {
  let mut checked = false
  for pair in pairs {
    guard pair is Object(fields) && fields[side] is Object(trace) else {
      raise InvalidLocation
    }
    if trace["outcome"] is { "kind": "defaultPolicy", "verdict": "ACCEPT", .. } {
      if !checked {
        let table = trace_policy(rules, family).find_table("filter")
        if !implicit_entry(table, "INPUT") {
          return
        }
        checked = true
      }
      trace["implicitDefaultAccept"] = true
    }
  }
}

///|
/// Only an explicit transition across ACCEPT changes access. In particular
/// DROP to REJECT changes the verdict, and an unknown side proves nothing.
fn mark_access(pair : Json) -> Unit raise ReviewError {
  guard pair is Object(fields) &&
    fields["left"] is Object(a) &&
    fields["right"] is Object(b) else {
    raise InvalidLocation
  }
  if a.contains("implicitDefaultAccept") || b.contains("implicitDefaultAccept") {
    return
  }
  let left = a["outcome"]
  let right = b["outcome"]
  match (left, right) {
    ({ "verdict": "ACCEPT", .. }, { "verdict": "DROP" | "REJECT", .. }) =>
      fields["access"] = "lost"
    ({ "verdict": "DROP" | "REJECT", .. }, { "verdict": "ACCEPT", .. }) =>
      fields["access"] = "gained"
    _ => ()
  }
}

///|
/// Identify known single-file options without echoing arbitrary input.
fn tuple_error(item : Json) -> String {
  guard item is Object(fields) else { return "查询必须是 JSON 对象" }
  for key in fields.keys() {
    match key {
      "inIface" | "outIface" | "chain" | "table" | "tableIndex" =>
        return "双版比较固定 filter/INPUT，不支持 \{key}，请改用单文件追踪"
      "maxSteps" => return "双版比较不支持自定义 maxSteps"
      "src" | "dst" | "proto" | "sport" | "dport" => ()
      _ =>
        return "双版比较仅接受 src、dst、proto、sport、dport，含未知字段"
    }
  }
  "请提供 src、dst、proto（tcp 或 udp）、sport 和 dport"
}

///|
fn checked_preview(
  before : String,
  after : String,
  packets : String,
  family : String,
) -> Json raise ReviewError {
  guard family is ("ipv4" | "ipv6") else {
    raise Rejected(
      "两份规则和所有查询须同属 IPv4 或 IPv6 地址族",
    )
  }
  guard before.length() <= 256 * 1024 && after.length() <= 256 * 1024 else {
    raise Rejected("每份规则文件不能超过 256 KiB")
  }
  // Parse the original text with duplicate-key detection and validate number
  // tokens before normalizing a single imported object into a one-item array.
  let queries = batch_items(packets)
  for i, item in queries {
    guard five_tuple(item, false) else {
      raise Rejected("第 \{i + 1} 项，\{tuple_error(item)}")
    }
    ignore(batch_probe(item, family == "ipv6")) catch {
      Rejected(msg) => raise Rejected("第 \{i + 1} 项，\{msg}")
      InvalidLocation => raise InvalidLocation
    }
  }
  let comparison = compare_report(
    before,
    after,
    Json::array(queries).stringify(),
    "json",
    family,
  )
  let result = annotate_comparison(before, after, comparison, preview=true)
  guard result is { "packets": Array(pairs), .. } &&
    pairs.length() == queries.length() else {
    raise InvalidLocation
  }
  mark_assumptions(pairs, "left", before, family)
  mark_assumptions(pairs, "right", after, family)
  for pair in pairs {
    mark_access(pair)
  }
  result
}

///|
/// In-memory comparison of local inputs. This never verifies a saved report.
#export_name("preview")
pub fn preview(
  before : String,
  after : String,
  packets : String,
  family : String,
) -> String {
  let result : Json = checked_preview(before, after, packets, family) catch {
    Rejected(message) => { "error": Json::string(message) }
    InvalidLocation => { "error": "比较结果与当前文档坐标不一致" }
  }
  result.stringify()
}
