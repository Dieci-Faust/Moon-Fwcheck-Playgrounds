///|
/// Compact a single-family list of network addresses. Reject host bits
/// before normalizing. This function never reads or rewrites firewall rules.
pub fn compact(cidrs : Array[String]) -> Array[String] raise @ipset.IpError {
  let intervals : Array[@ipset.Interval] = []
  for text in cidrs {
    let cidr = @ipset.Cidr::parse(text, strict=true)
    let first = cidr.network()
    if !intervals.is_empty() && intervals[0].first().family() != first.family() {
      raise @ipset.InvalidRange("mixed address families")
    }
    intervals.push(@ipset.Interval::new(first, cidr.last()))
  }
  @ipset.IpSet::from_ranges(intervals).cidrs().map(c => c.to_string())
}
