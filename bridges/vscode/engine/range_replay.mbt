///|
// The CLI takes the family as a separate flag. Keep the packet array free
// of report metadata, including the source URIs and the shared budgets.
priv struct RangeSample {
  family : String
  chain : String
  max_steps : Int32
  query : Json
  packet : @fw.Packet
  left : Json
  right : Json
}

///|
// An exported Int32 can actually be any JS value. Compare it strictly
// against real indices before using it in arithmetic or array access.
// At most 260 cells or 16 entries on either matrix axis are inspected.
fn range_at(items : Array[Json], index : Int32) -> Json? {
  for i, item in items {
    if i == index {
      return Some(item)
    }
  }
  None
}

///|
fn RangeSample::select(
  report : Json,
  index : Int32,
) -> RangeSample raise ReviewError {
  guard report
    is {
      "model": Object(model),
      "budget": { "maxSteps": Number(limit, ..), .. },
      "cells": Array(cells),
      ..
    } &&
    range_at(cells, index) is Some(cell) else {
    raise Rejected("没有对应的范围格，请检查报告和原格号")
  }
  guard cell
    is {
      "reason": Null,
      "left": left,
      "right": right,
      "region": {
        "src": [String(src), _],
        "dst": [String(dst), _],
        "sport": [Number(sport, ..), _],
        "dport": [Number(dport, ..), _],
        ..
      },
      ..
    } else {
    raise Rejected(
      "未知格没有完整的双侧追踪，无法使用代表包",
    )
  }
  // Neither compare nor the pinned root package can carry the M19 state.
  // Dropping it would change the query even if a verdict happened to agree.
  if model.get("ctstate") is Some(String(state)) {
    raise Rejected(
      "固定连接状态的报告仅供查看，请用源码版 trace --ctstate \{state} 分别复核两侧",
    )
  }
  // Both the copied query and the replay use all four lower bounds from
  // this cell. The stop chain can differ from the shared entry chain.
  let query : Map[String, Json] = {
    "src": Json::string(src),
    "dst": Json::string(dst),
    "proto": model["proto"],
    "sport": Json::number(sport),
    "dport": Json::number(dport),
    "chain": model["chain"],
    "maxSteps": Json::number(limit),
  }
  fn iface(key : String) -> String? {
    if model.get(key) is Some(String(name)) {
      query[key] = Json::string(name)
      Some(name)
    } else {
      None
    }
  }
  guard model["family"] is String(family) &&
    model["chain"] is String(chain) &&
    model["proto"] is String(proto) &&
    @fw.IpAddr::parse(src) is Some(source) &&
    @fw.IpAddr::parse(dst) is Some(destination) &&
    @fw.Protocol::parse(proto) is Some(protocol) &&
    @fw.Packet::new(
      source,
      destination,
      protocol,
      sport.to_int(),
      dport.to_int(),
      in_iface?=iface("inIface"),
      out_iface?=iface("outIface"),
    )
    is Some(packet) else {
    raise Rejected("无法构造代表包")
  }
  {
    family,
    chain,
    max_steps: limit.to_int(),
    query: Json::object(query),
    packet,
    left,
    right,
  }
}

///|
/// Return a single-element compare request and its separate --family value.
#export_name("rangePacket")
pub fn range_packet(text : String, index : Int32) -> String {
  let result : Json = try {
    let sample = RangeSample::select(checked_range(text).0, index)
    { "family": Json::string(sample.family), "packets": [sample.query] }
  } catch {
    Rejected(message) => { "error": Json::string(message) }
    InvalidLocation => { "error": "范围报告位置无效" }
  }
  result.stringify()
}

///|
fn RangeSample::policy(
  self : RangeSample,
  text : String,
) -> @fw.PolicyFile raise ReviewError {
  let limit = 256 * 1024
  guard text.length() <= limit && @utf8.encode(text).length() <= limit else {
    raise Rejected("每份规则文件不能超过 256 KiB")
  }
  guard !text.contains("\u{0}") &&
    !text.replace_all(old="\r\n", new="\n").contains("\r") else {
    raise Rejected("规则文件含 NUL 或单独的回车符")
  }
  let raw = text.strip_prefix("\u{feff}").unwrap_or(text[:]).to_owned()
  let parsed = if self.family == "ipv6" {
    @fw.parse_iptables_v6(raw)
  } else {
    @fw.parse_iptables_v4(raw)
  }
  guard parsed.diagnostics.is_empty() else {
    raise Rejected("规则文件存在解析错误")
  }
  // The public parser can synthesize both *filter and a default ACCEPT
  // declaration for bare rules. Match the parsed spans to explicit tokens.
  let tokens = @fw.lex_iptables(raw).tokens
  guard parsed.policy.tables is [table] &&
    table.name == "filter" &&
    table.committed &&
    !table.has_parse_errors &&
    tokens.any(t => t.span == table.span && t.kind is TableHeader("filter")) else {
    raise Rejected(
      "请提供仅含一张显式 *filter 表的完整规则文件",
    )
  }
  guard table.find_chain(self.chain) is Some(entry) &&
    entry.default_policy is (Accept | Drop) &&
    tokens.any(t => {
      t.span == entry.span && t.kind is ChainDecl(name) && name == self.chain
    }) else {
    raise Rejected("缺少显式的 \{self.chain} 入口和默认策略")
  }
  parsed.policy
}

///|
fn RangeSample::verify_trace(
  self : RangeSample,
  policy : @fw.PolicyFile,
  expected : Json,
  label : String,
) -> Json raise ReviewError {
  let trace = @fw.trace_packet(
    policy,
    self.packet,
    "filter",
    self.chain,
    max_steps=self.max_steps,
  )
  // Reject mismatched lengths and oversized names before materializing
  // repeated user-chain names in the serialized local trace.
  guard expected is { "steps": Array(steps), .. } &&
    trace.steps.length() == steps.length() &&
    trace.outcome is (RuleVerdict(_) | DefaultPolicy(_)) else {
    raise Rejected("\{label}的复算步数或裁决与报告不符")
  }
  for i, step in trace.steps {
    guard steps[i] is { "chain": String(name), .. } && step.chain == name else {
      raise Rejected("\{label}的复算路径与报告不符")
    }
    if step.event is (Matched(action) | Skipped(action)) &&
      action.target_chain() is Some(target) &&
      target.char_length_ge(129) {
      raise Rejected("目标链名称过长")
    }
  }
  let result = @json.parse(@fw.render_report(Json, traces=[trace])) catch {
    _ => raise InvalidLocation
  }
  guard result is { "traces": [actual], .. } else { raise InvalidLocation }
  guard actual == expected else {
    if self.family == "ipv6" && only_ipv6_spelling_differs(actual, expected) {
      raise Rejected(
        "\{label}的 IPv6 地址数值相同，但追踪中的地址写法不同。完整追踪须逐字段一致，请用原件重新生成报告",
      )
    }
    raise Rejected(
      "\{label}的复算追踪与报告不符，请核对规则版本和文件顺序",
    )
  }
  actual
}

///|
// Diagnose an otherwise identical trace. Never normalize the evidence used
// by replay or the original report bytes used by the ordered binding.
fn only_ipv6_spelling_differs(
  actual : Json,
  expected : Json,
) -> Bool raise ReviewError {
  guard actual is { "packet": Object(packet), .. } &&
    expected is Object(fields) &&
    fields["packet"] is Object(original) else {
    return false
  }
  let adjusted = original.copy()
  for name in ["sourceIp", "destinationIp"] {
    if range_addr(original[name], true) != range_addr(packet[name], true) {
      return false
    }
    adjusted[name] = packet[name]
  }
  let other = fields.copy()
  other["packet"] = Json::object(adjusted)
  actual == Json::object(other)
}

///|
// Attach editor coordinates to a separate holder. The returned trace stays
// in the same form as the CLI, including the original code-point span.
fn range_stop(text : String, trace : Json) -> Json raise ReviewError {
  guard trace is { "stopSpan": span, .. } else { raise InvalidLocation }
  let holder : Json = { "stopSpan": span }
  let doc : Document = {
    lines: @coordinates.index(text),
    bom: text.has_prefix("\u{feff}"),
  }
  doc.attach(holder, "stopSpan", "stopRange")
  guard holder is { "stopRange": position, .. } else { raise InvalidLocation }
  position
}

///|
// Parse the two original snapshots once. Check BOTH representative paths
// before trying the independently selected packet, even for the same point.
fn RangeSample::replay(
  self : RangeSample,
  before : String,
  after : String,
  point? : RangeSample,
) -> Json raise ReviewError {
  let (a, left) = try {
    let a = self.policy(before)
    (a, self.verify_trace(a, self.left, "代表包"))
  } catch {
    Rejected(message) => raise Rejected("左侧 · \{message}")
    InvalidLocation => raise InvalidLocation
  }
  let (b, right) = try {
    let b = self.policy(after)
    (b, self.verify_trace(b, self.right, "代表包"))
  } catch {
    Rejected(message) => raise Rejected("右侧 · \{message}")
    InvalidLocation => raise InvalidLocation
  }
  guard point is Some(selected) else {
    return {
      "left": range_stop(before, left),
      "right": range_stop(after, right),
    }
  }
  let actual_left = selected.verify_trace(
    a,
    selected.left,
    "左侧 · 所选包",
  )
  let actual_right = selected.verify_trace(
    b,
    selected.right,
    "右侧 · 所选包",
  )
  {
    "left": range_stop(before, actual_left),
    "right": range_stop(after, actual_right),
    "query": selected.query,
    "traces": { "left": actual_left, "right": actual_right },
  }
}

///|
/// Return only recomputed UTF-16 stop positions. A match concerns the
/// selected packet, not the provenance of the report or the whole range.
#export_name("rangeReplay")
pub fn range_replay(
  text : String,
  index : Int32,
  before : String,
  after : String,
) -> String {
  let result : Json = try {
    let sample = RangeSample::select(checked_range(text).0, index)
    sample.replay(before, after)
  } catch {
    Rejected(message) => { "error": Json::string(message) }
    InvalidLocation => { "error": "复算位置与当前文档坐标不一致" }
  }
  result.stringify()
}

///|
// Only a fresh, validated projection has a matrix, and only when destination
// address and source port are fixed. Each entry names its original rectangle.
fn RangeSample::point(
  self : RangeSample,
  projection : Json,
  index : Int32,
  row : Int32,
  column : Int32,
) -> RangeSample raise ReviewError {
  guard projection
    is {
      "matrix": {
        "sources": Array(sources),
        "ports": Array(ports),
        "indices": Array(indices),
        ..
      },
      ..
    } &&
    range_at(indices, row) is Some(Array(cells)) &&
    range_at(cells, column) is Some(Number(cell, ..)) &&
    cell == index.to_double() &&
    sources.get(row) is Some(String(src)) &&
    ports.get(column) is Some(Number(port, ..)) else {
    raise Rejected(
      "报告没有对应的矩阵坐标，或所选包不属于此格",
    )
  }
  let rep = self.packet
  guard self.query is Object(original) &&
    @fw.IpAddr::parse(src) is Some(source) &&
    @fw.Packet::new(
      source,
      rep.dst_ip,
      rep.proto,
      rep.src_port,
      port.to_int(),
      in_iface?=rep.in_iface,
      out_iface?=rep.out_iface,
    )
    is Some(packet) else {
    raise Rejected("无法构造所选包")
  }
  let query = original.copy()
  query["src"] = Json::string(src)
  query["dport"] = Json::number(port)
  // The only permissible differences from each representative trace are
  // these two packet fields. Never edit the evidence used by the first pass.
  fn expected(trace : Json) -> Json raise ReviewError {
    guard trace is Object(fields) && fields["packet"] is Object(p) else {
      raise InvalidLocation
    }
    let copy = fields.copy()
    let selected = p.copy()
    selected["sourceIp"] = query["src"]
    selected["destinationPort"] = query["dport"]
    copy["packet"] = Json::object(selected)
    Json::object(copy)
  }
  {
    ..self,
    query: Json::object(query),
    packet,
    left: expected(self.left),
    right: expected(self.right),
  }
}

///|
// Always resolve the point against a fresh projection. A preview cannot
// supply either packet to replay, even if the report path is unchanged.
fn range_samples(
  text : String,
  index : Int32,
  row : Int32,
  column : Int32,
) -> (RangeSample, RangeSample) raise ReviewError {
  let (report, projection) = checked_range(text)
  let sample = RangeSample::select(report, index)
  (sample, sample.point(projection, index, row, column))
}

///|
/// Locate the two five-tuples in a report without claiming a replay.
/// Omit interface names, paths, traces and all reported verdicts.
#export_name("rangePointPreview")
pub fn range_point_preview(
  text : String,
  index : Int32,
  row : Int32,
  column : Int32,
) -> String {
  fn fields(sample : RangeSample) -> Json raise ReviewError {
    guard sample.query is Object(query) else { raise InvalidLocation }
    {
      "src": query["src"],
      "dst": query["dst"],
      "sport": query["sport"],
      "dport": query["dport"],
      "proto": query["proto"],
    }
  }
  let result : Json = try {
    let (sample, point) = range_samples(text, index, row, column)
    { "query": fields(point), "representative": fields(sample) }
  } catch {
    Rejected(message) => { "error": Json::string(message) }
    InvalidLocation => { "error": "范围报告位置无效" }
  }
  result.stringify()
}

///|
/// Verify a matrix point from the original report and ordered sources.
/// Returns the query, actual traces and UTF-16 stops for this packet only.
#export_name("rangePointReplay")
pub fn range_point_replay(
  text : String,
  index : Int32,
  row : Int32,
  column : Int32,
  before : String,
  after : String,
) -> String {
  let result : Json = try {
    let (sample, point) = range_samples(text, index, row, column)
    sample.replay(before, after, point~)
  } catch {
    Rejected(message) => { "error": Json::string(message) }
    InvalidLocation => { "error": "复算位置与当前文档坐标不一致" }
  }
  result.stringify()
}
