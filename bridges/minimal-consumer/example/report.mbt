///|
pub fn report(format : @fw.ReportFormat) -> String {
  let parsed = @fw.parse_iptables_v4(sample_rules)
  let packet = @fw.Packet::new(
    @fw.IpAddr::parse("192.0.2.10").unwrap(),
    @fw.IpAddr::parse("198.51.100.20").unwrap(),
    Tcp,
    49152,
    443,
  ).unwrap()
  let trace = @fw.trace_packet(parsed.policy, packet, "filter", "INPUT")
  @fw.render_report(
    format,
    source_uri="fixtures/https.v4",
    parse_diagnostics=parsed.diagnostics,
    diagnostics=@fw.analyze_policy(parsed.policy),
    traces=[trace],
  )
}
