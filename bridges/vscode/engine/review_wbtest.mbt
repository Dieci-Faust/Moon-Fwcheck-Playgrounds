///|
let https =
  #|{"src":"192.0.2.10","dst":"198.51.100.20","proto":"tcp","sport":49152,"dport":443}

///|
test "the original span and both UTF-16 endpoints survive a CRLF document" {
  let input = "*filter\r\n:INPUT DROP [0:0]\r\n-A INPUT -m comment --comment \"🌙\" -p tcp --dport BAD🌙 -j DROP\r\nCOMMIT\r\n"
  assert_true(
    @json.parse(review(input, "ipv4", ""))
    is {
      "parseDiagnostics": [
        {
          "code": "PARSE006",
          "span": { "line": 3, "column": 50, "length": 4, .. },
          "range": { "line": 2, "start": 50, "end": 55, .. },
          ..
        },
      ],
      "diagnostics": [{ "code": "FW008", "severity": "info", .. }],
      ..
    },
  )
}

///|
test "map only the one BOM removed by the upstream bridge, only on line one" {
  for
    (doc, from, to) in [
      ("BAD🌙", 0, 5),
      ("\u{feff}BAD🌙", 1, 6),
      ("\u{feff}\u{feff}BAD🌙", 1, 7),
    ] {
    guard @json.parse(review(doc + "\nBAD🌙", "ipv6", ""))
      is {
        "parseDiagnostics": [
          { "range": first, .. },
          { "range": { "line": 1, "start": 0, "end": 5, .. }, .. },
        ],
        ..
      } else {
      fail("unexpected BOM mapping")
    }
    assert_eq(
      first,
      (
        {
          "line": 0,
          "start": ToJson::to_json(from),
          "end": ToJson::to_json(to),
        } : Json),
    )
  }
}

///|
test "a tab is one unit and an IPv6 finding links to its own earlier range" {
  let input = "*filter\n:INPUT DROP [0:0]\n  -A INPUT -s 2001:db8::/32 -j ACCEPT\n\t-A INPUT -s 2001:db8::10 -j DROP\nCOMMIT"
  assert_true(
    @json.parse(review(input, "ipv6", ""))
    is {
      "parseDiagnostics": [],
      "diagnostics": [
        {
          "code": "FW001",
          "severity": "error",
          "range": { "line": 3, "start": 1, "end": 3, .. },
          "relatedRange": { "line": 2, "start": 2, "end": 4, .. },
          ..
        },
        ..,
      ],
      ..
    },
  )
}

///|
test "default policy selects the declaration, uncertainty stays undecided" {
  let header = "*filter\n  :INPUT DROP [0:0]\n"
  let committed = header + "COMMIT"
  assert_true(
    @json.parse(review(committed, "ipv4", https))
    is {
      "traces": [
        {
          "outcome": { "kind": "defaultPolicy", "verdict": "DROP", .. },
          "stopRange": { "line": 1, "start": 2, "end": 8, .. },
          ..
        },
      ],
      ..
    },
  )
  let unknown = header + "-A INPUT -i lan0 -j ACCEPT\nCOMMIT"
  assert_true(
    @json.parse(review(unknown, "ipv4", https))
    is {
      "traces": [
        {
          "outcome": { "kind": "uncertainMatch", .. },
          "steps": [
            {
              "range": { "line": 2, "start": 0, "end": 2, .. },
              "event": { "kind": "uncertain", .. },
              ..
            },
          ],
          ..
        },
      ],
      ..
    },
  )
}

///|
test "missing chains point to the table, missing tables have no location" {
  let text = "*filter\n:INPUT DROP [0:0]\nCOMMIT"
  let chain = https.replace_all(old="}", new=",\"chain\":\"ABSENT\"}")
  assert_true(
    @json.parse(review(text, "ipv4", chain))
    is {
      "traces": [
        {
          "outcome": { "kind": "missingEntryChain", .. },
          "stopRange": { "line": 0, "start": 0, "end": 7, .. },
          ..
        },
      ],
      ..
    },
  )
  let packet = https.replace_all(old="}", new=",\"table\":\"ABSENT\"}")
  guard @json.parse(review(text, "ipv4", packet))
    is { "traces": [Object(trace)], .. } else {
    fail("expected a trace")
  }
  assert_true(trace["outcome"] is { "kind": "missingTable", .. })
  assert_eq(trace.get("stopRange"), None)
}

///|
test "single review distinguishes assumed and declared defaults like batch import" {
  let rules = "-A FORWARD -p tcp --dport 80 -j DROP\n-I FORWARD 1 -p udp -j REJECT"
  let probe = https.replace_all(
    old="}",
    new=",\"chain\":\"FORWARD\",\"tableIndex\":0}",
  )
  let explicit = ":FORWARD ACCEPT\n" + rules
  let matched = probe.replace_all(old="443", new="80")
  for
    (text, item, assumed) in [
      (rules, probe, true),
      (rules, matched, false),
      (explicit, probe, false),
    ] {
    guard @json.parse(review(text, "ipv4", item))
      is { "traces": [Object(trace)] as traces, .. } else {
      fail("expected a single trace")
    }
    assert_eq(
      trace.get("implicitDefaultAccept"),
      if assumed {
        Some(Json::boolean(true))
      } else {
        None
      },
    )
    assert_eq(
      @json.parse(trace_batch(text, "ipv4", item)),
      ({ "traces": traces } : Json),
    )
  }
}

///|
test "reject broken input without synthesizing any editor position" {
  let rules = "*filter\n:INPUT DROP [0:0]\nCOMMIT"
  for
    packet in [
      "{}",
      "[]",
      "false",
      "{\"src\":\"a\",\"src\":\"b\"}",
      https.replace_all(old="}", new=",\"outIfce\":\"lan0\"}"),
      https.replace_all(old="}", new=",\"tableIndex\":1e-1000}"),
      https.replace_all(old="443", new="443.000000000000000001"),
      https.replace_all(old="443", new="443e0"),
      https.replace_all(old="443", new="65536"),
      https.replace_all(old="443", new="[]"),
      " ".repeat(4097),
    ] {
    assert_true(
      @json.parse(review(rules, "ipv4", packet)) is { "error": String(_), .. },
    )
  }
  for bad in ["", "\r" + rules, "\u{0}" + rules, "#".repeat(262145)] {
    assert_true(
      @json.parse(review(bad, "ipv4", "")) is { "error": String(_), .. },
    )
  }
  assert_true(
    @json.parse(review(rules, "ipv6", https)) is { "error": String(_), .. },
  )
}

///|
test "an invalid associated location invalidates the report instead of clamping" {
  let bad : Json = {
    "span": { "line": 1, "column": 1, "length": 1 },
    "relatedSpan": { "line": 1, "column": 1, "length": 2 },
  }
  let partial : Json = {
    "report": { "parseDiagnostics": [], "diagnostics": [bad], "traces": [] },
  }
  try annotate("🌙", partial) catch {
    InvalidLocation => ()
    Rejected(_) => fail("expected a coordinate error")
  } noraise {
    _ => fail("out-of-bounds related location was accepted")
  }
}
