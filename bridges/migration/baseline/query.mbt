///|
/// The fixed 5467c55 archive only exposes the JSON range entry point.
fn compare_old(
  old : Bytes,
  b : Budget,
) -> Result[@range.Report, @range.Failure] {
  let query = @utf8.encode(
    "\{FLOW}[0,65535],\"chain\":\"INPUT\",\"maxRegions\":\{b.regions},\"maxTotalSteps\":\{b.total},\"maxSteps\":\{b.steps}}",
  )
  @range.compare(old, old, query)
}
