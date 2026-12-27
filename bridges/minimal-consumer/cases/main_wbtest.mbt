///|
fn control() -> Fixture {
  let query : Probe = {
    src: "192.0.2.1",
    dst: "198.51.100.2",
    sport: 42000,
    dport: 53,
    proto: "udp",
    chain: "FORWARD",
    inIface: None,
    outIface: None,
  }
  {
    id: "control",
    ipv6: false,
    rules: "*filter\n:FORWARD DROP [0:0]\n-A FORWARD -p udp --dport 53 -j DROP\nCOMMIT\n",
    probes: [query, { ..query, dport: 54, }],
    expect: ["DROP@3", "default:DROP@2"],
  }
}

///|
fn rejected(f : Fixture) -> Bool {
  ignore(replay(f)) catch {
    _ => return true
  }
  false
}

///|
test "identical verdicts still require the right origin, line and order" {
  let f = control()
  assert_eq(replay(f), "control DROP@3 default:DROP@2")
  for
    expect in [
      ["DROP@3", "DROP@2"],
      ["DROP@3", "default:DROP@3"],
      ["default:DROP@2", "DROP@3"],
      ["DROP@3"],
    ] {
    assert_true(rejected({ ..f, expect, }))
  }
}

///|
test "reject partial snapshots, additional tables and invalid queries" {
  let f = control()
  for
    rules in [
      "*filter\n:FORWARD DROP [0:0]\n-A FORWARD -p udp --dport 53 -j DROP\n",
      f.rules + f.rules,
      "*filter\n:FORWARD DROP [0:0]\n-A FORWARD -s bad -j DROP\nCOMMIT\n",
    ] {
    assert_true(rejected({ ..f, rules, }))
  }
  assert_true(rejected({ ..f, ipv6: true, }))
  for
    q in [
      { ..f.probes[0], dport: 65536, },
      { ..f.probes[0], chain: "INPUT", },
      { ..f.probes[0], src: "2001:db8::1", },
    ] {
    assert_true(rejected({ ..f, probes: [q, f.probes[1]], }))
  }
}

///|
test "a bare fragment cannot establish a declared default for public cases" {
  let f = control()
  let rule = "-A FORWARD -p udp --dport 53 -j DROP\n"
  let sample = { ..f, probes: [f.probes[1]], expect: ["default:ACCEPT@1"], }
  for rules in [rule, rule + "COMMIT\n", ":FORWARD ACCEPT\n" + rule] {
    assert_true(rejected({ ..sample, rules, }))
  }
  assert_true(
    rejected({
      ..sample,
      rules: "# *filter\n" + rule,
      expect: ["default:ACCEPT@2"],
    }),
  )
  let explicit = {
    ..sample,
    rules: "# saved\n*filter\n:FORWARD ACCEPT\n" + rule + "COMMIT\n",
    expect: ["default:ACCEPT@3"],
  }
  assert_eq(replay(explicit), "control default:ACCEPT@3")
}

///|
test "do not collapse different reasons for uncertainty" {
  let f = control()
  let rules = "*filter\n:FORWARD DROP [0:0]\n-A FORWARD -i lan0 -j ACCEPT\nCOMMIT\n"
  let sample = {
    ..f,
    rules,
    probes: [f.probes[0]],
    expect: ["unknown:inIface@3"],
  }
  assert_eq(replay(sample), "control unknown:inIface@3")
  assert_true(rejected({ ..sample, expect: ["unknown:conntrack@3"], }))
  assert_true(rejected({ ..sample, expect: ["default:DROP@2"], }))
}
