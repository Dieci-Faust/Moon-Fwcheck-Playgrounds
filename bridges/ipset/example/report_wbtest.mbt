///|
test "a missing interface is unknown while REJECT and DROP are distinct" {
  let before = policy(false, [
    "-A INPUT -i lan0 -p tcp --dport 443 -j ACCEPT", "-A INPUT -p tcp --dport 80 -j REJECT",
  ])
  let after = policy(false, ["-A INPUT -j DROP"])
  let (ports, checks) = compare_packets(
    before,
    after,
    ["192.0.2.10"],
    "198.51.100.20",
  )
  assert_true(checks is { "known": 1, "unknown": 1, "different": 1, .. })
  guard ports
    is [
      { "port": 443, "before": [String(reason)], "after": ["DROP"], .. },
      { "port": 80, "before": ["REJECT"], "after": ["DROP"], .. },
    ] else {
    fail("expected both verdicts or the reason for uncertainty")
  }
  assert_true(reason.contains("MissingInputInterface"))
}
