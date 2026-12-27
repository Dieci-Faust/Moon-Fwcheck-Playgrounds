///|
pub fn report(format : @fw.ReportFormat) -> String {
  // Keep this literal in sync with fixtures/https.v4. Dependencies skip dev_build.
  let rules =
    #|*filter
    #|:INPUT DROP [0:0]
    #|-A INPUT -p tcp --dport 80 -j DROP
    #|-A INPUT -s 192.0.2.0/24 -p tcp --dport 443 -j ACCEPT
    #|-A INPUT -s 192.0.2.10/32 -p tcp --dport 443 -j DROP
    #|COMMIT
    #|
  let parsed = @fw.parse_iptables_v4(rules)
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
