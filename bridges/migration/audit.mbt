///|
suberror AuditError {
  Failure(String)
}

///|
struct Budget {
  regions : Int32
  total : Int32
  steps : Int32
}

///|
const FLOW = "{\"src\":\"203.0.113.9\",\"dst\":\"198.51.100.20\",\"sport\":42000,\"proto\":\"tcp\",\"dport\":"

///|
fn diagnostic(d : @range.Diagnostic) -> String {
  match d.span {
    Some(pos) => "\{d.code}@L\{pos.line}:\{pos.col}"
    None => d.code
  }
}

///|
enum Action {
  Allow
  Deny
  Unknown(String)
}

///|
fn Action::label(self : Action) -> String {
  match self {
    Allow => "ACCEPT"
    Deny => "DROP"
    Unknown(reason) => "UNKNOWN(\{reason})"
  }
}

///|
/// Only use paired, completed actions. A reported interruption is not a hit.
fn old_action(outcome : @range.Outcome) -> Action raise AuditError {
  match outcome {
    Compared(_, Accept, Accept) => Allow
    Compared(_, Drop, Drop) => Deny
    Compared(_, _, _) => raise Failure("iptables: inconsistent self-comparison")
    RegionLimit => Unknown("regionLimit")
    StepBudget(_, _) => Unknown("stepBudget")
    StepLimit(_, _) => Unknown("stepLimit")
    Unsupported(ds) => {
      let reason = if ds.length() > 0 {
        diagnostic(ds[0])
      } else {
        "unsupported"
      }
      Unknown("unsupported=\{reason}")
    }
  }
}

///|
fn partition(old : Bytes, b : Budget) -> @range.Report raise AuditError {
  let query = @utf8.encode(
    "\{FLOW}[0,65535],\"chain\":\"INPUT\",\"maxRegions\":\{b.regions},\"maxTotalSteps\":\{b.total},\"maxSteps\":\{b.steps}}",
  )
  match @range.compare(old, old, query) {
    Ok(report) => report
    Err(InvalidPolicies(ds)) => {
      let msg = if ds.length() > 0 {
        diagnostic(ds[0])
      } else {
        "invalid policy"
      }
      raise Failure("iptables: \{msg}")
    }
    Err(InvalidQuery(msg)) => raise Failure("budget: \{msg}")
    Err(Inconsistent(msg)) => raise Failure("iptables: \{msg}")
  }
}

///|
/// Each nft interval needs exactly one query, even if several iptables
/// cells intersect it. Never split the batch to reset the upstream limit.
fn evaluate(
  chain : @nft.Chain,
  cuts : Array[Int32],
) -> Array[@nft.Finding] raise AuditError {
  let n = cuts.length() - 1
  guard n > 0 && cuts[0] == 0 && cuts[n] == 65536 else {
    raise Failure("nft: missing endpoints")
  }
  guard n <= 8192 else { raise Failure("nft: more than 8192 intervals") }
  let queries : Array[String] = []
  for i in 0..<n {
    guard cuts[i] < cuts[i + 1] else { raise Failure("nft: unordered cuts") }
    queries.push("\{FLOW}\{cuts[i]}}")
  }
  let results = chain.evaluate("[\{queries.join(",")}]") catch {
    e => raise Failure("nft: \{e.to_string()}")
  }
  guard results.length() == n else { raise Failure("nft: incomplete batch") }
  results
}

///|
struct Audit {
  segments : Array[String]
  gained : Int32
  lost : Int32
  same : Int32
  unknown : Int32
  first_gain : Int32?
  first_loss : Int32?
  steps_used : Int32
  nft_queries : Int32
}

///|
fn audit(old : Bytes, new : Bytes, budget : Budget) -> Audit raise AuditError {
  let ip = partition(old, budget)
  let text = @utf8.decode(new, ignore_bom=true) catch {
    _ => raise Failure("nft: invalid UTF-8")
  }
  let chain = @nft.parse_nft(text) catch {
    e => raise Failure("nft: \{e.to_string()}")
  }
  let cuts = chain.dport_cuts()
  let hits = evaluate(chain, cuts)
  let segments = []
  let mut gained = 0
  let mut lost = 0
  let mut same = 0
  let mut unknown = 0
  let mut first_gain = None
  let mut first_loss = None
  let mut lo = 0
  let mut j = 0
  for cell in ip.cells {
    let span = cell.dport
    guard lo == span.start && lo <= span.end && span.end < 65536 else {
      raise Failure("iptables: invalid coverage")
    }
    let before = old_action(cell.outcome)
    while lo <= span.end {
      guard j < hits.length() && cuts[j] <= lo && lo < cuts[j + 1] else {
        raise Failure("nft: invalid coverage")
      }
      let hi = Int32::min(span.end, cuts[j + 1] - 1)
      let size = hi - lo + 1
      let hit = hits[j].nft
      let after = match hit.verdict {
        Accept => "ACCEPT"
        Drop => "DROP"
      }
      let source = match hit.origin {
        Rule => "rule"
        Policy => "policy"
      }
      let kind = match (before, hit.verdict) {
        (Deny, Accept) => {
          if first_gain is None {
            first_gain = Some(lo)
          }
          gained += size
          "gained"
        }
        (Allow, Drop) => {
          if first_loss is None {
            first_loss = Some(lo)
          }
          lost += size
          "lost"
        }
        (Allow, Accept) | (Deny, Drop) => {
          same += size
          "same"
        }
        (Unknown(_), _) => {
          unknown += size
          "unknown"
        }
      }
      segments.push(
        "[\{lo},\{hi}] \{before.label()} -> \{after} \{source} L\{hit.line}:\{hit.column} \{kind}",
      )
      lo = hi + 1
      if lo == cuts[j + 1] {
        j += 1
      }
    }
  }
  guard lo == 65536 && j == hits.length() && (unknown == 0) == ip.complete() else {
    raise Failure("incomplete interval coverage or inconsistent status")
  }
  {
    segments,
    gained,
    lost,
    same,
    unknown,
    first_gain,
    first_loss,
    steps_used: ip.steps_used,
    nft_queries: hits.length(),
  }
}

///|
fn witness(port : Int32?) -> String {
  match port {
    Some(p) => p.to_string()
    None => "-"
  }
}

///|
fn Audit::render(self : Audit, b : Budget) -> String {
  let lines = [
    "P23 IPv4 TCP 203.0.113.9:42000 -> 198.51.100.20:0-65535 | iptables filter/INPUT -> nft input hook",
    "maxRegions=\{b.regions} maxTotalSteps=\{b.total} maxSteps=\{b.steps} stepsUsed=\{self.steps_used} nftQueries=\{self.nft_queries}",
    self.segments.join("\n"),
    "ports=65536 gained=\{self.gained} lost=\{self.lost} same=\{self.same} unknown=\{self.unknown}",
    "provedChange=\{self.gained + self.lost > 0} complete=\{self.unknown == 0} firstProvedGain=\{witness(self.first_gain)} firstProvedLoss=\{witness(self.first_loss)}",
  ]
  lines.join("\n")
}
