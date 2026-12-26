///|
/// Keep the raw query string so Moon-Fwcheck can reject duplicate keys.
fn compare_report(
  before : String,
  after : String,
  packets : String,
  format : String,
) -> Json raise ReviewError {
  let request : Json = {
    "operation": "compare",
    "family": "ipv4",
    "format": Json::string(format),
    "left": { "sourceUri": "before.v4", "rules": Json::string(before) },
    "right": { "sourceUri": "after.v4", "rules": Json::string(after) },
    "packets": Json::string(packets),
  }
  let output = @json.parse(
    @web.run(request.stringify()),
    preserve_number_repr=true,
  ) catch {
    _ => raise InvalidLocation
  }
  guard output is { "report": report, .. } else {
    raise Rejected(
      "无法完成对比，请检查两份 IPv4 规则和查询列表",
    )
  }
  report
}

///|
/// Recreate P4's compact output in order: left, right, then the old policy
/// analysis. Only parse reports generated locally by the published packages.
fn expected_sarif(
  before : String,
  after : String,
  packets : String,
) -> String raise ReviewError {
  let comparison = compare_report(before, after, packets, "sarif")
  guard comparison is { "runs": Array(runs), .. } && runs.length() == 2 else {
    raise InvalidLocation
  }
  let raw = before.strip_prefix("\u{feff}").unwrap_or(before[:])
  let parsed = @fw.parse_iptables_v4(raw.to_owned())
  let analysis = @fw.render_report(
    Sarif,
    source_uri="before.v4",
    parse_diagnostics=parsed.diagnostics,
    diagnostics=@fw.analyze_policy(parsed.policy),
  )
  let report = @json.parse(analysis, preserve_number_repr=true) catch {
    _ => raise InvalidLocation
  }
  guard report is { "runs": [run], .. } else { raise InvalidLocation }
  runs.push(run)
  comparison.stringify()
}

///|
fn Document::attach_trace(
  self : Document,
  trace : Json,
) -> Unit raise ReviewError {
  guard trace is { "steps": Array(steps), .. } else { raise InvalidLocation }
  for step in steps {
    self.attach(step, "span", "range")
  }
  self.attach(trace, "stopSpan", "stopRange", optional=true)
}

///|
/// The web bridge also accepts UDP, alternate chains and interfaces, but
/// this replay format represents only P3's five fields per physical record.
fn check_queries(packets : String) -> Unit raise ReviewError {
  let text = packets.strip_prefix("\u{feff}").unwrap_or(packets[:])
  let queries = @json.parse(text, reject_duplicate_keys=true) catch {
    _ => raise Rejected("回放查询格式错误")
  }
  guard queries is Array(items) && 1 <= items.length() && items.length() <= 64 else {
    raise Rejected("回放需要 1 至 64 条查询")
  }
  for item in items {
    guard item is Object(fields) &&
      fields.length() == 5 &&
      item
      is {
        "src": String(_),
        "dst": String(_),
        "proto": "tcp",
        "sport": _,
        "dport": _,
        ..
      } else {
      raise Rejected("回放仅支持 MoonCap 的 IPv4/TCP 五元组")
    }
  }
}

///|
fn checked_replay(
  before : String,
  after : String,
  packets : String,
  sarif : String,
) -> Json raise ReviewError {
  guard before.length() <= 256 * 1024 &&
    after.length() <= 256 * 1024 &&
    packets.length() <= 256 * 1024 &&
    sarif.length() <= 16 * 1024 * 1024 else {
    raise Rejected("回放输入超过大小限制")
  }
  check_queries(packets)
  let candidate = sarif.trim(chars=" \t\r\n")
  guard !candidate.is_empty() &&
    candidate.equal_to_string(expected_sarif(before, after, packets)) else {
    raise Rejected(
      "合并报告与复验结果不一致，请重新生成报告",
    )
  }
  let comparison = compare_report(before, after, packets, "json")
  guard comparison is { "summary": summary, "packets": Array(items), .. } else {
    raise InvalidLocation
  }
  let left : Document = {
    lines: @coordinates.index(before),
    bom: before.has_prefix("\u{feff}"),
  }
  let right : Document = {
    lines: @coordinates.index(after),
    bom: after.has_prefix("\u{feff}"),
  }
  for item in items {
    guard item is { "left": a, "right": b, "firstDifference": diff, .. } else {
      raise InvalidLocation
    }
    left.attach_trace(a)
    right.attach_trace(b)
    if diff != Json::null() {
      guard diff is { "left": x, "right": y, .. } else { raise InvalidLocation }
      left.attach(x, "span", "range", optional=true)
      right.attach(y, "span", "range", optional=true)
    }
  }
  { "summary": summary, "packets": Json::array(items) }
}

///|
/// Return traces from a fresh local comparison only after matching the saved
/// evidence. The supplied SARIF text never provides locations or editor data.
#export_name("replay")
pub fn replay(
  before : String,
  after : String,
  packets : String,
  sarif : String,
) -> String {
  let result : Json = checked_replay(before, after, packets, sarif) catch {
    Rejected(message) => { "error": Json::string(message) }
    InvalidLocation => { "error": "复验结果与当前文档坐标不一致" }
  }
  result.stringify()
}
