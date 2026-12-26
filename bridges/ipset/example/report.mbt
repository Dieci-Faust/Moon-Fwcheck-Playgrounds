///|
using @json {to_json}

///|
fn rule(cidr : String, action : String) -> String {
  "-A INPUT -s \{cidr} -p tcp --dport 443 -j \{action}"
}

///|
fn policy(ipv6 : Bool, rules : Array[String]) -> @fw.PolicyFile {
  let text = "*filter\n:INPUT DROP [0:0]\n" + rules.join("\n") + "\nCOMMIT\n"
  let parsed = if ipv6 {
    @fw.parse_iptables_v6(text)
  } else {
    @fw.parse_iptables_v4(text)
  }
  guard parsed.diagnostics.is_empty() else {
    abort(@debug.to_string(parsed.diagnostics))
  }
  parsed.policy
}

///|
fn trace(
  policy : @fw.PolicyFile,
  src : String,
  dst : String,
  port : Int32,
) -> @fw.TraceResult {
  let packet = @fw.Packet::new(
    @fw.IpAddr::parse(src).unwrap(),
    @fw.IpAddr::parse(dst).unwrap(),
    Tcp,
    49152,
    port,
  ).unwrap()
  @fw.trace_packet(policy, packet, "filter", "INPUT")
}

///|
fn verdict(result : @fw.TraceResult) -> String? {
  match result.outcome {
    RuleVerdict(Accept) | DefaultPolicy(Accept) => Some("ACCEPT")
    RuleVerdict(Drop) | DefaultPolicy(Drop) => Some("DROP")
    RuleVerdict(Reject) | DefaultPolicy(Reject) => Some("REJECT")
    _ => None
  }
}

///|
fn describe(cidrs : Array[String], policy : @fw.PolicyFile) -> Json {
  {
    "cidrs": to_json(cidrs),
    "count": to_json(cidrs.length()),
    "diagnostics": to_json(@fw.analyze_policy(policy).map(d => d.code)),
  }
}

///|
fn unresolved(result : @fw.TraceResult) -> String {
  match result.steps.last() {
    Some({ event: Uncertain(_, reasons), .. }) =>
      "UncertainMatch \{@debug.to_string(reasons)}"
    _ => @debug.to_string(result.outcome)
  }
}

///|
fn compare_packets(
  before : @fw.PolicyFile,
  after : @fw.PolicyFile,
  sources : Array[String],
  destination : String,
) -> (Json, Json) {
  let mut known = 0
  let mut unknown = 0
  let mut different = 0
  let mut before_steps = 0
  let mut after_steps = 0
  let mut changed = 0
  let by_port : Array[Json] = []
  for port in [443, 80] {
    let original = []
    let compacted = []
    for src in sources {
      let a = trace(before, src, destination, port)
      let b = trace(after, src, destination, port)
      before_steps += a.steps.length()
      after_steps += b.steps.length()
      if a.steps.length() != b.steps.length() {
        changed += 1
      }
      let x = verdict(a)
      let y = verdict(b)
      match (x, y) {
        (Some(left), Some(right)) => {
          known += 1
          if left != right {
            different += 1
          }
        }
        _ => unknown += 1
      }
      original.push(x.unwrap_or_else(() => unresolved(a)))
      compacted.push(y.unwrap_or_else(() => unresolved(b)))
    }
    by_port.push({
      "port": to_json(port),
      "before": to_json(original),
      "after": to_json(compacted),
    })
  }
  let checks : Json = {
    "total": to_json(known + unknown),
    "known": to_json(known),
    "unknown": to_json(unknown),
    "different": to_json(different),
    "stepCountChanged": to_json(changed),
    "beforeSteps": to_json(before_steps),
    "afterSteps": to_json(after_steps),
  }
  (to_json(by_port), checks)
}

///|
fn compare_list(
  ipv6 : Bool,
  window : String,
  sources : Array[String],
  destination : String,
  cidrs : Array[String],
) -> Json raise @ipset.IpError {
  let merged = compact(cidrs)
  let before = policy(ipv6, cidrs.map(c => rule(c, "ACCEPT")))
  let after = policy(ipv6, merged.map(c => rule(c, "ACCEPT")))
  let (by_port, checks) = compare_packets(before, after, sources, destination)
  {
    "family": if ipv6 {
      "ipv6"
    } else {
      "ipv4"
    },
    "window": to_json(window),
    "sources": to_json(sources),
    "destination": to_json(destination),
    "before": describe(cidrs, before),
    "after": describe(merged, after),
    "byPort": by_port,
    "checks": checks,
  }
}

///|
/// Deliberately move an allow across an intervening DROP for this negative test.
fn counterexample() -> Json raise @ipset.IpError {
  let first = "192.0.2.8/31"
  let second = "192.0.2.10/31"
  let exception = rule("192.0.2.10/32", "DROP")
  let before = policy(false, [
    rule(first, "ACCEPT"),
    exception,
    rule(second, "ACCEPT"),
  ])
  guard compact([first, second]) is [merged] else { abort("expected one /30") }
  let after = policy(false, [rule(merged, "ACCEPT"), exception])
  let src = "192.0.2.10"
  let a = trace(before, src, "198.51.100.20", 443)
  let b = trace(after, src, "198.51.100.20", 443)
  {
    "source": to_json(src),
    "port": 443,
    "before": to_json(verdict(a).unwrap()),
    "after": to_json(verdict(b).unwrap()),
    "beforeLine": to_json(a.stop_span.unwrap().line),
    "afterLine": to_json(b.stop_span.unwrap().line),
  }
}

///|
/// Enumerate the eight addresses in each window and both neighboring addresses.
pub fn report() -> Json raise @ipset.IpError {
  let v4 = compare_list(
    false,
    "192.0.2.8/29",
    [
      for i in 7..<=16 => "192.0.2.\{i}"
    ],
    "198.51.100.20",
    [
      "192.0.2.8/31", "192.0.2.10/31", "192.0.2.10/31", "192.0.2.12/32", "192.0.2.13/32",
      "192.0.2.15/32",
    ],
  )
  let v6 = compare_list(
    true,
    "2001:db8::8/125",
    [
      for i in 7..<=16 => "2001:db8::\{i.to_string(radix=16)}"
    ],
    "2001:db8:1::20",
    [
      "2001:db8::8/127", "2001:db8::a/127", "2001:db8::a/127", "2001:db8::c/128",
      "2001:db8::d/128", "2001:db8::f/128",
    ],
  )
  { "cases": [v4, v6], "counterexample": counterexample() }
}
