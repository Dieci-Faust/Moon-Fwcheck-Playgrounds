///|
// A projection of an external compare-range document. Never read the source URIs or
// treat the report as a policy that this engine has evaluated.
fn range_fields(
  value : Json,
  names : Array[String],
) -> Map[String, Json] raise ReviewError {
  guard value is Object(fields) &&
    fields.length() == names.length() &&
    names.all(name => fields.contains(name)) else {
    raise Rejected("范围报告字段缺失或包含不支持的字段")
  }
  fields
}

///|
fn range_int(value : Json, limit : Int32) -> Int32 raise ReviewError {
  // check_evidence already ruled out fractional and inexact tokens.
  guard value is Number(n, ..) && n >= 0 && n <= limit.to_double() else {
    raise Rejected("范围报告中的整数超出允许范围")
  }
  n.to_int()
}

///|
fn range_addr(value : Json, ipv6 : Bool) -> BigInt raise ReviewError {
  guard value is String(ip) &&
    ip.length() <= 45 &&
    @fw.IpAddr::parse(ip) is Some(addr) &&
    (addr is V6(_)) == ipv6 else {
    raise Rejected("范围地址无效或地址族不一致")
  }
  match addr {
    V4(v4) => BigInt::from_uint(v4.value)
    V6(v6) => (BigInt::from_uint64(v6.hi) << 64) + BigInt::from_uint64(v6.lo)
  }
}

///|
priv struct RangeBox {
  axes : Array[(BigInt, BigInt)]
}

///|
fn RangeBox::parse(value : Json, ipv6 : Bool) -> RangeBox raise ReviewError {
  let names = ["src", "dst", "sport", "dport"]
  let fields = range_fields(value, names)
  let axes = []
  for i, name in names {
    guard fields[name] is [a, b] else {
      raise Rejected("范围需要四组闭区间")
    }
    let (lo, hi) = if i < 2 {
      (range_addr(a, ipv6), range_addr(b, ipv6))
    } else {
      (
        BigInt::from_int(range_int(a, 65535)),
        BigInt::from_int(range_int(b, 65535)),
      )
    }
    guard lo <= hi else { raise Rejected("闭区间下界超过上界") }
    axes.push((lo, hi))
  }
  { axes, }
}

///|
fn RangeBox::volume(self : RangeBox) -> BigInt {
  self.axes.fold(init=BigInt(1), (n, axis) => n * (axis.1 - axis.0 + 1))
}

///|
// Called only after checking the ordered, disjoint cover of the whole domain.
// Bound both axes before narrowing any width or allocating any matrix rows.
fn RangeBox::matrix(
  self : RangeBox,
  boxes : Array[RangeBox],
  ipv6 : Bool,
) -> Json {
  let (src, last_src) = self.axes[0]
  let (dst, last_dst) = self.axes[1]
  let (sport, last_sport) = self.axes[2]
  let (port, last_port) = self.axes[3]
  let height = last_src - src + 1
  let width = last_port - port + 1
  guard dst == last_dst && sport == last_sport && height <= 16 && width <= 16 else {
    return Json::null()
  }
  let sources = Array::makei(height.to_int(), i => {
    let addr = src + BigInt::from_int(i)
    if ipv6 {
      @fw.Ipv6Addr::new((addr >> 64).to_uint64(), addr.to_uint64()).to_string()
    } else {
      let bytes = addr.to_octets(length=4)
      "\{bytes[0].to_int()}.\{bytes[1].to_int()}.\{bytes[2].to_int()}.\{bytes[3].to_int()}"
    }
  })
  let ports = Array::makei(width.to_int(), i => port.to_int() + i)
  let indices = Array::makei(sources.length(), _ => {
    Array::make(ports.length(), -1)
  })
  // Each source interval may have its own port cuts. Paint the original
  // rectangles, including unknown ones, without joining their projections.
  for index, box in boxes {
    let (a, b) = box.axes[0]
    let (c, d) = box.axes[3]
    for row in (a - src).to_int()..<=(b - src).to_int() {
      for column in (c - port).to_int()..<=(d - port).to_int() {
        indices[row][column] = index
      }
    }
  }
  {
    "sources": @json.to_json(sources),
    "ports": @json.to_json(ports),
    "indices": @json.to_json(indices),
  }
}

///|
// Only the original query must name a single address or an aligned CIDR.
// A partition cell may cover an arbitrary subinterval of that network.
fn RangeBox::check_networks(self : RangeBox) -> Unit raise ReviewError {
  for i in 0..<2 {
    let (lo, hi) = self.axes[i]
    let width = hi - lo + 1
    guard (width & (width - 1)).is_zero() && (lo % width).is_zero() else {
      raise Rejected(
        "查询的源和目的范围必须是单个地址或完整 CIDR",
      )
    }
  }
}

///|
// The CLI emits nested intervals, fastest axis first: dport, sport, dst,
// src. Reset exhausted axes, advance one axis and preserve all outer bounds.
// Adjacent cells suffice even when different subnets have different port cuts.
fn RangeBox::check(
  self : RangeBox,
  domain : RangeBox,
  previous : RangeBox?,
) -> Unit raise ReviewError {
  let mut advance = true
  for i = 3; i >= 0; i = i - 1 {
    let (lo, hi) = self.axes[i]
    let (a, b) = domain.axes[i]
    guard a <= lo && hi <= b else { raise Rejected("格子超出报告范围") }
    if previous is Some(prev) {
      let (start, end) = prev.axes[i]
      if !advance {
        guard lo == start && hi == end else {
          raise Rejected(
            "格子在内层区间尚未覆盖完整时改变了外层范围",
          )
        }
        continue
      }
      if end < b {
        guard lo == end + 1 else {
          raise Rejected("相邻格存在缺口或重叠")
        }
        advance = false
        continue
      }
    }
    guard lo == a else { raise Rejected("格子未从区间下界开始") }
  }
  if advance && previous is Some(_) {
    raise Rejected("范围报告重复覆盖查询")
  }
}

///|
priv struct RangeBudget {
  regions : Int32
  steps : Int32
  total : Int32
  mut spent : Int32
  mut used : Int32
}

///|
fn RangeBudget::parse(value : Json) -> RangeBudget raise ReviewError {
  let fields = range_fields(value, [
    "maxRegions", "maxSteps", "maxTotalSteps", "regionsUsed", "stepsUsed",
  ])
  let steps = range_int(fields["maxSteps"], 100000)
  guard steps > 0 else { raise Rejected("单包步数上限必须为正") }
  {
    regions: range_int(fields["maxRegions"], 256),
    steps,
    total: range_int(fields["maxTotalSteps"], 50000),
    spent: 0,
    used: 0,
  }
}

///|
fn RangeBudget::classify(
  self : RangeBudget,
  fields : Map[String, Json],
  model : RangeModel,
  box : RangeBox,
  index : Int32,
  unsupported : Bool,
) -> String raise ReviewError {
  let a = range_int(fields["leftSteps"], self.steps)
  let b = range_int(fields["rightSteps"], self.steps)
  self.spent += a + b
  guard self.spent <= self.total else {
    raise Rejected("已用步数超出总预算")
  }
  let left = fields["left"]
  let right = fields["right"]
  let reason = fields["reason"]
  if unsupported || index >= self.regions {
    let kind = if unsupported { "unsupported" } else { "regionLimit" }
    guard a + b == 0 &&
      left is Null &&
      right is Null &&
      reason ==
      (
        {
          "kind": Json::string(kind),
          "side": Json::null(),
          "span": Json::null(),
        } : Json) else {
      raise Rejected("整域诊断或未分配格与证据不一致")
    }
    return "unknown"
  }
  self.used += 1
  if reason is Null {
    let before = model.trace(left, box, a)
    let after = model.trace(right, box, b)
    if before == after {
      return "sameVerdict"
    }
    return if after == "ACCEPT" { "gained" } else { "lost" }
  }
  let why = range_fields(reason, ["kind", "side", "span"])
  guard left is Null && right is Null && why["side"] is ("left" | "right") else {
    raise Rejected("未知格的双侧证据或中断侧无效")
  }
  let at_left = why["side"] is "left"
  let cost = if at_left { a } else { b }
  let span = why["span"]
  guard (if at_left { b == 0 } else { a > 0 }) &&
    (if cost == 0 { span is Null } else { range_span(span) }) &&
    (match why["kind"] {
      "stepBudget" => self.spent == self.total && cost < self.steps
      "stepLimit" => cost == self.steps
      _ => false
    }) else {
    raise Rejected("中断原因、位置与步数预算不一致")
  }
  "unknown"
}

///|
fn range_projection(report : Json) -> Json raise ReviewError {
  guard report is Object(fields) &&
    fields.get("diagnostics") is Some(Array(diagnostics)) else {
    raise Rejected("请选择 compare-range 输出的完整 JSON 报告")
  }
  if fields.length() == 1 && !diagnostics.is_empty() {
    range_diagnostics(diagnostics, None)
    return { "inputError": true }
  }
  let names = [
    "model", "region", "budget", "cells", "diagnostics", "verdict", "firstDifference",
    "leftUri", "rightUri",
  ]
  let compact = fields.contains("format")
  if compact {
    guard fields["format"] is "fwcheck-range-steps-v1" else {
      raise Rejected("不支持此范围报告格式")
    }
    names.push("format")
    names.push("stepTables")
  }
  let doc = range_fields(report, names)
  guard doc["leftUri"] is String(left) &&
    doc["rightUri"] is String(right) &&
    !left.is_empty() &&
    !right.is_empty() &&
    doc["cells"] is Array(cells) &&
    !cells.is_empty() else {
    raise Rejected("范围报告缺少两侧来源或格子")
  }
  let unsupported = !diagnostics.is_empty()
  let model = RangeModel::parse(doc["model"])
  let domain = RangeBox::parse(doc["region"], model.ipv6)
  domain.check_networks()
  let budget = RangeBudget::parse(doc["budget"])
  guard cells.length() <=
    (if unsupported || budget.regions == 0 { 1 } else { budget.regions + 4 }) else {
    raise Rejected("格子数与诊断或预算不符")
  }
  range_diagnostics(diagnostics, Some((left, right, model)))
  if compact {
    resolve_range_steps(doc["stepTables"], cells, budget.total)
  }
  let totals : Map[String, BigInt] = {
    "gained": 0,
    "lost": 0,
    "sameVerdict": 0,
    "unknown": 0,
  }
  let boxes = []
  let rows : Array[Json] = []
  let mut first = Json::null()
  let changes : Map[String, Json] = {
    "gained": Json::null(),
    "lost": Json::null(),
  }
  let path_changed = []
  let mut volume = BigInt(0)
  for i, cell in cells {
    let fields = range_fields(cell, [
      "region", "leftSteps", "rightSteps", "left", "right", "reason",
    ])
    let box = RangeBox::parse(fields["region"], model.ipv6)
    box.check(domain, boxes.last())
    boxes.push(box)
    let kind = budget.classify(fields, model, box, i, unsupported) catch {
      Rejected(message) => raise Rejected("格 \{i}，\{message}")
      InvalidLocation => raise InvalidLocation
    }
    // classify has charged both sides, including all prior interrupted traces.
    if kind is ("gained" | "lost") && changes[kind] is Null {
      if first is Null {
        first = @json.to_json(i)
      }
      changes[kind] = {
        "index": @json.to_json(i),
        "steps": @json.to_json(budget.spent),
      }
    }
    // Equivalent spellings of a packet address cannot change a path.
    if kind == "sameVerdict" &&
      fields["left"] is Object(before) &&
      fields["right"] is Object(after) &&
      ["steps", "stopChain", "stopSpan", "outcome"].any(key => {
        before[key] != after[key]
      }) {
      path_changed.push(i)
    }
    let count = box.volume()
    volume += count
    totals[kind] += count
    rows.push({
      "kind": Json::string(kind),
      "count": Json::string(count.to_string()),
    })
  }
  guard volume == domain.volume() else {
    raise Rejected("范围报告缺格，未完整覆盖查询")
  }
  guard doc["budget"] is { "regionsUsed": used, "stepsUsed": spent, .. } &&
    used == @json.to_json(budget.used) &&
    spent == @json.to_json(budget.spent) else {
    raise Rejected("已用格数或总步数与各格不符")
  }
  let verdict = if first != Json::null() {
    "DIFFERENT"
  } else if totals["unknown"].is_zero() {
    "EQUIVALENT"
  } else {
    "UNKNOWN"
  }
  guard doc["verdict"] == Json::string(verdict) &&
    doc["firstDifference"] == first else {
    raise Rejected("结论或首差格号与逐格动作不一致")
  }
  let counts = Map([])
  for key, n in totals {
    counts[key] = Json::string(n.to_string())
  }
  let projection : Map[String, Json] = {
    "counts": Json::object(counts),
    "cells": Json::array(rows),
    "firstGained": changes["gained"],
    "firstLost": changes["lost"],
    "pathChanged": @json.to_json(path_changed),
    "matrix": domain.matrix(boxes, model.ipv6),
  }
  if !(model.ctstate is Null) {
    projection["ctstate"] = model.ctstate
  }
  Json::object(projection)
}

///|
// Even a single-cell action validates the entire original document, including
// cells hidden by a filter. Never trust a precomputed projection as input.
fn checked_range(text : String) -> (Json, Json) raise ReviewError {
  let limit = 16 * 1024 * 1024
  if text.length() > limit ||
    @utf8.encode(text).length() > limit ||
    evidence_too_deep(text) {
    raise Rejected("范围报告超过 16 MiB 或嵌套过深")
  }
  let report = @json.parse(
    text,
    reject_duplicate_keys=true,
    preserve_number_repr=true,
  ) catch {
    _ => raise Rejected("范围报告不是有效的 JSON 或含重复字段")
  }
  check_evidence(report) catch {
    _ => raise Rejected("范围报告中的数字必须是精确整数")
  }
  (report, range_projection(report))
}

///|
/// Check a full or compact report. Return exact decimal counts, the first
/// evidence per direction, same-verdict path differences and a bounded
/// source-by-port matrix of original cell indices when applicable.
/// A diagnostics-only document has no verdict. This never replays rules.
#export_name("rangeReport")
pub fn range_report(text : String) -> String {
  let result : Json = checked_range(text).1 catch {
      Rejected(message) => { "error": Json::string(message) }
      InvalidLocation => { "error": "范围报告位置无效" }
    }
  result.stringify()
}
