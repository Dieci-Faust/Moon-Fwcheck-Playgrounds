///|
let full : Budget = { regions: 256, total: 50000, steps: 10000, }

///|
let old_mixed = b"*filter\n:INPUT ACCEPT [0:0]\n-A INPUT -p tcp --dport 22 -j DROP\nCOMMIT\n"

///|
let new_mixed = b"table ip filter {\n    chain input {\n        type filter hook input priority 0; policy accept;\n        tcp dport 8001 drop\n    }\n}\n"

///|
let old_all = b"*filter\n:INPUT ACCEPT [0:0]\nCOMMIT\n"

///|
let new_all = b"table ip filter {\n    chain input {\n        type filter hook input priority 0; policy accept;\n    }\n}\n"

///|
test "the old query fixes one IPv4 TCP flow and varies only dport" {
  let report = partition(old_all, full)
  assert_eq(report.cells.length(), 1)
  let cell = report.cells[0]
  assert_eq(cell.src, @fw.IpRange::parse_cidr("203.0.113.9").unwrap())
  assert_eq(cell.dst, @fw.IpRange::parse_cidr("198.51.100.20").unwrap())
  assert_eq(cell.sport, @fw.PortRange::single(42000).unwrap())
  assert_eq(cell.dport, @fw.PortRange::any())
  assert_true(cell.outcome is Compared({ proto: Tcp, .. }, Accept, Accept))
  assert_true(
    compare_old(b"bad", { ..full, steps: 0, }) is Err(InvalidQuery(_)),
  )
}

///|
test "a first gain cannot hide a later loss or the remaining ports" {
  let r = audit(old_mixed, new_mixed, full)
  assert_eq(r.segments, [
    "[0,21] ACCEPT -> ACCEPT policy L3:44 same", "[22,22] DROP -> ACCEPT policy L3:44 gained",
    "[23,8000] ACCEPT -> ACCEPT policy L3:44 same", "[8001,8001] ACCEPT -> DROP rule L4:9 lost",
    "[8002,65535] ACCEPT -> ACCEPT policy L3:44 same",
  ])
  assert_eq((r.first_gain, r.first_loss), (Some(22), Some(8001)))
  assert_eq((r.gained, r.lost, r.same, r.unknown), (1, 1, 65534, 0))
  assert_eq((r.steps_used, r.nft_queries), (10, 3))
}

///|
test "two iptables regions do not prove the absence of losses" {
  let b = { ..full, regions: 2, }
  let r = audit(old_mixed, new_mixed, b)
  assert_eq((r.gained, r.lost, r.same, r.unknown), (1, 0, 22, 65513))
  assert_eq(
    r.segments[3],
    "[8001,8001] UNKNOWN(regionLimit) -> DROP rule L4:9 unknown",
  )
  assert_true(
    r
    .render(b)
    .contains(
      "provedChange=true complete=false firstProvedGain=22 firstProvedLoss=-",
    ),
  )
}

///|
test "shared step budget is counted on both sides of self-comparison" {
  for (total, gain, loss) in [(5, 0, 0), (6, 1, 0), (9, 1, 0), (10, 1, 1)] {
    let r = audit(old_mixed, new_mixed, { ..full, total, })
    assert_eq((r.steps_used, r.gained, r.lost), (total, gain, loss))
    assert_eq(r.unknown == 0, total == 10)
  }
}

///|
test "a step-limited cell need not end the scan" {
  let r = audit(old_mixed, new_mixed, { ..full, steps: 1, })
  assert_eq((r.first_gain, r.same, r.unknown), (Some(22), 0, 65535))
  assert_true(r.segments[0].contains("UNKNOWN(stepLimit)"))
}

///|
test "only one side cuts, or neither" {
  let ip = audit(old_mixed, new_all, full)
  assert_eq(
    (ip.nft_queries, ip.segments.length(), ip.first_gain),
    (1, 3, Some(22)),
  )
  let nft = audit(old_all, new_mixed, full)
  assert_eq(
    (nft.nft_queries, nft.segments.length(), nft.first_loss),
    (3, 3, Some(8001)),
  )
  let eq = audit(old_all, new_all, full)
  assert_eq((eq.segments.length(), eq.same, eq.unknown), (1, 65536, 0))
}

///|
test "both inclusive endpoints have witnesses" {
  let old = b"*filter\n:INPUT ACCEPT [0:0]\n-A INPUT -p tcp --dport 0 -j DROP\nCOMMIT\n"
  let new = b"table ip x {\n chain c {\n type filter hook input priority 0; policy accept;\n tcp dport 65535 drop\n }\n}\n"
  let r = audit(old, new, full)
  assert_eq((r.first_gain, r.first_loss), (Some(0), Some(65535)))
  assert_eq((r.gained, r.lost, r.same, r.unknown), (1, 1, 65534, 0))
}

///|
test "unsupported iptables conditions are not dropped" {
  let old = b"*filter\n:INPUT DROP [0:0]\n-A INPUT -i eth0 -j ACCEPT\nCOMMIT\n"
  let r = audit(old, new_mixed, full)
  assert_eq((r.unknown, r.steps_used), (65536, 0))
  assert_true(r.segments[0].contains("UNKNOWN(unsupported=interface@L3:1)"))
}

///|
test "bad policy, invalid nft or invalid budget is a failure even with no trace" {
  let zero = { ..full, regions: 0, }
  for
    (old, new, b) in [
      (b"bad", new_all, zero),
      (old_all, b"bad", zero),
      (old_all, b"\xff", zero),
      (old_all, new_all, { ..full, regions: 257, }),
      (old_all, new_all, { ..full, total: 50001, }),
      (old_all, new_all, { ..full, steps: 0, }),
    ] {
    let result = Some(audit(old, new, b)) catch { _ => None }
    assert_true(result is None)
  }
}
