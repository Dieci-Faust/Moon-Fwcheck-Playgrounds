///|
fn demo() -> String raise @nft.Problem {
  let reports = []
  for
    (name, rules) in [
      ("input.nft", single_text),
      ("multichain.nft", multi_text),
      ("tied.nft", tied_text),
    ] {
    reports.push("[\{name}]")
    reports.push(
      @replay.compare(rules, packets_text, iptables_v4=reference_text),
    )
  }
  reports.join("\n")
}

///|
#cfg(target="js")
const ARG_PREFIX = 2

///|
#cfg(not(target="js"))
const ARG_PREFIX = 1

///|
fn main {
  // The sample must never silently report its embedded policy for user files.
  guard @env.args().length() == ARG_PREFIX else {
    eprintln("demo takes no arguments. Use cmd/compare for files")
    @env.exit(2)
  }
  let report = demo() catch {
    err => {
      eprintln(err.to_string())
      @env.exit(2)
    }
  }
  println(report)
}
