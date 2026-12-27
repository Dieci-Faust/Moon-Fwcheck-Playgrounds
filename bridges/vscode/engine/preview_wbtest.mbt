///|
test "four unchanged samples miss the SSH loss until the fifth source is queried" {
  let before =
    #|# SSH source narrowed in the next revision
    #|*filter
    #|:INPUT DROP [0:0]
    #|:FORWARD DROP [0:0]
    #|:OUTPUT ACCEPT [0:0]
    #|-A INPUT -p tcp --dport 443 -j ACCEPT
    #|-A INPUT -p tcp -m tcp --dport 6379 -j DROP
    #|-A INPUT -s 192.0.2.0/24 -p tcp -m tcp --dport 22 -j ACCEPT
    #|COMMIT
  let after = before.replace_all(old="/24", new="/25")
  let ssh = https.replace_all(old="443", new="22")
  let witness = ssh.replace_all(old="192.0.2.10", new="192.0.2.128")
  let external = https.replace_all(old="192.0.2.10", new="203.0.113.9")
  let queries = [
    external.replace_all(old="443", new="6379"),
    external,
    external.replace_all(old="443", new="22"),
    ssh,
  ].join(",")
  guard @json.parse(preview(before, after, "[\{queries}]", "ipv4"))
    is { "summary": { "same": 4, .. }, "packets": [a, b, c, d], .. } else {
    fail("unchanged samples should be counted as four queries")
  }
  let five = "[\{queries},\{witness}]"
  guard @json.parse(preview(before, after, five, "ipv4"))
    is {
      "summary": { "same": 4, "verdictChanged": 1, .. },
      "packets": [p, q, r, s, last],
      ..
    } else {
    fail("missing fifth query")
  }
  assert_eq([a, b, c, d], [p, q, r, s])
  assert_true(
    last
    is {
      "index": 4,
      "classification": "verdictChanged",
      "access": "lost",
      "firstDifference": {
        "left": { "range": { "line": 7, .. }, .. },
        "right": { "range": { "line": 7, .. }, .. },
        ..
      },
      "left": {
        "outcome": { "verdict": "ACCEPT", .. },
        "stopRange": { "line": 7, .. },
        ..
      },
      "right": {
        "outcome": { "kind": "defaultPolicy", "verdict": "DROP", .. },
        "stopRange": { "line": 2, .. },
        ..
      },
      ..
    },
  )
  assert_true(
    @json.parse(preview(after, before, five, "ipv4"))
    is {
      "packets": [
        _,
        _,
        _,
        _,
        {
          "access": "gained",
          "left": { "stopRange": { "line": 2, .. }, .. },
          "right": { "stopRange": { "line": 7, .. }, .. },
          ..
        },
      ],
      ..
    },
  )
}

///|
test "preview labels only explicit access changes and never weakens replay checks" {
  let drop = "-A INPUT -j DROP"
  let reject = "-A INPUT -j REJECT"
  let accept = "-A INPUT -j ACCEPT"
  let single = "\u{feff}" + https
  let packets = "[\{https}]"
  let report = expected_sarif(drop, reject, packets)
  let saved = replay(drop, reject, packets, report)
  assert_eq(preview(drop, reject, single, "ipv4"), saved)
  assert_true(
    @json.parse(saved)
    is {
      "packets": [{ "classification": "verdictChanged", "access"? : None, .. }],
      ..
    },
  )
  for
    (a, b, direction) in [(reject, accept, "gained"), (accept, reject, "lost")] {
    assert_true(
      @json.parse(preview(a, b, single, "ipv4"))
      is { "packets": [{ "access": String(change), .. }], .. } &&
      change == direction,
    )
    assert_true(
      @json.parse(
        replay_batch(a, b, packets, expected_sarif(a, b, packets), "ipv4"),
      )
      is { "packets": [{ "access"? : None, .. }], .. },
    )
    for invalid in ["", report] {
      assert_true(
        @json.parse(replay_batch(a, b, packets, invalid, "ipv4"))
        is { "error": String(_), "packets"? : None, .. },
      )
    }
  }
  assert_true(
    @json.parse(replay(drop, reject, single, report))
    is { "error": String(_), .. },
  )
}

///|
test "unknowns keep their reasons without inferred changes or invented locations" {
  let unknown = "\u{feff}-A INPUT -i lan0 -j DROP\r\n"
  let accept = "  -A INPUT -j ACCEPT"
  assert_true(
    @json.parse(preview(unknown, accept, dns6, "ipv6"))
    is {
      "summary": { "undecided": 1, "verdictChanged": 0, .. },
      "packets": [
        {
          "classification": "undecided",
          "access"? : None,
          "left": {
            "steps": [
              {
                "event": {
                  "reasons": [{ "kind": "missingInputInterface", .. }],
                  ..
                },
                "range": { "line": 0, "start": 1, "end": 3, .. },
                ..
              },
            ],
            ..
          },
          "right": { "stopRange": { "line": 0, "start": 2, "end": 4, .. }, .. },
          ..
        },
      ],
      ..
    },
  )
  let missing = "*nat\n:PREROUTING ACCEPT [0:0]\nCOMMIT"
  assert_true(
    @json.parse(preview(accept, missing, https, "ipv4"))
    is {
      "packets": [
        {
          "classification": "undecided",
          "access"? : None,
          "right": {
            "outcome": { "kind": "missingTable", .. },
            "stopRange"? : None,
            ..
          },
          ..
        },
      ],
      ..
    },
  )
}

///|
test "report the first invalid query by original number without returning partial results" {
  for
    invalid in [
      dns6,
      https.replace_all(old="}", new=",\"dport\":123}"),
      https.replace_all(old="}", new=",\"inIface\":\"PRIVATE\"}"),
      https.replace_all(old="}", new=",\"chain\":\"INPUT\"}"),
      https.replace_all(old="}", new=",\"tableIndex\":0}"),
      https.replace_all(old="}", new=",\"maxSteps\":3}"),
      https.replace_all(old="}", new=",\"PRIVATE\":false}"),
      https.replace_all(old="tcp", new="icmp"),
      https.replace_all(old="443", new="443.00000000000000001"),
      https.replace_all(old="443", new="443e0"),
      https.replace_all(old="443", new="65536"),
      https.replace_all(old="443", new="null"),
      https.replace_all(old=",\"dport\":443", new=""),
    ] {
    let batch = "[\{https},\{invalid},\{https}]"
    guard @json.parse(preview(batch_rules, batch_rules, batch, "ipv4"))
      is { "error": String(message), "packets"? : None, "summary"? : None, .. } else {
      fail("malformed batch must fail as a whole")
    }
    assert_true(message.contains("第 2 项"))
    assert_false(message.contains("PRIVATE"))
    for key in ["inIface", "chain", "tableIndex", "maxSteps"] {
      if invalid.contains(key) {
        assert_true(message.contains(key))
      }
    }
  }
}

///|
test "preserve 64 ordered and repeated mixed transports and enforce batch limits" {
  let udp = https.replace_all(old="tcp", new="udp")
  let full = Array::make(32, "\{https},\{udp}").join(",")
  let rules = batch_rules
  guard @json.parse(preview(rules, rules, "[\{full}]", "ipv4"))
    is { "summary": { "same": 64, .. }, "packets": Array(pairs), .. } else {
    fail("missing mixed batch")
  }
  assert_eq(pairs.length(), 64)
  for i, pair in pairs {
    guard pair
      is {
        "index": Number(index, ..),
        "left": { "packet": { "protocol": String(proto), .. }, .. },
        "access"? : None,
        ..
      } else {
      fail("missing ordered pair")
    }
    assert_eq(index, i.to_double())
    assert_eq(proto, if i % 2 == 0 { "tcp" } else { "udp" })
  }
  for
    (before, after, queries, family, reason) in [
      (rules, rules, "[]", "ipv4", "64"),
      (rules, rules, "[\{full},\{udp}]", "ipv4", "分批"),
      (rules, rules, https, "mixed", "地址族"),
      (rules, rules, dns6, "ipv4", "地址族"),
      (rules, rules, https + " ".repeat(262144), "ipv4", "256 KiB"),
      ("", rules, https, "ipv4", "旧版"),
      (rules, "\r" + rules, https, "ipv4", "新版"),
    ] {
    guard @json.parse(preview(before, after, queries, family))
      is { "error": String(message), "packets"? : None, .. } else {
      fail("invalid input returned results")
    }
    assert_true(message.contains(reason))
  }
}

///|
test "only an actual default from a bare chain is assumed, even after insert and return" {
  let drop = "*filter\n:INPUT DROP\nCOMMIT"
  let rules = "-A INPUT -p tcp --dport 22 -j ACCEPT\n-I INPUT 1 -p tcp --dport 23 -j DROP"
  let ssh = https.replace_all(old="443", new="22")
  let queries = "[\{ssh},\{https},\{https}]"
  let explicit = "*filter\n:INPUT ACCEPT\n" + rules + "\nCOMMIT"
  for
    fragment in [
      rules,
      rules + "\n-A INPUT -j RETURN",
      rules + "\n-A INPUT -g NEXT\n-A NEXT -j RETURN",
    ] {
    guard @json.parse(preview(drop, fragment, queries, "ipv4"))
      is {
        "summary": { "verdictChanged": 3, .. },
        "diagnostics"? : None,
        "packets": [
          {
            "access": "gained",
            "right": { "implicitDefaultAccept"? : None, .. },
            ..
          },
          second,
          third,
        ],
        ..
      } else {
      fail("a matched ACCEPT remains explicit in a bare chain")
    }
    for pair in [second, third] {
      assert_true(
        pair
        is {
          "access"? : None,
          "classification": "verdictChanged",
          "right": {
            "implicitDefaultAccept": True,
            "outcome": { "kind": "defaultPolicy", "verdict": "ACCEPT", .. },
            "stopRange": { "line": 0, .. },
            ..
          },
          ..
        },
      )
    }
    assert_true(
      @json.parse(preview(fragment, drop, https, "ipv4"))
      is {
        "packets": [
          {
            "access"? : None,
            "left": { "implicitDefaultAccept": True, .. },
            ..
          },
        ],
        ..
      },
    )
  }
  assert_true(
    @json.parse(preview(explicit, drop, https, "ipv4"))
    is {
      "packets": [
        {
          "access": "lost",
          "left": { "implicitDefaultAccept"? : None, .. },
          ..
        },
      ],
      ..
    },
  )
  let packets = "[\{https}]"
  let sarif = expected_sarif(rules, drop, packets)
  assert_true(
    @json.parse(replay(rules, drop, packets, sarif))
    is {
      "packets": [
        { "left": { "implicitDefaultAccept": True, .. }, "access"? : None, .. },
      ],
      ..
    },
  )
}

///|
test "preview reports errors outside filter even if all queries are unchanged" {
  let rules = "*filter\n:INPUT DROP\nCOMMIT"
  let bad = "*raw\r\n:PREROUTING ACCEPT\r\n-A PREROUTING -p tcp --dport BAD🌙 -j DROP\r\nCOMMIT\r\n" +
    rules
  let incomplete = rules + "\n*nat\n:POSTROUTING ACCEPT\n"
  guard @json.parse(preview(rules, bad, https, "ipv4"))
    is {
      "summary": { "same": 1, .. },
      "diagnostics": { "left": [], "right": [issue], .. },
      ..
    } else {
    fail("missing parse error outside filter")
  }
  assert_true(
    issue
    is {
      "code": "PARSE006",
      "severity": "error",
      "span": { "line": 3, "column": 30, "length": 4, .. },
      "range": { "line": 2, "start": 29, "end": 34, .. },
      ..
    },
  )
  assert_true(
    @json.parse(preview(bad, incomplete, https, "ipv4"))
    is {
      "summary": { "same": 1, .. },
      "diagnostics": {
        "left": [{ "code": "PARSE006", .. }],
        "right": [{ "code": "PARSE002", "range": { "line": 3, .. }, .. }],
        ..
      },
      ..
    },
  )
  assert_true(
    @json.parse(preview(rules, "*filter\n:INPUT DROP", https, "ipv4"))
    is {
      "summary": { "undecided": 1, .. },
      "diagnostics": { "right": [{ "code": "PARSE002", .. }], .. },
      "packets": [
        {
          "access"? : None,
          "right": { "outcome": { "reason": "missingCommit", .. }, .. },
          ..
        },
      ],
      ..
    },
  )
}

///|
test "the combined trace budget applies across both sides of the preview" {
  let rules = "*filter\n:INPUT DROP\n:X -\n" +
    "-A INPUT -j X\n".repeat(105) +
    "-A X -p udp -j DROP\n".repeat(100) +
    "COMMIT"
  let batch = "[\{https},\{https}]"
  guard @json.parse(preview(rules, rules, batch, "ipv4"))
    is { "error": String(message), "packets"? : None, .. } else {
    fail("the whole preview must fail when the two sides exceed the budget")
  }
  assert_true(message.contains("30000") && message.contains("分批"))
}
