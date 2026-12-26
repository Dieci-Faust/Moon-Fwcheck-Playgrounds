///|
test "the fourth query changes path but keeps its verdict and original spans" {
  let before =
    #|# Four synthetic TCP queries
    #|*filter
    #|:INPUT DROP [0:0]
    #|:FORWARD DROP [0:0]
    #|:OUTPUT ACCEPT [0:0]
    #|-A INPUT -p tcp -m multiport --dports 22,443,6379 -j ACCEPT
    #|-A INPUT -p tcp --dport 6379 -j DROP
    #|-A INPUT -s 192.0.2.0/24 -p tcp --dport 22 -j ACCEPT
    #|COMMIT
  let after = before.replace_all(
    old="-m multiport --dports 22,443,6379",
    new="--dport 443",
  )
  let queries =
    #|[
    #| {"src":"203.0.113.9","dst":"198.51.100.20","proto":"tcp","sport":42000,"dport":6379},
    #| {"src":"203.0.113.9","dst":"198.51.100.20","proto":"tcp","sport":42000,"dport":443},
    #| {"src":"203.0.113.9","dst":"198.51.100.20","proto":"tcp","sport":42000,"dport":22},
    #| {"src":"192.0.2.10","dst":"198.51.100.20","proto":"tcp","sport":42000,"dport":22}
    #|]
  let sarif = expected_sarif(before, after, queries)
  guard @json.parse(sarif)
    is {
      "runs": [
        { "properties": { "sourceUri": "before.v4", .. }, .. },
        { "properties": { "sourceUri": "after.v4", .. }, .. },
        { "results": [_, _, _], .. },
      ],
      ..
    } else {
    fail("expected two comparison runs and one static run")
  }
  let result = replay(before, after, queries, sarif + "\r\n")
  guard @json.parse(result)
    is {
      "summary": {
        "verdictChanged": 2,
        "pathChanged": 1,
        "same": 1,
        "undecided": 0,
        ..
      },
      "packets": [_, { "firstDifference": Null, .. }, _, fourth],
      ..
    } else {
    fail("expected all four packets in order")
  }
  assert_true(
    fourth
    is {
      "index": 3,
      "classification": "pathChanged",
      "firstDifference": {
        "index": 0,
        "left": { "span": { "line": 6, .. }, "range": { "line": 5, .. }, .. },
        "right": { "kind": "step", "range": { "line": 5, .. }, .. },
        ..
      },
      "left": {
        "outcome": { "verdict": "ACCEPT", .. },
        "stopRange": { "line": 5, .. },
        "steps": [
          { "event": { "kind": "matched", .. }, "range": { "line": 5, .. }, .. },
        ],
        ..
      },
      "right": {
        "outcome": { "verdict": "ACCEPT", .. },
        "stopSpan": { "line": 8, .. },
        "stopRange": { "line": 7, "start": 0, "end": 2, .. },
        "steps": [
          { "event": { "kind": "skipped", .. }, "range": { "line": 5, .. }, .. },
          { "range": { "line": 6, .. }, .. },
          { "range": { "line": 7, .. }, .. },
        ],
        ..
      },
      ..
    },
  )
}

///|
test "missing filter table stays undecided without invented stop locations" {
  let before = "*nat\n:PREROUTING ACCEPT [0:0]\nCOMMIT"
  let after = "*filter\r\n\t:INPUT DROP [0:0]\r\nCOMMIT"
  let packets = "[" + https + "]"
  let saved = expected_sarif(before, after, packets)
  guard @json.parse(replay(before, after, packets, saved))
    is {
      "packets": [
        {
          "classification": "undecided",
          "left": Object(left),
          "right": { "stopRange": { "line": 1, "start": 1, .. }, .. },
          "firstDifference": {
            "left": Object(location),
            "right": { "range": { "line": 1, .. }, .. },
            ..
          },
          ..
        },
      ],
      ..
    } else {
    fail("expected one undecided pair")
  }
  assert_true(left["outcome"] is { "kind": "missingTable", .. })
  assert_eq(left.get("stopRange"), None)
  assert_eq(location["span"], Json::null())
  assert_eq(location.get("range"), None)
}

///|
test "editor ranges account for a BOM on only one side of a comparison" {
  let before = "\u{feff}-A INPUT -i lan0 -j ACCEPT"
  let after = "  -A INPUT -j DROP"
  let packets = "\u{feff}[" + https + "]"
  let saved = expected_sarif(before, after, packets)
  assert_true(
    @json.parse(replay(before, after, packets, saved))
    is {
      "packets": [
        {
          "classification": "undecided",
          "firstDifference": {
            "left": { "range": { "line": 0, "start": 1, "end": 3, .. }, .. },
            "right": { "range": { "line": 0, "start": 2, "end": 4, .. }, .. },
            ..
          },
          "left": {
            "outcome": { "kind": "uncertainMatch", .. },
            "stopRange": { "start": 1, .. },
            ..
          },
          "right": { "stopRange": { "start": 2, .. }, .. },
          ..
        },
      ],
      ..
    },
  )
}

///|
test "a default verdict change can first differ at a stop after the last step" {
  let before = "*filter\n:INPUT ACCEPT [0:0]\nCOMMIT"
  let after = "*filter\n\t:INPUT DROP [0:0]\nCOMMIT"
  let packets = "[" + https + "]"
  let saved = expected_sarif(before, after, packets)
  assert_true(
    @json.parse(replay(before, after, packets, saved))
    is {
      "packets": [
        {
          "classification": "verdictChanged",
          "firstDifference": {
            "index": 1,
            "left": {
              "kind": "stop",
              "range": { "line": 1, "start": 0, .. },
              ..
            },
            "right": {
              "kind": "stop",
              "range": { "line": 1, "start": 1, .. },
              ..
            },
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
test "reject altered runs, different inputs and invalid queries without echoing data" {
  let before = "*filter\n:INPUT DROP [0:0]\n-A INPUT -j ACCEPT\n-A INPUT -j DROP\nCOMMIT"
  let after = "*filter\n:INPUT DROP [0:0]\nCOMMIT"
  let packets = "[" + https + "]"
  let saved = expected_sarif(before, after, packets)
  let udp = packets.replace_all(old="tcp", new="udp")
  assert_true(
    @json.parse(replay(before, after, udp, expected_sarif(before, after, udp)))
    is { "error": String(_), .. },
  )
  let modified = @json.parse(saved)
  guard modified is { "runs": [_, _, Object(static_run)], .. } else {
    fail("missing analysis run")
  }
  static_run["results"] = []
  for
    (rules, probes, candidate) in [
      (before, packets, modified.stringify()),
      (before, packets, saved.replace_all(old="codeFlows", new="PRIVATE")),
      (before, packets, saved + "PRIVATE"),
      (before, packets, ""),
      (after, packets, saved),
      (before, packets.replace_all(old="443", new="80"), saved),
      (before, "[{\"PRIVATE\":1,\"PRIVATE\":2}]", saved),
      ("\rPRIVATE", packets, saved),
      (before, " ".repeat(262145), saved),
    ] {
    let output = replay(rules, after, probes, candidate)
    assert_true(@json.parse(output) is { "error": String(_), .. })
    assert_false(output.contains("PRIVATE"))
  }
}
