///|
#derive(@json.FromJson)
priv struct Query {
  src : String
  dst : String
  proto : String
  sport : Int32
  dport : Int32
}

///|
fn verdict(action : @nft.Verdict) -> String {
  match action {
    Accept => "ACCEPT"
    Drop => "DROP"
  }
}

///|
fn evidence(d : @nft.Decision) -> String {
  let source = match d.origin {
    Rule => "rule"
    Policy => "policy"
  }
  "\{verdict(d.verdict)} \{source} L\{d.line}:\{d.column}"
}

///|
/// The order of members within a tied group is for display only.
fn step_text(step : @nft.PriorityStep) -> String {
  let hits = step.hits.map(hit => {
    let label = "\{hit.table}.\{hit.chain} \{evidence(hit.decision)}"
    if step.order_known {
      label
    } else if hit.required {
      "required " + label
    } else {
      "possible " + label
    }
  })
  if step.order_known {
    "\{step.priority}: " + hits.join(", ")
  } else {
    "\{step.priority} unordered: {" + hits.join(", ") + "}"
  }
}

///|
/// Re-run the same tuple via the public Fwcheck API. Check the stopping
/// position as well as the action: two DROP results may have different causes.
fn check_reference(
  policy : @fw.PolicyFile,
  q : Query,
  reference : @nft.Decision,
  index : Int32,
) -> Unit raise @nft.Problem {
  let pos = "packets[\{index}]"
  guard q.proto == "tcp" &&
    @fw.IpAddr::parse(q.src) is Some(src) &&
    src is V4(_) &&
    src.to_string() == q.src &&
    @fw.IpAddr::parse(q.dst) is Some(dst) &&
    dst is V4(_) &&
    dst.to_string() == q.dst &&
    @fw.Packet::new(src, dst, Tcp, q.sport, q.dport) is Some(packet) else {
    raise @nft.Invalid(pos, "expected a canonical IPv4 TCP tuple")
  }
  let trace = @fw.trace_packet(policy, packet, "filter", "INPUT")
  let agrees = match (trace.outcome, reference.origin, reference.verdict) {
    (RuleVerdict(Accept), Rule, Accept)
    | (RuleVerdict(Drop), Rule, Drop)
    | (DefaultPolicy(Accept), Policy, Accept)
    | (DefaultPolicy(Drop), Policy, Drop) => true
    _ => false
  }
  guard agrees &&
    trace.stop_span is Some(span) &&
    span.line == reference.line &&
    span.col == reference.column else {
    raise @nft.Invalid(pos, "INPUT verdict, origin or stop position differs")
  }
}

///|
fn render(
  packets : String,
  iptables : String,
  rows : Array[@nft.PathFinding],
) -> String raise @nft.Problem {
  let queries : Array[Query] = @json.from_json(@json.parse(packets)) catch {
    _ => raise @nft.Invalid("packets", "cannot read validated queries")
  }
  guard queries.length() == rows.length() else {
    raise @nft.Incomplete("packets", "result count differs from query count")
  }
  let policy = @fw.parse_iptables_v4(iptables.replace_all(old="\r\n", new="\n")).policy
  let lines = []
  for i, q in queries {
    let row = rows[i]
    guard row.iptables is Some(reference) else {
      raise @nft.Incomplete("packets[\{i}]", "missing INPUT result")
    }
    check_reference(policy, q, reference, i)
    let comparison = if reference.verdict == row.verdict {
      "same"
    } else {
      "different"
    }
    let tuple = "\{q.proto} \{q.src}:\{q.sport} -> \{q.dst}:\{q.dport}"
    lines.push(
      "#\{i + 1} \{tuple} | INPUT \{evidence(reference)} | nft \{verdict(row.verdict)} (\{comparison})",
    )
    lines.push("  " + row.path.map(step_text).join(" -> "))
  }
  lines.join("\n")
}

///|
/// Compare an ordered batch, preserving duplicate queries. Validate the original
/// JSON (including numeric spelling and duplicate keys) before decoding labels.
/// No caller receives a partial report if a later packet cannot be traced.
pub fn compare(
  nft : String,
  packets : String,
  iptables_v4~ : String,
) -> String raise @nft.Problem {
  let rows = @nft.parse_ruleset(nft).evaluate(packets, iptables_v4~)
  render(packets, iptables_v4, rows)
}
