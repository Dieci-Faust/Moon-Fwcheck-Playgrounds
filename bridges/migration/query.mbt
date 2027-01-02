///|
fn compare_old(
  old : Bytes,
  b : Budget,
) -> Result[@range.Report, @range.Failure] {
  let query = @range.Query::new(
    src="203.0.113.9",
    dst="198.51.100.20",
    sport=@fw.PortRange::single(42000).unwrap(),
    dport=@fw.PortRange::any(),
    max_regions=b.regions,
    max_total_steps=b.total,
    max_steps=b.steps,
  )
  match query {
    Ok(q) => @range.compare_query(old, old, q)
    Err(error) => Err(error)
  }
}
