///|
/// Each row describes an entire requirement, never just its replay packet.
/// Also exercise the reverse direction with both implicit sets swapped.
fn check_access(
  req : String,
  old : String,
  current : String,
  granted~ : Json = [],
  revoked~ : Json = [],
  changed~ : Json = [],
  before_implicit~ : Json = [],
  after_implicit~ : Json = [],
  count~ : Int32 = 1,
  old_rules~ : String = "*filter\n:INPUT DROP [0:0]\nCOMMIT",
  new_rules~ : String = "*filter\n:INPUT DROP [0:0]\nCOMMIT",
) -> Unit raise {
  let requests = Array::make(count, req).join(",")
  for reverse in [false, true] {
    let (a, b) = if reverse { (current, old) } else { (old, current) }
    let (left, right) = if reverse {
      (new_rules, old_rules)
    } else {
      (old_rules, new_rules)
    }
    guard editor_result(requests, a, b, old_rules=left, new_rules=right)
      is { "projection": projection, "access": Array(rows), .. } else {
      fail("missing access changes")
    }
    assert_eq(projection, result(requests, a, b))
    assert_eq(rows.length(), count)
    for i, row in rows {
      let expected : Json = {
        "index": i,
        "granted": if reverse {
          revoked
        } else {
          granted
        },
        "revoked": if reverse {
          granted
        } else {
          revoked
        },
        "changedDenial": changed,
        "beforeImplicit": if reverse {
          after_implicit
        } else {
          before_implicit
        },
        "afterImplicit": if reverse {
          before_implicit
        } else {
          after_implicit
        },
      }
      assert_eq(row, expected)
    }
  }
}

///|
test "DROP and NO_ACCEPT regress differently for the same two packets" {
  for expect in ["DROP", "NO_ACCEPT"] {
    let req = one
      .replace_all(old="/29", new="/31")
      .replace_all(old="DROP", new=expect)
    let exact = expect == "DROP"
    let a = fixture(
      "PROVEN",
      [part("192.0.2.0", "192.0.2.1", "default", "satisfied")],
      expect~,
    )
    let b = fixture(
      "VIOLATED",
      [
        part(
          "192.0.2.0",
          "192.0.2.0",
          "REJECT",
          if exact {
            "violated"
          } else {
            "satisfied"
          },
        ),
        part("192.0.2.1", "192.0.2.1", "ACCEPT", "violated"),
      ],
      expect~,
      counterexample=if exact { 0 } else { 1 },
    )
    check_access(req, a, b, granted=["192.0.2.1/32"], changed=["192.0.2.0/32"])
    guard result(req, a, b) is { "checks": [{ "regressed": lost, .. }], .. } else {
      fail("missing regression")
    }
    let expected : Json = if exact {
      ["192.0.2.0/31"]
    } else {
      ["192.0.2.1/32"]
    }
    assert_eq(lost, expected)
  }
}

///|
test "misaligned intervals merge adjacent grants and keep repeated indices" {
  let a = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.2", "default", "satisfied"),
      part("192.0.2.3", "192.0.2.4", "REJECT", "violated"),
      part("192.0.2.5", "192.0.2.7", "ACCEPT", "violated"),
    ],
    counterexample=1,
    count=16,
  )
  let b = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.3", "ACCEPT", "violated"),
      part("192.0.2.4", "192.0.2.5", "DROP", "satisfied"),
      part("192.0.2.6", "192.0.2.7", "REJECT", "violated"),
    ],
    counterexample=0,
    count=16,
  )
  check_access(
    one,
    a,
    b,
    granted=["192.0.2.0/30"],
    revoked=["192.0.2.5/32", "192.0.2.6/31"],
    changed=["192.0.2.4/32"],
    count=16,
  )
}

///|
test "exclude only actual assumed defaults and undecided addresses on either side" {
  let rules = "-A INPUT -p tcp --dport 80 -j DROP"
  let a = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.0", "DROP", "satisfied"),
      part("192.0.2.1", "192.0.2.1", "unknown", "undecided"),
      part("192.0.2.2", "192.0.2.3", "ACCEPT", "violated"),
      part("192.0.2.4", "192.0.2.7", "implicit", "violated"),
    ],
    counterexample=2,
  ).replace_all(
    old="\"index\":0",
    new="\"index\":0,\"assumptions\":[\"implicitDefaultAccept\"]",
  )
  let b = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.1", "implicit", "violated"),
      part("192.0.2.2", "192.0.2.2", "REJECT", "violated"),
      part("192.0.2.3", "192.0.2.3", "state", "undecided"),
      part("192.0.2.4", "192.0.2.7", "DROP", "satisfied"),
    ],
    counterexample=0,
  ).replace_all(
    old="\"index\":0",
    new="\"index\":0,\"assumptions\":[\"implicitDefaultAccept\"]",
  )
  check_access(
    one,
    a,
    b,
    revoked=["192.0.2.2/32"],
    before_implicit=["192.0.2.4/30"],
    after_implicit=["192.0.2.0/31"],
    old_rules=rules,
    new_rules=rules,
  )
  assert_true(
    editor_result(one, a, b, old_rules=rules, new_rules=rules)
    is {
      "projection": {
        "checks": [
          {
            "before": {
              "undecided": ["192.0.2.1/32"],
              "reasons": ["missingInputInterface"],
              ..
            },
            "after": {
              "undecided": ["192.0.2.3/32"],
              "reasons": ["unmodeledMatch"],
              ..
            },
            "regressed": ["192.0.2.0/32"],
            ..
          },
        ],
        ..
      },
      ..
    },
  )
}

///|
test "declared default ACCEPT is confirmed even at both endpoints of IPv4" {
  let req = one.replace_all(old="192.0.2.0/29", new="0.0.0.0/0")
  let rules = "*filter\n:INPUT DROP [0:0]\n:END - [0:0]\n-A INPUT -g END\n-A END -j RETURN\nCOMMIT"
  let a = fixture("PROVEN", [
    part("0.0.0.0", "255.255.255.255", "default", "satisfied", rules~),
  ])
  let b = fixture(
    "VIOLATED",
    [
      part("0.0.0.0", "0.0.0.0", "declared", "violated"),
      part("0.0.0.1", "255.255.255.254", "unknown", "undecided"),
      part("255.255.255.255", "255.255.255.255", "declared", "violated"),
    ],
    counterexample=0,
  )
  check_access(
    req,
    a,
    b,
    granted=["0.0.0.0/32", "255.255.255.255/32"],
    old_rules=rules,
    new_rules="*filter\n:INPUT ACCEPT [0:0]\nCOMMIT",
  )
}

///|
test "an unselected rule verdict cannot masquerade as a default policy" {
  let a = fixture("PROVEN", [
    part("192.0.2.0", "192.0.2.7", "default", "satisfied"),
  ])
  let b = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.3", "REJECT", "violated"),
      part("192.0.2.4", "192.0.2.7", "ACCEPT", "violated"),
    ],
    counterexample=0,
  )
  let bad = b.replace_all(
    old="\"kind\":\"ruleVerdict\",\"message\":\"ACCEPT\"",
    new="\"kind\":\"defaultPolicy\",\"message\":\"default policy ACCEPT\"",
  )
  assert_true(b != bad)
  assert_true(editor_result(one, a, bad) is { "error": String(_), .. })
}

///|
test "snapshots bind the default even when the representative packet never uses it" {
  let req = one.replace_all(old="/29", new="/31")
  let rules = "-A INPUT -s 192.0.2.0/32 -j DROP"
  let omitted = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.0", "DROP", "satisfied", rules~),
      part("192.0.2.1", "192.0.2.1", "implicit", "violated", rules~),
    ],
    counterexample=1,
  )
  let actual = omitted.replace_all(
    old="\"index\":0",
    new="\"index\":0,\"assumptions\":[\"implicitDefaultAccept\"]",
  )
  let b = fixture("PROVEN", [
    part("192.0.2.0", "192.0.2.1", "default", "satisfied"),
  ])
  check_access(req, actual, b, old_rules=rules, before_implicit=["192.0.2.1/32"])
  assert_true(
    editor_result(req, actual, b, old_rules=rules)
    is { "projection": { "packets": [{ "src": "192.0.2.0", .. }], .. }, .. },
  )
  assert_true(
    editor_result(req, omitted, b, old_rules=rules)
    is {
      "error": "范围报告的默认策略或推定放行与规则快照不一致",
      ..
    },
  )
}

///|
test "insertion can hide the declaration span from the executed steps" {
  let rules = "-A INPUT -j DROP\r\n-I INPUT 1 -j RETURN\r\n"
  let a = fixture(
    "VIOLATED",
    [part("192.0.2.0", "192.0.2.7", "implicit", "violated", rules~)],
    counterexample=0,
  )
  let assumed = a.replace_all(
    old="\"index\":0",
    new="\"index\":0,\"assumptions\":[\"implicitDefaultAccept\"]",
  )
  let b = fixture("PROVEN", [
    part("192.0.2.0", "192.0.2.7", "default", "satisfied"),
  ])
  check_access(
    one,
    assumed,
    b,
    before_implicit=["192.0.2.0/29"],
    old_rules="\u{feff}" + rules,
  )
  // The -I rule returns before the original -A rule can appear in the path.
  for (old, current) in [(a, b), (b, a)] {
    let left = if old == a { rules } else { "*filter\n:INPUT DROP\nCOMMIT" }
    let right = if current == a {
      rules
    } else {
      "*filter\n:INPUT DROP\nCOMMIT"
    }
    assert_true(
      editor_result(one, old, current, old_rules=left, new_rules=right)
      is {
        "error": "范围报告的默认策略或推定放行与规则快照不一致",
        ..
      },
    )
  }
  let declared = fixture(
    "VIOLATED",
    [part("192.0.2.0", "192.0.2.7", "declared", "violated")],
    counterexample=0,
  )
  let injected = declared.replace_all(
    old="\"index\":0",
    new="\"index\":0,\"assumptions\":[\"implicitDefaultAccept\"]",
  )
  let accepted = "*filter\n:INPUT ACCEPT\nCOMMIT"
  assert_true(
    editor_result(one, injected, b, old_rules=accepted)
    is { "error": String(_), .. },
  )
  assert_true(editor_result(one, declared, b) is { "error": String(_), .. })
  assert_true(
    editor_result(one, b, b, new_rules=accepted) is { "error": String(_), .. },
  )
  assert_true(
    editor_result(one, declared, b, old_rules="\n" + accepted)
    is { "error": String(_), .. },
  )
}
