///|
/// Build the interval envelope independently of project(), with actual
/// single-packet traces from the registry dependency.
fn part(
  lo : String,
  hi : String,
  action : String,
  status : String,
  rules? : String,
) -> Json raise {
  let rule = match action {
    "unknown" => "-A INPUT -i lan0 -j ACCEPT\n"
    "output" => "-A INPUT -o lan1 -j ACCEPT\n"
    "state" => "-A INPUT -m conntrack --ctstate NEW -j ACCEPT\n"
    "target" => "-A INPUT -j ABSENT\n"
    "default" => ""
    _ => "-A INPUT -j \{action}\n"
  }
  let policy = if rules is Some(text) {
    @fw.parse_iptables_v4(text)
  } else if action == "implicit" {
    @fw.parse_iptables_v4("-A INPUT -p tcp --dport 80 -j DROP")
  } else if action == "declared" {
    @fw.parse_iptables_v4("*filter\n:INPUT ACCEPT [0:0]\nCOMMIT")
  } else {
    @fw.parse_iptables_v4("*filter\n:INPUT DROP [0:0]\n" + rule + "COMMIT")
  }
  let packet = @fw.Packet::new(
    @fw.IpAddr::parse(lo).unwrap(),
    @fw.IpAddr::parse("198.51.100.20").unwrap(),
    Tcp,
    42000,
    22,
  ).unwrap()
  let path = @fw.trace_packet(policy.policy, packet, "filter", "INPUT")
  let json = @fw.render_report(Json, source_uri="test", traces=[path])
  guard @json.parse(json) is { "traces": [trace], .. } else {
    fail("missing trace")
  }
  let actual : Json = match action {
    "unknown" | "output" | "state" | "target" => Json::null()
    "implicit" | "declared" => "ACCEPT"
    "default" => "DROP"
    _ => Json::string(action)
  }
  {
    "src": [lo, hi],
    "dst": ["198.51.100.20", "198.51.100.20"],
    "sport": [42000, 42000],
    "dport": [22, 22],
    "status": status,
    "actual": actual,
    "trace": trace,
  }
}

///|
fn fixture(
  status : String,
  regions : Array[Json],
  counterexample~ : Json = Json::null(),
  expect~ : String = "DROP",
  count~ : Int32 = 1,
) -> String {
  let counts : Map[String, Int32] = { "proven": 0, "unknown": 0, "violated": 0 }
  counts[status.to_lower()] = count
  let checks : Array[Json] = []
  for i in 0..<count {
    checks.push({
      "index": i,
      "expect": expect,
      "maxSteps": 10000,
      "context": {
        "chain": "INPUT",
        "proto": "tcp",
        "inIface": Json::null(),
        "outIface": Json::null(),
      },
      "status": status,
      "counterexample": counterexample,
      "regions": Json::array(regions),
    })
  }
  let report : Json = {
    "sourceUri": "after.v4",
    "family": "ipv4",
    "tableIndex": 0,
    "parseDiagnostics": [],
    "diagnostics": [],
    "summary": @json.to_json(counts),
    "checks": Json::array(checks),
  }
  report.stringify()
}

///|
let one =
  #|{"src":"192.0.2.0/29","dst":"198.51.100.20","proto":"tcp","sport":42000,"dport":22,"expect":"DROP"}

///|
fn result(req : String, a : String, b : String) -> Json raise {
  let before = a.replace_all(old="after.v4", new="before.v4")
  @json.parse(project("[" + req + "]", before, b))
}

///|
fn selection(req : String, a : String, b : String) -> Json raise {
  let before = a.replace_all(old="after.v4", new="before.v4")
  @json.parse(select_regressions("[" + req + "]", before, b))
}

///|
test "first counterexample and first regression can share one new region" {
  let req = one
    .replace_all(old="/29", new="/30")
    .replace_all(old="DROP", new="ACCEPT")
  let old = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.1", "default", "violated"),
      part("192.0.2.2", "192.0.2.3", "ACCEPT", "satisfied"),
    ],
    counterexample=0,
    expect="ACCEPT",
  )
  let current = fixture(
    "VIOLATED",
    [part("192.0.2.0", "192.0.2.3", "default", "violated")],
    counterexample=0,
    expect="ACCEPT",
  )
  assert_true(
    result(req, old, current)
    is {
      "packets": [{ "src": "192.0.2.0", .. }],
      "checks": [
        {
          "beforeRegionIndex": 0,
          "regionIndex": 0,
          "regressed": ["192.0.2.2/31"],
          ..
        },
      ],
      ..
    },
  )
  assert_true(
    selection(req, old, current)
    is {
      "packets": [
        {
          "src": "192.0.2.2",
          "dst": "198.51.100.20",
          "proto": "tcp",
          "sport": 42000,
          "dport": 22,
          ..
        },
      ],
      "selections": [
        { "index": 0, "beforeRegionIndex": 1, "regionIndex": 0, .. },
      ],
      ..
    },
  )
}

///|
test "numeric minimum .2 precedes .10 and repeated requirements keep both indices" {
  let req = one.replace_all(old="/29", new="/28")
  let old = fixture(
    "PROVEN",
    [part("192.0.2.0", "192.0.2.15", "default", "satisfied")],
    count=2,
  )
  let current = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.1", "unknown", "undecided"),
      part("192.0.2.2", "192.0.2.2", "REJECT", "violated"),
      part("192.0.2.3", "192.0.2.9", "DROP", "satisfied"),
      part("192.0.2.10", "192.0.2.15", "ACCEPT", "violated"),
    ],
    counterexample=1,
    count=2,
  )
  assert_true(
    selection(req + "," + req, old, current)
    is {
      "packets": [{ "src": "192.0.2.2", .. }, { "src": "192.0.2.2", .. }],
      "selections": [
        { "index": 0, "beforeRegionIndex": 0, "regionIndex": 1, .. },
        { "index": 1, "beforeRegionIndex": 0, "regionIndex": 1, .. },
      ],
      ..
    },
  )
}

///|
test "old violations and uncertain addresses cannot become confirmed regressions" {
  assert_eq(@fw.version(), "moon-fwcheck 0.3.0")
  assert_true(example() is { "regressed": ["192.0.2.2/31"], .. })
  let a = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.0", "ACCEPT", "violated"),
      part("192.0.2.1", "192.0.2.1", "unknown", "undecided"),
      part("192.0.2.2", "192.0.2.7", "default", "satisfied"),
    ],
    counterexample=0,
  )
  let b = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.3", "ACCEPT", "violated"),
      part("192.0.2.4", "192.0.2.7", "default", "satisfied"),
    ],
    counterexample=0,
  )
  assert_true(
    selection(one, a, b)
    is {
      "packets": [{ "src": "192.0.2.2", .. }],
      "selections": [
        { "index": 0, "beforeRegionIndex": 2, "regionIndex": 0, .. },
      ],
      ..
    },
  )
  assert_true(selection(one, b, a) is { "packets": [], "selections": [], .. })
  assert_true(
    result(one, a, b)
    is {
      "summary": { "violated": 1, "proven": 0, "unknown": 0, .. },
      "checks": [
        {
          "before": {
            "violated": ["192.0.2.0/32"],
            "undecided": ["192.0.2.1/32"],
            ..
          },
          "after": { "violated": ["192.0.2.0/30"], "undecided": [], .. },
          "regressed": ["192.0.2.2/31"],
          ..
        },
      ],
      ..
    },
  )
}

///|
test "counterexample takes precedence and maps into the old containing interval" {
  let a = fixture("PROVEN", [
    part("192.0.2.0", "192.0.2.3", "DROP", "satisfied"),
    part("192.0.2.4", "192.0.2.7", "default", "satisfied"),
  ])
  let b = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.3", "unknown", "undecided"),
      part("192.0.2.4", "192.0.2.4", "default", "satisfied"),
      part("192.0.2.5", "192.0.2.5", "REJECT", "violated"),
      part("192.0.2.6", "192.0.2.7", "ACCEPT", "violated"),
    ],
    counterexample=2,
  )
  assert_true(
    result(one, a, b)
    is {
      "packets": [{ "src": "192.0.2.5", "sport": 42000, "dport": 22, .. }],
      "checks": [
        {
          "regionIndex": 2,
          "beforeRegionIndex": 1,
          "regressed": ["192.0.2.5/32", "192.0.2.6/31"],
          "after": { "status": "VIOLATED", "undecided": ["192.0.2.0/30"], .. },
          ..
        },
      ],
      ..
    },
  )
  let other = b.replace_all(
    old="\"counterexample\":2",
    new="\"counterexample\":3",
  )
  assert_true(result(one, a, other) is { "error": String(_), .. })
}

///|
test "unknown precedes satisfied and NO_ACCEPT allows either rejection verdict" {
  let req = one.replace_all(old="DROP", new="NO_ACCEPT")
  let a = fixture(
    "PROVEN",
    [
      part("192.0.2.0", "192.0.2.3", "REJECT", "satisfied"),
      part("192.0.2.4", "192.0.2.7", "DROP", "satisfied"),
    ],
    expect="NO_ACCEPT",
  )
  let b = fixture(
    "UNKNOWN",
    [
      part("192.0.2.0", "192.0.2.5", "DROP", "satisfied"),
      part("192.0.2.6", "192.0.2.7", "unknown", "undecided"),
    ],
    expect="NO_ACCEPT",
  )
  assert_true(
    result(req, a, b)
    is {
      "packets": [{ "src": "192.0.2.6", .. }],
      "summary": { "unknown": 1, .. },
      "checks": [{ "regionIndex": 1, "regressed": [], .. }],
      ..
    },
  )
  assert_true(
    result(req, b, a)
    is {
      "packets": [{ "src": "192.0.2.0", .. }],
      "summary": { "proven": 1, .. },
      ..
    },
  )
}

///|
test "single addresses, IPv4 endpoints, duplicate requirements and the 16-item limit" {
  for
    (src, lo, hi) in [
      ("255.255.255.255", "255.255.255.255", "255.255.255.255"),
      ("0.0.0.0/0", "0.0.0.0", "255.255.255.255"),
    ] {
    let req = one.replace_all(old="192.0.2.0/29", new=src)
    for n in [1, 16, 17] {
      let a = fixture("PROVEN", [part(lo, hi, "default", "satisfied")], count=n)
      let output = result(Array::make(n, req).join(","), a, a)
      if n > 16 {
        assert_true(output is { "error": String(_), .. })
      } else {
        guard output
          is { "packets": Array(packets), "checks": Array(checks), .. } else {
          fail("missing repeated queries")
        }
        assert_eq(packets.length(), n)
        assert_eq(checks.length(), n)
      }
    }
  }
}

///|
test "gaps, overlaps, reordered partitions and extra addresses invalidate coverage" {
  let first = part("192.0.2.0", "192.0.2.3", "DROP", "satisfied")
  let last = part("192.0.2.4", "192.0.2.7", "DROP", "satisfied")
  let valid = fixture("PROVEN", [first, last])
  for
    bad in [
      [first],
      [last, first],
      [first, first, last],
      [first, part("192.0.2.5", "192.0.2.7", "DROP", "satisfied")],
      [first, part("192.0.2.3", "192.0.2.7", "DROP", "satisfied")],
      [first, part("192.0.2.4", "192.0.2.8", "DROP", "satisfied")],
    ] {
    assert_true(
      result(one, fixture("PROVEN", bad), valid) is { "error": String(_), .. },
    )
  }
}

///|
test "strict query profile rejects hidden host bits, non-integers and extra fields" {
  let a = fixture("PROVEN", [
    part("192.0.2.0", "192.0.2.7", "DROP", "satisfied"),
  ])
  for
    (old, new) in [
      (".0/29", ".1/29"),
      ("tcp", "udp"),
      ("42000", "42000.00000000000001"),
      ("42000", "42000e0"),
      ("42000", "65536"),
      ("42000", "[42000,42000]"),
      ("}", ",\"chain\":\"INPUT\"}"),
      ("}", ",\"proto\":\"tcp\"}"),
    ] {
    assert_true(
      result(one.replace_all(old~, new~), a, a) is { "error": String(_), .. },
    )
  }
}

///|
test "reject inconsistent report metadata, packet bounds, verdicts and proof status" {
  let a = fixture("PROVEN", [
    part("192.0.2.0", "192.0.2.7", "DROP", "satisfied"),
  ])
  for
    (old, new) in [
      ("after.v4", "before.v4"),
      ("ipv4", "ipv6"),
      ("\"proven\":1", "\"proven\":0"),
      ("\"proven\":1", "\"proven\":1.0000000000000001"),
      ("\"index\":0", "\"index\":1"),
      ("\"expect\":\"DROP\"", "\"expect\":\"REJECT\""),
      ("\"chain\":\"INPUT\"", "\"chain\":\"OUTPUT\""),
      ("[22,22]", "[22,23]"),
      ("\"sourcePort\":42000", "\"sourcePort\":20"),
      ("\"destinationPort\":22", "\"destinationPort\":80"),
      ("\"sourceIp\":\"192.0.2.0\"", "\"sourceIp\":\"192.0.2.1\""),
      ("\"actual\":\"DROP\"", "\"actual\":\"ACCEPT\""),
      ("\"verdict\":\"DROP\"", "\"verdict\":\"REJECT\""),
      ("\"kind\":\"drop\"", "\"kind\":\"accept\""),
      ("\"counterexample\":null", "\"counterexample\":0"),
      ("satisfied", "undecided"),
      ("PROVEN", "UNKNOWN"),
    ] {
    let bad = a.replace_all(old~, new~)
    assert_true(bad != a)
    assert_true(result(one, a, bad) is { "error": String(_), .. })
  }
}

///|
test "trace steps and stops require exact integer coordinates before JS decoding" {
  let a = fixture("PROVEN", [
    part("192.0.2.0", "192.0.2.7", "default", "satisfied"),
  ])
  for field in ["span", "stopSpan"] {
    let prefix = "\"\{field}\":{"
    let old = prefix + "\"line\":2,\"column\":1,\"length\":6"
    for
      coords in [
        "\"line\":2.0000000000000001,\"column\":1,\"length\":6", "\"line\":2,\"column\":1.0000000000000001,\"length\":6",
        "\"line\":2,\"column\":1,\"length\":6e0", "\"line\":0,\"column\":1,\"length\":6",
        "\"line\":2,\"column\":0,\"length\":6", "\"line\":2,\"column\":1,\"length\":-1",
      ] {
      let bad = a.replace_all(old~, new=prefix + coords)
      assert_true(bad != a)
      assert_true(result(one, a, bad) is { "error": String(_), .. })
      assert_true(selection(one, bad, a) is { "error": String(_), .. })
    }
  }
  let empty = a.replace_all(old="\"length\":6", new="\"length\":0")
  assert_true(result(one, empty, empty) is { "checks": [_], .. })
}

///|
test "a budget gap must not produce a made-up representative packet" {
  let item = part("192.0.2.0", "192.0.2.7", "unknown", "undecided")
  let a = fixture("UNKNOWN", [item])
  guard item is Object(fields) else { fail("expected a region") }
  fields["trace"] = Json::null()
  fields["reason"] = "regionLimit"
  assert_true(
    selection(one, a, fixture("UNKNOWN", [item])) is { "error": String(_), .. },
  )
  guard result(one, a, fixture("UNKNOWN", [item]))
    is { "error": String(message), .. } else {
    fail("an untraced budget region was accepted")
  }
  assert_true(message.contains("拆分要求"))
}

///|
test "a violation retains distinct undecided reasons in first occurrence order" {
  let a = fixture("UNKNOWN", [
    part("192.0.2.0", "192.0.2.7", "output", "undecided"),
  ])
  let b = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.0", "state", "undecided"),
      part("192.0.2.1", "192.0.2.1", "unknown", "undecided"),
      part("192.0.2.2", "192.0.2.2", "state", "undecided"),
      part("192.0.2.3", "192.0.2.3", "target", "undecided"),
      part("192.0.2.4", "192.0.2.7", "ACCEPT", "violated"),
    ],
    counterexample=4,
  )
  assert_true(
    result(one, a, b)
    is {
      "checks": [
        {
          "before": { "reasons": ["missingOutputInterface"], .. },
          "after": {
            "status": "VIOLATED",
            "undecided": ["192.0.2.0/30"],
            "reasons": [
              "unmodeledMatch",
              "missingInputInterface",
              "missingTarget",
            ],
            ..
          },
          ..
        },
      ],
      ..
    },
  )
  for code in ["missingInputInterface", "missingTarget"] {
    let tampered = b.replace_all(old=code, new="unrecognized")
    assert_true(result(one, a, tampered) is { "error": String(_), .. })
  }
}

///|
test "only a default acceptance can carry the supported implicit policy assumption" {
  let a = fixture("PROVEN", [
    part("192.0.2.0", "192.0.2.7", "default", "satisfied"),
  ])
  let b = fixture(
    "VIOLATED",
    [part("192.0.2.0", "192.0.2.7", "implicit", "violated")],
    counterexample=0,
  )
  fn add_note(text : String, notes : String) -> String {
    text.replace_all(
      old="\"index\":0",
      new="\"index\":0,\"assumptions\":" + notes,
    )
  }
  let valid = "[\"implicitDefaultAccept\"]"
  let declared = add_note(b, valid)
  guard result(one, a, declared)
    is {
      "checks": [
        {
          "before": Object(before),
          "after": { "assumptions": ["implicitDefaultAccept"], .. },
          ..
        },
      ],
      ..
    } else {
    fail("missing implicit default policy assumption")
  }
  assert_eq(before.get("assumptions"), None)
  assert_eq(before.get("reasons"), None)
  assert_true(
    result(one, add_note(a, valid), declared) is { "error": String(_), .. },
  )
  for
    invalid in [
      "null", "[]", "[\"literalInterfacePlus\"]", "[\"implicitDefaultAccept\",\"other\"]",
    ] {
    assert_true(
      result(one, a, add_note(b, invalid)) is { "error": String(_), .. },
    )
  }
}

///|
test "requirements fit within 256 KiB including the three UTF-8 BOM bytes" {
  let after = fixture("PROVEN", [
    part("192.0.2.0", "192.0.2.7", "default", "satisfied"),
  ])
  let before = after.replace_all(old="after.v4", new="before.v4")
  let json = "[" + one + "]"
  let exact = "\u{feff}" + json + " ".repeat(256 * 1024 - 3 - json.length())
  assert_true(
    @json.parse(project(exact, before, after)) is { "checks": [_], .. },
  )
  assert_true(
    @json.parse(project(exact + " ", before, after))
    is { "error": String(_), .. },
  )
}
