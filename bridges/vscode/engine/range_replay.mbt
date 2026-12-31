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
fn RangeSample::select(
  text : String,
  index : Int32,
) -> RangeSample raise ReviewError {
  let (report, _) = checked_range(text)
  // JavaScript callers can pass a non-integral number despite the Int32
  // signature. Reject it before the generated JS indexes an array.
  guard index.to_double().to_int() == index &&
    report
    is {
      "model": Object(model),
      "budget": { "maxSteps": Number(limit, ..), .. },
      "cells": Array(cells),
      ..
    } &&
    cells.get(index) is Some(cell) else {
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
    let sample = RangeSample::select(text, index)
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
fn RangeSample::locate(
  self : RangeSample,
  text : String,
  expected : Json,
) -> Json raise ReviewError {
  let trace = @fw.trace_packet(
    self.policy(text),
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
    raise Rejected("代表包的复算步数或裁决与报告不符")
  }
  for i, step in trace.steps {
    guard steps[i] is { "chain": String(name), .. } && step.chain == name else {
      raise Rejected("代表包的复算路径与报告不符")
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
  guard result is { "traces": [actual], .. } && actual == expected else {
    raise Rejected(
      "代表包的复算追踪与报告不符，请核对规则版本和文件顺序",
    )
  }
  let doc : Document = {
    lines: @coordinates.index(text),
    bom: text.has_prefix("\u{feff}"),
  }
  doc.attach(actual, "stopSpan", "stopRange")
  guard actual is { "stopRange": position, .. } else { raise InvalidLocation }
  position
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
    let sample = RangeSample::select(text, index)
    let left = sample.locate(before, sample.left) catch {
      Rejected(message) => raise Rejected("左侧 · \{message}")
      InvalidLocation => raise InvalidLocation
    }
    let right = sample.locate(after, sample.right) catch {
      Rejected(message) => raise Rejected("右侧 · \{message}")
      InvalidLocation => raise InvalidLocation
    }
    { "left": left, "right": right }
  } catch {
    Rejected(message) => { "error": Json::string(message) }
    InvalidLocation => { "error": "复算位置与当前文档坐标不一致" }
  }
  result.stringify()
}
