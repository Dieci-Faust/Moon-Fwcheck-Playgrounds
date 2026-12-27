///|
/// Keep the raw query string so Moon-Fwcheck can reject duplicate keys.
fn compare_report(
  before : String,
  after : String,
  packets : String,
  format : String,
  family : String,
) -> Json raise ReviewError {
  let ext = if family == "ipv6" { "v6" } else { "v4" }
  let request : Json = {
    "operation": "compare",
    "family": Json::string(family),
    "format": Json::string(format),
    "left": {
      "sourceUri": Json::string("before." + ext),
      "rules": Json::string(before),
    },
    "right": {
      "sourceUri": Json::string("after." + ext),
      "rules": Json::string(after),
    },
    "packets": Json::string(packets),
  }
  let output = @json.parse(
    @web.run(request.stringify()),
    preserve_number_repr=true,
  ) catch {
    _ => raise InvalidLocation
  }
  guard output is { "report": report, .. } else {
    if output is { "error": String(message), .. } {
      if message.contains("total steps") {
        raise Rejected(
          "两侧合计超过 30000 个执行步骤，请分批比较",
        )
      }
      if message.contains("report too large") {
        raise Rejected(
          "比较结果过大，请分批比较或缩小规则文件",
        )
      }
      if message.strip_prefix("left · ") is Some(reason) {
        raise Rejected("旧版 · \{reason}")
      }
      if message.strip_prefix("right · ") is Some(reason) {
        raise Rejected("新版 · \{reason}")
      }
    }
    raise Rejected(
      "无法完成对比，请检查地址族、两份规则和查询列表",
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
  family~ : String = "ipv4",
) -> String raise ReviewError {
  let comparison = compare_report(before, after, packets, "sarif", family)
  guard comparison is { "runs": Array(runs), .. } && runs.length() == 2 else {
    raise InvalidLocation
  }
  let raw = before.strip_prefix("\u{feff}").unwrap_or(before[:])
  let (parsed, uri) = if family == "ipv6" {
    (@fw.parse_iptables_v6(raw.to_owned()), "before.v6")
  } else {
    (@fw.parse_iptables_v4(raw.to_owned()), "before.v4")
  }
  let analysis = @fw.render_report(
    Sarif,
    source_uri=uri,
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
/// The original replay and policy formats remain TCP-only. Neither format
/// permits substituting a different entry chain, interface or step budget.
fn five_tuple(item : Json, legacy : Bool) -> Bool {
  item is Object(fields) &&
  fields.length() == 5 &&
  item
  is {
    "src": String(_),
    "dst": String(_),
    "proto": String(proto),
    "sport": _,
    "dport": _,
    ..
  } &&
  (proto == "tcp" || (!legacy && proto == "udp"))
}

///|
fn check_queries(packets : String, legacy : Bool) -> Unit raise ReviewError {
  let text = packets.strip_prefix("\u{feff}").unwrap_or(packets[:])
  let queries = @json.parse(text, reject_duplicate_keys=true) catch {
    _ => raise Rejected("回放查询格式错误")
  }
  guard queries is Array(items) && 1 <= items.length() && items.length() <= 64 else {
    raise Rejected("回放需要 1 至 64 条查询")
  }
  for item in items {
    guard five_tuple(item, legacy) else {
      raise Rejected(
        "回放查询与当前版本支持的五元组格式不符",
      )
    }
  }
}

///|
fn checked_replay(
  before : String,
  after : String,
  packets : String,
  sarif : String,
  family : String,
  legacy : Bool,
) -> Json raise ReviewError {
  guard family is ("ipv4" | "ipv6") else {
    raise Rejected("批次地址族须为 ipv4 或 ipv6")
  }
  guard before.length() <= 256 * 1024 &&
    after.length() <= 256 * 1024 &&
    packets.length() <= 256 * 1024 &&
    sarif.length() <= 16 * 1024 * 1024 else {
    raise Rejected("回放输入超过大小限制")
  }
  check_queries(packets, legacy)
  let candidate = sarif.trim(chars=" \t\r\n")
  guard !candidate.is_empty() &&
    candidate.equal_to_string(expected_sarif(before, after, packets, family~)) else {
    raise Rejected(
      "合并报告与复验结果不一致，请重新生成报告",
    )
  }
  let comparison = compare_report(before, after, packets, "json", family)
  annotate_comparison(before, after, comparison, family)
}

///|
/// Only accept a fresh cmd/web report here. The caller is responsible for
/// checking a saved replay's evidence before requesting any editor ranges.
fn annotate_comparison(
  before : String,
  after : String,
  comparison : Json,
  family : String,
  preview~ : Bool = false,
) -> Json raise ReviewError {
  guard comparison is { "summary": summary, "packets": Array(items), .. } else {
    raise InvalidLocation
  }
  mark_assumptions(items, "left", before, family)
  mark_assumptions(items, "right", after, family)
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
  let result : Map[String, Json] = {
    "summary": summary,
    "packets": Json::array(items),
  }
  // Parse errors in other tables do not invalidate filter/INPUT traces,
  // but those traces alone cannot certify that both files parsed cleanly.
  if preview {
    guard comparison
      is {
        "left": { "parseDiagnostics": Array(a), .. },
        "right": { "parseDiagnostics": Array(b), .. },
        ..
      } else {
      raise InvalidLocation
    }
    if !a.is_empty() || !b.is_empty() {
      for item in a {
        left.attach(item, "span", "range")
      }
      for item in b {
        right.attach(item, "span", "range")
      }
      result["diagnostics"] = {
        "left": Json::array(a),
        "right": Json::array(b),
      }
    }
  }
  Json::object(result)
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
  render_replay(before, after, packets, sarif, "ipv4", true)
}

///|
/// One v2 batch has exactly one address family and at most 64 queries.
#export_name("replayBatch")
pub fn replay_batch(
  before : String,
  after : String,
  packets : String,
  sarif : String,
  family : String,
) -> String {
  render_replay(before, after, packets, sarif, family, false)
}

///|
fn render_replay(
  before : String,
  after : String,
  packets : String,
  sarif : String,
  family : String,
  legacy : Bool,
) -> String {
  let result : Json = checked_replay(
    before, after, packets, sarif, family, legacy,
  ) catch {
    Rejected(message) => { "error": Json::string(message) }
    InvalidLocation => { "error": "复验结果与当前文档坐标不一致" }
  }
  result.stringify()
}
