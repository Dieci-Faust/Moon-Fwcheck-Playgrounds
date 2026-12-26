///|
priv struct Coverage {
  status : String
  violated : @ip.IpSet
  undecided : @ip.IpSet
  reasons : Array[String]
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
  if !self.reasons.is_empty() {
    fields["reasons"] = @json.to_json(self.reasons)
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
  let notes : Notes = { reasons: [], default_accept: false, }
  for i, part in regions {
    let (interval, result, packet) = region(part, req, has_table, notes)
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
    Some(Array([String("implicitDefaultAccept")])) if notes.default_accept =>
      true
    _ => raise Invalid("验证前提与 INPUT 入口或默认裁决不一致")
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
    reasons: notes.reasons,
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
  if table != Json::null() {
    ignore(integer(table, 20000))
  }
  let results = []
  let totals : Map[String, Int32] = { "proven": 0, "violated": 0, "unknown": 0 }
  for i, check in checks {
    let result = coverage(check, requirements[i], i, table != Json::null())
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
/// Only previously satisfied addresses can be confirmed regressions.
fn regressions(
  network : @ip.IpSet,
  old_violated : @ip.IpSet,
  old_undecided : @ip.IpSet,
  new_violated : @ip.IpSet,
) -> Json {
  let satisfied = network.difference(old_violated.union(old_undecided))
  cidrs(satisfied.intersection(new_violated))
}

///|
fn checked(
  requirements : String,
  before : String,
  after : String,
) -> Json raise PolicyError {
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
  let (old, _) = report(before, "before.v4", requests)
  let (current, summary) = report(after, "after.v4", requests)
  let checks : Array[Json] = []
  let packets : Array[Json] = []
  for i, req in requests {
    let a = old[i]
    let b = current[i]
    let source = b.regions[b.selected].first()
    guard a.regions.search_by(r => r.first() <= source && source <= r.last())
      is Some(previous) else {
      raise Invalid("旧版区域未覆盖新版代表包")
    }
    packets.push(query(b.packet))
    checks.push({
      "index": i,
      "expect": req.expect,
      "src": req.src,
      "before": a.describe(),
      "after": b.describe(),
      "regressed": regressions(req.network, a.violated, a.undecided, b.violated),
      "beforeRegionIndex": previous,
      "regionIndex": b.selected,
    })
  }
  {
    "packets": Json::array(packets),
    "checks": Json::array(checks),
    "summary": summary,
  }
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
  let result : Json = checked(requirements, beforeReport, afterReport) catch {
    Invalid(message) => { "error": Json::string(message) }
  }
  result.stringify()
}

///|
/// Four addresses now violate the requirement. One already violated it,
/// one was undecided, and only the remaining two are confirmed regressions.
pub fn example() -> Json {
  fn one(cidr : String) -> @ip.IpSet {
    try! @ip.IpSet::from_cidrs([cidr])
  }
  {
    "regressed": regressions(
      one("192.0.2.0/29"),
      one("192.0.2.0/32"),
      one("192.0.2.1/32"),
      one("192.0.2.0/30"),
    ),
  }
}
