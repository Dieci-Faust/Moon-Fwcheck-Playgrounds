///|
fn main {
  let packet =
    #|{"src":"192.0.2.10","dst":"198.51.100.20","proto":"tcp","sport":49152,"dport":443}
  println(@engine.review(example, "ipv4", packet))
}
