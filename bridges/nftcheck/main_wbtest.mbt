///|
test "single-chain and ruleset APIs agree on the rule or default and its coordinates" {
  let single = @nft.parse_nft(single_text).evaluate(
    packets_text,
    iptables_v4=reference_text,
  )
  let multi = @nft.parse_ruleset(single_text).evaluate(
    packets_text,
    iptables_v4=reference_text,
  )
  assert_eq(single.length(), 4)
  assert_eq(multi.length(), 4)
  for i, row in multi {
    guard row.order_known && row.path is [{ priority: 0, hits: [hit], .. }] else {
      fail("expected one known priority and a single hit")
    }
    assert_true(hit.required)
    assert_true(single[i].nft == hit.decision)
    assert_true(single[i].iptables == row.iptables)
    assert_true(single[i].nft.verdict == row.verdict)
  }
}

///|
fn narrowed() -> String {
  single_text.replace_all(old="192.0.2.0/24", new="192.0.2.0/30")
}

///|
test "narrowing SSH changes only the management probe" {
  let original = @nft.parse_nft(single_text).evaluate(packets_text)
  let reduced = @nft.parse_nft(narrowed()).evaluate(packets_text)
  for i in 0..<3 {
    assert_true(original[i] == reduced[i])
  }
  assert_true(original[3].nft is { verdict: Accept, origin: Rule, line: 6, .. })
  let report = @replay.compare(
    narrowed(),
    packets_text,
    iptables_v4=reference_text,
  )
  assert_true(
    report.has_suffix(
      "INPUT ACCEPT rule L8:1 | nft DROP (different)\n  0: inbound.gate DROP policy L3:44",
    ),
  )
}

///|
test "last in range, first outside, and a repeat stay bound to the original tuples" {
  let batch =
    #|[{"src":"192.0.2.4","dst":"198.51.100.21","proto":"tcp","sport":0,"dport":22},
    #| {"src":"192.0.2.3","dst":"198.51.100.20","proto":"tcp","sport":65535,"dport":22},
    #| {"src":"192.0.2.4","dst":"198.51.100.21","proto":"tcp","sport":0,"dport":22}]
  let expected =
    #|#1 tcp 192.0.2.4:0 -> 198.51.100.21:22 | INPUT ACCEPT rule L8:1 | nft DROP (different)
    #|  0: inbound.gate DROP policy L3:44
    #|#2 tcp 192.0.2.3:65535 -> 198.51.100.20:22 | INPUT ACCEPT rule L8:1 | nft ACCEPT (same)
    #|  0: inbound.gate ACCEPT rule L6:9
    #|#3 tcp 192.0.2.4:0 -> 198.51.100.21:22 | INPUT ACCEPT rule L8:1 | nft DROP (different)
    #|  0: inbound.gate DROP policy L3:44
  assert_eq(
    @replay.compare(narrowed(), batch, iptables_v4=reference_text),
    expected,
  )
}

///|
test "an early accept can be overruled and a drop stops later priorities" {
  let rows = @nft.parse_ruleset(multi_text).evaluate(packets_text)
  assert_true(rows[0].path is [{ priority: -10, .. }])
  assert_true(
    rows[1]
    is {
      verdict: Drop,
      order_known: true,
      path: [
        {
          priority: -10,
          hits: [{ decision: { verdict: Accept, line: 11, .. }, .. }],
          ..
        },
        {
          priority: 10,
          hits: [
            { decision: { verdict: Drop, origin: Policy, line: 3, .. }, .. },
          ],
          ..
        },
      ],
      ..
    },
  )
}

///|
test "tied drops do not give a unique stopping chain" {
  let rows = @nft.parse_ruleset(tied_text).evaluate(packets_text)
  for row in rows {
    assert_false(row.order_known)
    assert_false(row.path[0].order_known)
  }
  assert_true(rows[0].verdict is Drop && rows[0].path.length() == 1)
  assert_true(
    rows[0].path[0].hits.all(h => !h.required && h.decision.verdict is Drop),
  )
  assert_true(
    rows[1].path[0].hits.all(h => h.required == (h.decision.verdict is Drop)),
  )
  assert_true(
    rows[3].verdict is Accept && rows[3].path[0].hits.all(h => h.required),
  )
  assert_true(rows[3].path[1].order_known)
}

///|
fn rejected(
  packets : String,
  rules~ : String = reference_text,
) -> @nft.Problem raise {
  @test.expect_error(() => {
    @replay.compare(single_text, packets, iptables_v4=rules)
  })
}

///|
test "no JSON reserialization before checking duplicate fields and exact port tokens" {
  for raw in ["6379.0000000000000001", "6379.0", "6379e0", "-0", "65536"] {
    assert_true(
      rejected(packets_text.replace(old="6379", new=raw))
      is Invalid("packets[0].dport", _),
    )
  }
  let duplicate = packets_text.replace(old="6379", new="6379,\"dport\":6379")
  assert_true(rejected(duplicate) is Invalid(_, _))
}

///|
test "invalid or unsupported tuples reject even a valid prefix" {
  for bad in ["192.0.2.256", "192.0.2.01", "192.0.2.10/32", "192.0.2.10 "] {
    assert_true(
      rejected(packets_text.replace(old="192.0.2.10", new=bad)) is Invalid(_, _),
    )
  }
  assert_true(
    rejected(packets_text.replace(old="198.51.100.20", new="2001:db8::1"))
    is Unsupported("packets[0].dst", _),
  )
  assert_true(
    rejected(packets_text.replace(old="tcp", new="udp"))
    is Unsupported("packets[0].proto", _),
  )
  assert_true(rejected("[]") is Incomplete("packets", _))
}

///|
test "implicit policy, missing COMMIT and missing interface never become a definite comparison" {
  for
    rules in [
      "-A INPUT -p tcp --dport 80 -j DROP\n", "*filter\n:INPUT DROP [0:0]\n",
    ] {
    assert_true(rejected(packets_text, rules~) is Incomplete(_, _))
  }
  let last = packets_text.replace(old="192.0.2.10", new="192.0.2.1")
  assert_true(
    rejected(last, rules=unknown_text) is Incomplete("iptables:3 packets[3]", _),
  )
}

///|
test "REJECT is distinct from DROP" {
  let rules = "*filter\n:INPUT ACCEPT [0:0]\n-A INPUT -p tcp --dport 80 -j REJECT\nCOMMIT\n"
  let batch = packets_text.replace(old="443", new="80")
  assert_true(
    rejected(batch, rules~) is Unsupported("iptables:3 packets[1]", _),
  )
}
