///|
fn main {
  println(@bridge.queries(@bridge.sample_pcap()).unwrap().stringify())
}
