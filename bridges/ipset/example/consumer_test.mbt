///|
fn rejection(cidrs : Array[String]) -> @ipset.IpError? {
  try {
    ignore(@example.compact(cidrs))
    None
  } catch {
    err => Some(err)
  }
}

///|
test "strict inputs prevent accidental expansion to a network" {
  assert_eq(@fw.version(), "moon-fwcheck 0.3.0")
  for
    (host, network) in [
      ("192.0.2.10/24", "192.0.2.0/24"),
      ("2001:db8::a/125", "2001:db8::8/125"),
    ] {
    assert_true(rejection([host]) is Some(@ipset.HostBitsSet(_)))
    assert_true(
      try {
        ignore(@ipset.ip_network(host))
        false
      } catch {
        @ipset.HostBitsSet(_) => true
        _ => false
      },
    )
    assert_eq(@ipset.ip_network(host, strict=false).to_string(), network)
    assert_eq(@ipset.IpSet::from_cidrs([host]).cidrs()[0].to_string(), network)
    assert_eq(
      @fw.IpRange::parse_cidr(host).unwrap(),
      @fw.IpRange::parse_cidr(network).unwrap(),
    )
  }
}

///|
test "lists need explicit prefixes and one family" {
  assert_eq(@example.compact([]), [])
  assert_true(rejection(["192.0.2.10"]) is Some(@ipset.InvalidPrefix(_)))
  assert_true(rejection(["2001:db8::/129"]) is Some(@ipset.InvalidPrefix(_)))
  assert_true(
    rejection(["192.0.2.0/24", "2001:db8::/32"]) is Some(@ipset.InvalidRange(_)),
  )
}

///|
test "merge adjacent blocks and duplicates without filling gaps" {
  let cases = [
    (
      ["192.0.2.10/31", "192.0.2.8/31", "192.0.2.10/31", "192.0.2.15/32"],
      ["192.0.2.8/30", "192.0.2.15/32"],
      "192.0.2.14",
    ),
    (
      [
        "2001:db8::a/127", "2001:db8::8/127", "2001:db8::9/128", "2001:db8::f/128",
      ],
      ["2001:db8::8/126", "2001:db8::f/128"],
      "2001:db8::e",
    ),
  ]
  for (inputs, expected, gap) in cases {
    let merged = @example.compact(inputs)
    assert_eq(merged, expected)
    assert_eq(@example.compact(merged), merged)
    let a = @ipset.IpSet::from_cidrs(inputs)
    let b = @ipset.IpSet::from_cidrs(merged)
    assert_true(a.symmetric_difference(b).is_empty())
    assert_false(b.contains(@ipset.Address::parse(gap)))
    let host = @fw.IpRange::parse_cidr(gap).unwrap()
    assert_false(
      merged.any(c => @fw.IpRange::parse_cidr(c).unwrap().contains(host)),
    )
  }
}

///|
test "all sampled verdicts survive but evidence and trace lengths change" {
  guard @example.report() is { "cases": [v4, v6], .. } else {
    fail("expected dual stack")
  }
  assert_true(v4 is { "family": "ipv4", .. })
  assert_true(v6 is { "family": "ipv6", .. })
  let https : Json = [
    "DROP", "ACCEPT", "ACCEPT", "ACCEPT", "ACCEPT", "ACCEPT", "ACCEPT", "DROP", "ACCEPT",
    "DROP",
  ]
  let http : Json = [
    "DROP", "DROP", "DROP", "DROP", "DROP", "DROP", "DROP", "DROP", "DROP", "DROP",
  ]
  for sample in [v4, v6] {
    guard sample
      is {
        "before": { "count": 6, "diagnostics": ["FW002"], .. },
        "after": { "count": 3, "diagnostics": [], .. },
        "checks": {
          "total": 20,
          "known": 20,
          "unknown": 0,
          "different": 0,
          "beforeSteps": 112,
          "afterSteps": 63,
          "stepCountChanged": 18,
          ..
        },
        "byPort": ports,
        ..
      } else {
      fail("unexpected list comparison")
    }
    assert_eq(ports, [
      { "port": 443, "before": https, "after": https },
      { "port": 80, "before": http, "after": http },
    ])
  }
}

///|
test "crossing a DROP changes the first matching rule" {
  assert_true(
    @example.report()
    is {
      "counterexample": {
        "source": "192.0.2.10",
        "port": 443,
        "before": "DROP",
        "beforeLine": 4,
        "after": "ACCEPT",
        "afterLine": 3,
        ..
      },
      ..
    },
  )
}
