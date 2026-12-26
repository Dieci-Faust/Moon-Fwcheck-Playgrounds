///|
fn main {
  let report = try! @example.report()
  println(report.stringify(indent=2))
}
