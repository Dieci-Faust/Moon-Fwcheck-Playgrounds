///|
#derive(@json.FromJson)
priv struct Probe {
  src : String
  dst : String
  sport : Int32
  dport : Int32
  proto : String
  chain : String
  inIface : String?
  outIface : String?
}

///|
#derive(@json.FromJson)
priv struct Fixture {
  id : String
  ipv6 : Bool
  rules : String
  probes : Array[Probe]
  expect : Array[String]
}

///|
fn verdict(v : @fw.TraceVerdict) -> String {
  match v {
    Accept => "ACCEPT"
    Drop => "DROP"
    Reject => "REJECT"
  }
}

///|
fn observe(policy : @fw.PolicyFile, q : Probe) -> String raise {
  guard @fw.IpAddr::parse(q.src) is Some(src) &&
    @fw.IpAddr::parse(q.dst) is Some(dst) &&
    (src is V6(_)) == policy.is_ipv6 &&
    (dst is V6(_)) == policy.is_ipv6 &&
    @fw.Protocol::parse(q.proto) is Some(proto) &&
    proto.supports_ports() &&
    @fw.Packet::new(
      src,
      dst,
      proto,
      q.sport,
      q.dport,
      in_iface?=q.inIface,
      out_iface?=q.outIface,
    )
    is Some(packet) else {
    fail("invalid TCP/UDP probe")
  }
  let t = @fw.trace_packet(policy, packet, "filter", q.chain)
  guard t.stop_span is Some(span) else { fail("missing stop span") }
  let label = match t.outcome {
    RuleVerdict(v) => verdict(v)
    DefaultPolicy(v) => {
      guard policy.tables[0].find_chain(t.stop_chain) is Some(chain) &&
        chain.default_policy != None &&
        chain.span == span else {
        fail("expected a declared default policy")
      }
      "default:" + verdict(v)
    }
    UncertainMatch =>
      match t.steps.last() {
        Some({ event: Uncertain(_, [MissingInputInterface]), .. }) =>
          "unknown:inIface"
        Some(
          {
            event: Uncertain(_, [UnmodeledMatch(["conntrack", "--ctstate"])]),
            ..
          },
        ) => "unknown:conntrack"
        _ => fail("unexpected uncertainty")
      }
    _ => fail("unexpected trace outcome")
  }
  "\{label}@\{span.line}"
}

///|
fn replay(f : Fixture) -> String raise {
  guard 1 <= f.probes.length() &&
    f.probes.length() <= 64 &&
    f.probes.length() == f.expect.length() else {
    fail("probe count mismatch")
  }
  let parsed = if f.ipv6 {
    @fw.parse_iptables_v6(f.rules)
  } else {
    @fw.parse_iptables_v4(f.rules)
  }
  // The root parser also marks bare fragments as committed. Only an
  // explicit table checks that built-in defaults were actually declared.
  guard parsed.diagnostics.is_empty() &&
    parsed.policy.tables
    is [{ name: "filter", committed: true, has_parse_errors: false, span, .. }] &&
    @fw.lex_iptables(f.rules).tokens.any(token => {
      token.span == span && token.kind is TableHeader("filter")
    }) else {
    fail("expected one complete filter table")
  }
  let labels = []
  for i, q in f.probes {
    let label = observe(parsed.policy, q)
    guard label == f.expect[i] else {
      fail("probe \{i+1}: expected \{f.expect[i]}, got \{label}")
    }
    labels.push(label)
  }
  f.id + " " + labels.join(" ")
}

///|
fn main {
  // Only the checked-in public samples are passed on the command line.
  let input : Array[Fixture] = try {
    // Node includes both its executable and the script path.
    guard @env.args().last() is Some(arg) else {
      fail("expected one public batch")
    }
    @json.from_json(@json.parse(arg, reject_duplicate_keys=true))
  } catch {
    _ => {
      eprintln("Invalid case batch")
      @env.exit(2)
    }
  }
  for f in input {
    println(replay(f)) catch {
      error => {
        eprintln("\{f.id}: \{error}")
        @env.exit(1)
      }
    }
  }
}
