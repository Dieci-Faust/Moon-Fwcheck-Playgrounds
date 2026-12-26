///|
/// Pair the pinned CLI's two-sided comparison with a fresh library analysis.
fn main {
  let parsed = @fw.parse_iptables_v4(rules_text)
  let analysis = @fw.render_report(
    Sarif,
    source_uri="fixtures/before.v4",
    parse_diagnostics=parsed.diagnostics,
    diagnostics=@fw.analyze_policy(parsed.policy),
    traces=[],
  )
  let combined = try! @merge.merge([compare_text, analysis])
  println(combined)
}
