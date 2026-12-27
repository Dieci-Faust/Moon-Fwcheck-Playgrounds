///|
fn main {
  // Keep this literal in sync with fixtures/https.v4. Dependencies skip dev_build.
  let rules =
    #|*filter
    #|:INPUT DROP [0:0]
    #|-A INPUT -p tcp --dport 80 -j DROP
    #|  -A INPUT -s 192.0.2.0/24 -p tcp --dport 443 -j ACCEPT
    #|	-A INPUT -s 192.0.2.10/32 -p tcp --dport 443 -j DROP
    #|COMMIT
    #|
  let packet =
    #|{"src":"192.0.2.10","dst":"198.51.100.20","proto":"tcp","sport":49152,"dport":443}
  println(@engine.review(rules, "ipv4", packet))
}
