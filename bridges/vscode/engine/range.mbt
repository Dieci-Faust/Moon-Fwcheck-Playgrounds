///|
// A projection of the external M18 document. Never read the source URIs or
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
// At most 256 allocated cells and four unallocated tail rectangles. Check
// containment and all pairwise intersections, then require exact volume.
// This also handles a locally partitioned grid without expanding any axis.
fn RangeBox::check(
  self : RangeBox,
  domain : RangeBox,
  seen : Array[RangeBox],
) -> Unit raise ReviewError {
  for i, (lo, hi) in self.axes {
    let (a, b) = domain.axes[i]
    guard a <= lo && hi <= b else { raise Rejected("格子超出报告范围") }
  }
  for other in seen {
    let mut ordered = false
    let mut separated = false
    for i, (lo, hi) in self.axes {
      let (a, b) = other.axes[i]
      if !ordered && a != lo {
        guard a < lo else {
          raise Rejected("格子顺序与四轴下界不符")
        }
        ordered = true
      }
      if b < lo || hi < a {
        separated = true
      }
    }
    guard separated else {
      raise Rejected("范围报告含重叠或重复的格子")
    }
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
  let doc = range_fields(report, [
    "model", "region", "budget", "cells", "diagnostics", "verdict", "firstDifference",
    "leftUri", "rightUri",
  ])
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
  let budget = RangeBudget::parse(doc["budget"])
  guard cells.length() <=
    (if unsupported || budget.regions == 0 { 1 } else { budget.regions + 4 }) else {
    raise Rejected("格子数与诊断或预算不符")
  }
  range_diagnostics(diagnostics, Some((left, right, model)))
  let totals : Map[String, BigInt] = {
    "gained": 0,
    "lost": 0,
    "sameVerdict": 0,
    "unknown": 0,
  }
  let seen = []
  let rows : Array[Json] = []
  let mut first = Json::null()
  let mut volume = BigInt(0)
  for i, cell in cells {
    let fields = range_fields(cell, [
      "region", "leftSteps", "rightSteps", "left", "right", "reason",
    ])
    let box = RangeBox::parse(fields["region"], model.ipv6)
    box.check(domain, seen)
    seen.push(box)
    let kind = budget.classify(fields, model, box, i, unsupported) catch {
      Rejected(message) => raise Rejected("格 \{i}，\{message}")
      InvalidLocation => raise InvalidLocation
    }
    if kind is ("gained" | "lost") && first is Null {
      first = @json.to_json(i)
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
  { "counts": Json::object(counts), "cells": Json::array(rows) }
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
/// Check the original M18 report and return counts as decimal strings.
/// A diagnostics-only document has no verdict. This never replays rules.
#export_name("rangeReport")
pub fn range_report(text : String) -> String {
  let result : Json = checked_range(text).1 catch {
      Rejected(message) => { "error": Json::string(message) }
      InvalidLocation => { "error": "范围报告位置无效" }
    }
  result.stringify()
}
