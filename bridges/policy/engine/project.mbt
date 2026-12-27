///|
priv struct Coverage {
  status : String
  violated : @ip.IpSet
  undecided : @ip.IpSet
  evidence : Evidence
  implicit_accept : Bool
  regions : Array[@ip.Interval]
  selected : Int32
  packet : @fw.Packet
}

///|
fn cidrs(set : @ip.IpSet) -> Json {
  @json.to_json(set.cidrs().map(c => c.to_string()))
}

///|
fn Coverage::describe(self : Coverage) -> Json {
  let fields : Map[String, Json] = {
    "status": Json::string(self.status),
    "violated": cidrs(self.violated),
    "undecided": cidrs(self.undecided),
  }
  if !self.evidence.reasons.is_empty() {
    fields["reasons"] = @json.to_json(self.evidence.reasons)
  }
  if self.implicit_accept {
    fields["assumptions"] = ["implicitDefaultAccept"]
  }
  Json::object(fields)
}

///|
fn coverage(
  value : Json,
  req : Requirement,
  index : Int32,
  has_table : Bool,
  snapshot : InputSnapshot?,
) -> Coverage raise PolicyError {
  guard value
    is {
      "index": number,
      "expect": String(expect),
      "maxSteps": limit,
      "status": String(status),
      "counterexample": counterexample,
      "assumptions"? : assumptions,
      "context": {
        "chain": "INPUT",
        "proto": "tcp",
        "inIface": Null,
        "outIface": Null,
        ..
      },
      "regions": Array(regions),
      ..
    } &&
    integer(number, 15) == index &&
    expect == req.expect &&
    integer(limit, 10000) == 10000 &&
    !regions.is_empty() else {
    raise Invalid("核对序号、预期或入口与要求不一致")
  }
  let all : Array[@ip.Interval] = []
  let violations = []
  let unknown = []
  let mut first_violation = None
  let mut first_unknown = None
  let packets = []
  let evidence : Evidence = {
    snapshot,
    reasons: [],
    rule_accept: [],
    default_accept: [],
    drop: [],
    reject: [],
  }
  for i, part in regions {
    let (interval, result, packet) = region(part, req, has_table, evidence)
    guard i < 256 else {
      raise Invalid(
        "每项要求最多 256 个已追踪区域，请拆分要求或缩小范围",
      )
    }
    // Check before IPSet normalizes intervals, which would hide duplicates.
    if all.last() is Some(prev) && prev.last() >= interval.first() {
      raise Invalid("源地址区域重叠或次序有误")
    }
    all.push(interval)
    packets.push(packet)
    if result == "violated" {
      if first_violation is None {
        first_violation = Some(i)
      }
      violations.push(interval)
    } else if result == "undecided" {
      if first_unknown is None {
        first_unknown = Some(i)
      }
      unknown.push(interval)
    }
  }
  let implicit_accept = match assumptions {
    None => false
    Some(Array([String("implicitDefaultAccept")])) if !evidence.default_accept.is_empty() =>
      true
    _ => raise Invalid("验证前提与 INPUT 入口或默认裁决不一致")
  }
  if snapshot is Some(input) &&
    implicit_accept != (input.implicit && !evidence.default_accept.is_empty()) {
    raise Invalid(
      "范围报告的默认策略或推定放行与规则快照不一致",
    )
  }
  guard @ip.IpSet::from_ranges(all) == req.network else {
    raise Invalid("源地址区域存在缺口或超出要求范围")
  }
  let selected = first_violation.unwrap_or(first_unknown.unwrap_or(0))
  if first_violation is Some(v) {
    guard status == "VIOLATED" && integer(counterexample, 255) == v else {
      raise Invalid("反例索引与首个违反区域不一致")
    }
  } else {
    let proof = if first_unknown is Some(_) { "UNKNOWN" } else { "PROVEN" }
    guard counterexample is Null && status == proof else {
      raise Invalid("证明状态与区域结果不一致")
    }
  }
  {
    status,
    selected,
    regions: all,
    evidence,
    implicit_accept,
    packet: packets[selected],
    violated: @ip.IpSet::from_ranges(violations),
    undecided: @ip.IpSet::from_ranges(unknown),
  }
}

///|
fn report(
  text : String,
  uri : String,
  requirements : Array[Requirement],
  rules : String?,
) -> (Array[Coverage], Json) raise PolicyError {
  guard decode(text, 16 * 1024 * 1024)
    is {
      "family": "ipv4",
      "sourceUri": String(source),
      "parseDiagnostics": [],
      "diagnostics": Array(_),
      "tableIndex": table,
      "checks": Array(checks),
      "summary": summary,
      ..
    } &&
    source == uri &&
    checks.length() == requirements.length() else {
    raise Invalid(
      "验证报告的来源、地址族、解析状态或要求数量有误",
    )
  }
  let index = if table is Null { None } else { Some(integer(table, 20000)) }
  let snapshot = match rules {
    Some(raw) => Some(input_snapshot(raw, index))
    None => None
  }
  let results = []
  let totals : Map[String, Int32] = { "proven": 0, "violated": 0, "unknown": 0 }
  for i, check in checks {
    let result = coverage(check, requirements[i], i, index is Some(_), snapshot)
    totals[result.status.to_lower()] += 1
    results.push(result)
  }
  guard summary is Object(counts) && counts.length() == 3 else {
    raise Invalid("验证报告的汇总数量不一致")
  }
  for key, count in totals {
    guard counts.get(key) is Some(value) && integer(value, 16) == count else {
      raise Invalid("验证报告的汇总数量不一致")
    }
  }
  (results, @json.to_json(totals))
}

///|
priv struct ViolationOrigins {
  existing : @ip.IpSet
  regressed : @ip.IpSet
  previously_unknown : @ip.IpSet
}

///|
/// Partition only the new violations by the old result for this requirement.
/// Both reports have already been checked for disjoint, exhaustive coverage.
fn violation_origins(
  network : @ip.IpSet,
  old_violated : @ip.IpSet,
  old_undecided : @ip.IpSet,
  new_violated : @ip.IpSet,
) -> ViolationOrigins {
  let satisfied = network.difference(old_violated.union(old_undecided))
  {
    existing: old_violated.intersection(new_violated),
    regressed: satisfied.intersection(new_violated),
    previously_unknown: old_undecided.intersection(new_violated),
  }
}

///|
fn Coverage::containing(
  self : Coverage,
  source : @ip.Address,
) -> Int32 raise PolicyError {
  guard self.regions.search_by(r => r.first() <= source && source <= r.last())
    is Some(index) else {
    raise Invalid("区域未覆盖所选代表包")
  }
  index
}

///|
fn checked_reports(
  requirements : String,
  before : String,
  after : String,
  mode~ : ProjectionMode = Policy,
) -> (Array[Requirement], Array[Coverage], Array[Coverage], Json) raise PolicyError {
  let limit = 256 * 1024
  guard requirements.length() <= limit &&
    @utf8.encode(requirements).length() <= limit else {
    raise Invalid("要求文件不能超过 256 KiB")
  }
  guard decode(requirements, limit) is Array(items) &&
    !items.is_empty() &&
    items.length() <= 16 else {
    raise Invalid("请提供 1 至 16 项范围要求")
  }
  let requests = items.map(requirement)
  let (left, right) = match mode {
    Editor(a, b) => (Some(a), Some(b))
    _ => (None, None)
  }
  let (old, _) = report(before, "before.v4", requests, left)
  let (current, summary) = report(after, "after.v4", requests, right)
  (requests, old, current, summary)
}

///|
priv enum ProjectionMode {
  Policy
  Regressions
  Editor(String, String)
}

///|
fn checked(
  requirements : String,
  before : String,
  after : String,
  mode : ProjectionMode,
) -> Json raise PolicyError {
  let (requests, old, current, summary) = checked_reports(
    requirements,
    before,
    after,
    mode~,
  )
  let checks : Array[Json] = []
  let packets : Array[Json] = []
  let origins : Array[Json] = []
  let access : Array[Json] = []
  for i, req in requests {
    let a = old[i]
    let b = current[i]
    let parts = violation_origins(
      req.network,
      a.violated,
      a.undecided,
      b.violated,
    )
    if mode is Regressions {
      // IPSet intervals are in numeric order. The selected address may
      // fall inside an original region on either side of the comparison.
      guard parts.regressed.intervals() is [first, ..] else { continue }
      let source = first.first()
      packets.push(query(req.packet(source.to_string())))
      checks.push({
        "index": i,
        "beforeRegionIndex": a.containing(source),
        "regionIndex": b.containing(source),
      })
      continue
    }
    let regressed = cidrs(parts.regressed)
    if mode is Editor(_, _) {
      access.push(access_changes(i, a, b))
      origins.push({
        "index": i,
        "existing": cidrs(parts.existing),
        "regressed": regressed,
        "previouslyUnknown": cidrs(parts.previously_unknown),
      })
    }
    packets.push(query(b.packet))
    checks.push({
      "index": i,
      "expect": req.expect,
      "src": req.src,
      "before": a.describe(),
      "after": b.describe(),
      "regressed": regressed,
      "beforeRegionIndex": a.containing(b.regions[b.selected].first()),
      "regionIndex": b.selected,
    })
  }
  if mode is Regressions {
    return {
      "packets": Json::array(packets),
      "selections": Json::array(checks),
    }
  }
  let projection : Json = {
    "packets": Json::array(packets),
    "checks": Json::array(checks),
    "summary": summary,
  }
  if mode is Editor(_, _) {
    {
      "projection": projection,
      "origins": Json::array(origins),
      "access": Json::array(access),
    }
  } else {
    projection
  }
}

///|
fn render_projection(
  requirements : String,
  before : String,
  after : String,
  mode : ProjectionMode,
) -> String {
  let result : Json = checked(requirements, before, after, mode) catch {
    Invalid(message) => { "error": Json::string(message) }
  }
  result.stringify()
}

///|
/// Project two verify --mode ranges reports into one replay query per check.
/// Region indices refer to the original new report, without renumbering.
#export_name("project")
pub fn project(
  requirements : String,
  beforeReport : String,
  afterReport : String,
) -> String {
  render_projection(requirements, beforeReport, afterReport, Policy)
}

///|
/// Keep the v1 projection byte-for-byte comparable with the saved file.
/// Violation origins and access changes are only for local display.
#export_name("projectForEditor")
pub fn project_for_editor(
  requirements : String,
  beforeReport : String,
  afterReport : String,
  beforeRules : String,
  afterRules : String,
) -> String {
  render_projection(
    requirements,
    beforeReport,
    afterReport,
    Editor(beforeRules, afterRules),
  )
}

///|
/// Select one replay query per nonempty regression set. Keep the original
/// requirement indices, including distinct indices for repeated requirements.
#export_name("selectRegressions")
pub fn select_regressions(
  requirements : String,
  beforeReport : String,
  afterReport : String,
) -> String {
  render_projection(requirements, beforeReport, afterReport, Regressions)
}

///|
/// Four addresses now violate the requirement. One already violated it,
/// one was undecided, and only the remaining two are confirmed regressions.
pub fn example() -> Json {
  fn one(cidr : String) -> @ip.IpSet {
    try! @ip.IpSet::from_cidrs([cidr])
  }
  {
    "regressed": cidrs(
      violation_origins(
        one("192.0.2.0/29"),
        one("192.0.2.0/32"),
        one("192.0.2.1/32"),
        one("192.0.2.0/30"),
      ).regressed,
    ),
  }
}
