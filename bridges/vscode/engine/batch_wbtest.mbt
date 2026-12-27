///|
let batch_rules =
  #|*filter
  #|:INPUT DROP [0:0]
  #|  -A INPUT -p tcp --dport 443 -j ACCEPT
  #|-A INPUT -p udp --dport 53 -j REJECT
  #|COMMIT

///|
test "batch keeps input order, duplicate queries, packet fields and source ranges" {
  let dns =
    #|{"src":"192.0.2.11","dst":"198.51.100.21","proto":"udp","sport":0,"dport":53}
  let ping =
    #|{"src":"192.0.2.12","dst":"198.51.100.22","proto":"icmp"}
  let rules = "\u{feff}" + batch_rules.replace_all(old="\n", new="\r\n")
  let queries = "\u{feff}[\{https},\{dns},\{https},\{ping}]"
  guard @json.parse(trace_batch(rules, "ipv4", queries))
    is { "traces": [first, second, repeated, last], .. } else {
    fail("missing ordered traces")
  }
  assert_eq(first, repeated)
  assert_true(
    first
    is {
      "packet": {
        "sourceIp": "192.0.2.10",
        "destinationIp": "198.51.100.20",
        "protocol": "tcp",
        "sourcePort": 49152,
        "destinationPort": 443,
        ..
      },
      "outcome": { "verdict": "ACCEPT", .. },
      "steps": [{ "range": { "line": 2, "start": 2, "end": 4, .. }, .. }],
      ..
    },
  )
  assert_true(
    second
    is {
      "packet": { "protocol": "udp", "sourcePort": 0, .. },
      "outcome": { "verdict": "REJECT", .. },
      "stopRange": { "line": 3, "start": 0, "end": 2, .. },
      ..
    },
  )
  assert_true(
    last
    is {
      "outcome": { "kind": "defaultPolicy", "verdict": "DROP", .. },
      "stopRange": { "line": 1, "start": 0, "end": 6, .. },
      ..
    },
  )
}

///|
test "IPv6 interface and chain choices agree with single-query review, including unknowns" {
  let rules = "\u{feff}:FORWARD DROP\n-A FORWARD -i wan0 -o lan0 -p tcp --dport 443 -j ACCEPT"
  let query =
    #|{"src":"2001:db8::a","dst":"2001:db8::b","proto":"6","sport":65535,"dport":443,"chain":"FORWARD","inIface":"wan0","outIface":"lan0"}
  let missing = query.replace_all(old=",\"inIface\":\"wan0\"", new="")
  let no_table = query.replace_all(old="}", new=",\"table\":\"nat\"}")
  for item in [query, missing, no_table] {
    guard @json.parse(review(rules, "ipv6", item)) is { "traces": expected, .. } else {
      fail("missing single trace")
    }
    assert_eq(
      @json.parse(trace_batch(rules, "ipv6", item)),
      ({ "traces": expected } : Json),
    )
  }
  assert_true(
    @json.parse(trace_batch(rules, "ipv6", "[\{query},\{missing},\{no_table}]"))
    is {
      "traces": [
        { "outcome": { "verdict": "ACCEPT", .. }, .. },
        {
          "outcome": { "kind": "uncertainMatch", "verdict"? : None, .. },
          "steps": [
            {
              "event": {
                "reasons": [{ "kind": "missingInputInterface", .. }],
                ..
              },
              ..
            },
          ],
          ..
        },
        { "outcome": { "kind": "missingTable", .. }, "stopRange"? : None, .. },
      ],
      ..
    },
  )
}

///|
test "batch annotates the selected chain's implicit default only on fallthrough" {
  let fragment = "\u{feff}-A FORWARD -p udp --dport 80 -j ACCEPT\r\n:INPUT ACCEPT\r\n-I FORWARD 1 -p tcp -j DROP"
  let forward = dns6.replace_all(
    old="}",
    new=",\"chain\":\"FORWARD\",\"tableIndex\":0}",
  )
  let matched = forward.replace_all(old="53", new="80")
  let batch = "[\{forward},\{dns6},\{matched}]"
  assert_true(
    @json.parse(trace_batch(fragment, "ipv6", batch))
    is {
      "traces": [
        {
          "implicitDefaultAccept": True,
          "tableIndex": 0,
          "outcome": { "kind": "defaultPolicy", "verdict": "ACCEPT", .. },
          "stopRange": { "line": 0, "start": 1, .. },
          ..
        },
        {
          "implicitDefaultAccept"? : None,
          "outcome": { "kind": "defaultPolicy", "verdict": "ACCEPT", .. },
          ..
        },
        {
          "implicitDefaultAccept"? : None,
          "outcome": { "kind": "ruleVerdict", "verdict": "ACCEPT", .. },
          ..
        },
      ],
      ..
    },
  )
}

///|
test "selecting a duplicate table preserves parse flags and restores source order" {
  let rules = "*filter\n:INPUT DROP\nCOMMIT\n*filter\n:INPUT ACCEPT\nCOMMIT"
  let second = https.replace_all(old="}", new=",\"tableIndex\":1}")
  assert_true(
    @json.parse(trace_batch(rules, "ipv4", "[\{second},\{https}]"))
    is {
      "traces": [
        {
          "tableIndex": 1,
          "outcome": { "kind": "incompletePolicy", "reason": "parseErrors", .. },
          "stopRange": { "line": 3, .. },
          ..
        },
        {
          "outcome": { "kind": "incompletePolicy", "reason": "parseErrors", .. },
          "stopRange": { "line": 0, .. },
          ..
        },
      ],
      ..
    },
  )
}

///|
test "reject a bad item by original number without returning any partial traces" {
  let first = https.replace_all(old="}", new=",\"chain\":\"🌙,\\\"\"}")
  for
    bad in [
      "null",
      "[]",
      "{}",
      "{",
      "{\"src\":1,\"src\":2}",
      https.replace_all(old="443", new="443.00000000000000001"),
      https.replace_all(old="443", new="443e0"),
      https.replace_all(old="443", new="65536"),
      https.replace_all(old="443", new="-1"),
      https.replace_all(old="443", new="null"),
      https.replace_all(old=",\"dport\":443", new=""),
      https.replace_all(old="tcp", new="icmp"),
      https.replace_all(old="tcp", new="any"),
      https.replace_all(old="192.0.2.10", new="2001:db8::1"),
      https.replace_all(old="}", new=",\"dport\":22}"),
      https.replace_all(old="}", new=",\"outIfce\":\"wan0\"}"),
      https.replace_all(old="}", new=",\"chain\":\"a\\nb\"}"),
      https.replace_all(old="}", new=",\"inIface\":\"wan\u{3164}\"}"),
      https.replace_all(old="}", new=",\"tableIndex\":0.0}"),
      https.replace_all(old="}", new=",\"tableIndex\":1}"),
      https.replace_all(old="}", new=",\"table\":\"nat\",\"tableIndex\":0}"),
    ] {
    guard @json.parse(
        trace_batch(batch_rules, "ipv4", "[\{first},\n\{bad},\{https}]"),
      )
      is { "error": String(message), "traces"? : None, .. } else {
      fail("invalid batch returned traces")
    }
    assert_true(message.contains("第 2 项"))
  }
}

///|
test "accept 64 queries and reject empty, oversized and malformed inputs" {
  let full = "[" + Array::make(64, https).join(",") + "]"
  guard @json.parse(trace_batch(batch_rules, "ipv4", full))
    is { "traces": Array(traces), .. } else {
    fail("64 queries should fit")
  }
  assert_eq(traces.length(), 64)
  let wide = https.replace_all(old="}", new=",\"chain\":\"🌙\"}")
  let exact = wide + " ".repeat(256 * 1024 - @utf8.encode(wide).length())
  assert_true(
    @json.parse(trace_batch(batch_rules, "ipv4", exact))
    is { "traces": [_], .. },
  )
  for
    bad in [
      "",
      "[]",
      "false",
      "[" + Array::make(65, https).join(",") + "]",
      exact + " ",
    ] {
    assert_true(
      @json.parse(trace_batch(batch_rules, "ipv4", bad))
      is { "error": String(_), .. },
    )
  }
  for
    bad in [
      "",
      "\u{0}" + batch_rules,
      "\r" + batch_rules,
      "#".repeat(256 * 1024 + 1),
    ] {
    assert_true(
      @json.parse(trace_batch(bad, "ipv4", https)) is { "error": String(_), .. },
    )
  }
}

///|
test "keep an individual step-limit result but reject an oversized combined path" {
  let rules = "*filter\n:INPUT DROP\n:X -\n" +
    "-A INPUT -j X\n".repeat(105) +
    "-A X -p udp -j DROP\n".repeat(100) +
    "COMMIT"
  guard @json.parse(https, preserve_number_repr=true) is Object(packet) else {
    fail("invalid test query")
  }
  let trace = batch_trace(
    @fw.parse_iptables_v4(rules).policy,
    Json::object(packet),
  )
  assert_true(trace.outcome is StepLimit)
  assert_eq(trace.steps.length(), 10000)
  let queries = "[" + Array::make(4, https).join(",") + "]"
  guard @json.parse(trace_batch(rules, "ipv4", queries))
    is { "error": String(message), .. } else {
    fail("truncated a batch at the step budget")
  }
  assert_true(message.contains("第 4 项") && message.contains("分批"))
}
