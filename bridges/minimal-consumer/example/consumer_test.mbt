///|
test "published module and dual-stack CIDR boundaries" {
  assert_eq(@fw.version(), "moon-fwcheck 0.3.0")
  let v4 = @fw.IpRange::parse_cidr("192.0.2.0/24").unwrap()
  let v6 = @fw.IpRange::parse_cidr("2001:db8::/32").unwrap()
  assert_true(v4.contains(@fw.IpRange::parse_cidr("192.0.2.255/32").unwrap()))
  assert_false(v4.contains(@fw.IpRange::parse_cidr("198.51.100.0/24").unwrap()))
  assert_true(v6.contains(@fw.IpRange::parse_cidr("2001:db8:1::/48").unwrap()))
  assert_false(v4.overlaps(v6))
  assert_true(@fw.IpRange::parse_cidr("2001:db8::/129") is None)
}

///|
test "IPv6 rule verdict and default policy are distinct" {
  let rules =
    #|*filter
    #|:INPUT DROP [0:0]
    #|-A INPUT -s 2001:db8:1::/48 -p tcp --dport 443 -j ACCEPT
    #|COMMIT
  let parsed = @fw.parse_iptables_v6(rules)
  assert_eq(parsed.diagnostics, [])
  let trace = fn(port) {
    let packet = @fw.Packet::new(
      @fw.IpAddr::parse("2001:db8:1::10").unwrap(),
      @fw.IpAddr::parse("2001:db8:2::20").unwrap(),
      Tcp,
      49152,
      port,
    ).unwrap()
    @fw.trace_packet(parsed.policy, packet, "filter", "INPUT")
  }
  assert_eq(trace(443).outcome, RuleVerdict(Accept))
  assert_eq(trace(80).outcome, DefaultPolicy(Drop))
}

///|
test "missing interface, missing COMMIT and invalid address never imply DROP" {
  let packet = @fw.Packet::new(
    @fw.IpAddr::parse("192.0.2.10").unwrap(),
    @fw.IpAddr::parse("198.51.100.20").unwrap(),
    Tcp,
    49152,
    443,
  ).unwrap()
  let trace = fn(parsed : @fw.ParseResult) {
    @fw.trace_packet(parsed.policy, packet, "filter", "INPUT")
  }
  let rules = "*filter\n:INPUT DROP [0:0]\n-A INPUT -i lan0 -j ACCEPT\n"
  let complete = @fw.parse_iptables_v4(rules + "COMMIT\n")
  assert_eq(complete.diagnostics, [])
  let uncertain = trace(complete)
  assert_eq(uncertain.outcome, UncertainMatch)
  assert_eq(
    uncertain.steps[0].event,
    Uncertain(Accept, [MissingInputInterface]),
  )
  let incomplete = @fw.parse_iptables_v4(rules)
  assert_eq(trace(incomplete).outcome, IncompletePolicy(MissingCommit))
  let broken = @fw.parse_iptables_v4(
    rules + "-A INPUT -s bad -j DROP\nCOMMIT\n",
  )
  assert_eq(broken.diagnostics[0].code, "PARSE005")
  assert_eq(broken.diagnostics[0].span.line, 4)
  assert_eq(trace(broken).outcome, IncompletePolicy(ParseErrors))
}

///|
test "JSON locates the shadowed rule and the rule that won" {
  let report = @json.parse(@example.report(Json), reject_duplicate_keys=true)
  assert_true(
    report
    is {
      "sourceUri": "fixtures/https.v4",
      "parseDiagnostics": [],
      "diagnostics": [
        {
          "code": "FW001",
          "line": 5,
          "relatedLine": 4,
          "relatedSpan": { "line": 4, "column": 1, .. },
          ..
        },
      ],
      "traces": [
        {
          "outcome": { "kind": "ruleVerdict", "verdict": "ACCEPT", .. },
          "stopSpan": { "line": 4, .. },
          ..
        },
      ],
      ..
    },
  )
}

///|
test "SARIF retains both locations, the packet and its two ordered steps" {
  let report = @json.parse(@example.report(Sarif), reject_duplicate_keys=true)
  guard report
    is {
      "version": "2.1.0",
      "runs": [
        { "columnKind": "unicodeCodePoints", "results": [issue, trace], .. },
      ],
      ..
    } else {
    fail("expected one SARIF run with a diagnostic and a trace")
  }
  assert_true(
    issue
    is {
      "ruleId": "FW001",
      "level": "error",
      "locations": [
        {
          "physicalLocation": {
            "artifactLocation": { "uri": "fixtures/https.v4", .. },
            "region": { "startLine": 5, .. },
            ..
          },
          ..
        },
      ],
      "relatedLocations": [
        { "physicalLocation": { "region": { "startLine": 4, .. }, .. }, .. },
      ],
      ..
    },
  )
  guard trace
    is {
      "ruleId": "TRACE001",
      "kind": "informational",
      "properties": {
        "table": "filter",
        "entryChain": "INPUT",
        "packet": {
          "sourceIp": "192.0.2.10",
          "destinationIp": "198.51.100.20",
          "protocol": "tcp",
          "sourcePort": 49152,
          "destinationPort": 443,
          ..
        },
        "outcome": { "verdict": "ACCEPT", .. },
        "stopSpan": { "line": 4, .. },
        ..
      },
      "codeFlows": [
        { "threadFlows": [{ "locations": [first, second], .. }], .. },
      ],
      ..
    } else {
    fail("missing packet or flow evidence")
  }
  assert_true(
    first
    is {
      "executionOrder": 1,
      "location": {
        "physicalLocation": { "region": { "startLine": 3, .. }, .. },
        ..
      },
      "properties": { "event": { "kind": "skipped", .. }, .. },
      ..
    },
  )
  assert_true(
    second
    is {
      "executionOrder": 2,
      "location": {
        "physicalLocation": { "region": { "startLine": 4, .. }, .. },
        ..
      },
      "properties": { "event": { "kind": "matched", .. }, .. },
      ..
    },
  )
}
