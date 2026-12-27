///|
fn editor_result(
  req : String,
  a : String,
  b : String,
  old_rules~ : String = "*filter\n:INPUT DROP [0:0]\nCOMMIT",
  new_rules~ : String = "*filter\n:INPUT DROP [0:0]\nCOMMIT",
) -> Json raise {
  let before = a.replace_all(old="after.v4", new="before.v4")
  @json.parse(
    project_for_editor("[" + req + "]", before, b, old_rules, new_rules),
  )
}

///|
/// Check the public payload against P7 and reconstruct the partition from
/// the emitted CIDRs, independently of how the engine classified each set.
fn check_origins(
  req : String,
  a : String,
  b : String,
  expected : Array[Json],
) -> Unit raise {
  guard editor_result(req, a, b)
    is { "projection": projection, "origins": Array(rows), .. } &&
    projection is { "checks": Array(checks), .. } else {
    fail("missing editor projection or origins")
  }
  assert_eq(projection, result(req, a, b))
  assert_eq(rows, expected)
  assert_eq(rows.length(), checks.length())
  for i, row in rows {
    guard row
      is {
        "existing": existing,
        "regressed": regressed,
        "previouslyUnknown": previous,
        ..
      } &&
      checks[i]
      is {
        "regressed": lost,
        "after": { "violated": violated, "undecided": undecided, .. },
        ..
      } else {
      fail("incomplete origin or projection row")
    }
    assert_eq(regressed, lost)
    let mut seen = @ip.IpSet::empty()
    for group in [existing, regressed, previous] {
      let addresses = @ip.IpSet::from_cidrs(@json.from_json(group))
      assert_false(seen.overlaps(addresses))
      seen = seen.union(addresses)
    }
    assert_eq(cidrs(seen), violated)
    assert_false(
      seen.overlaps(@ip.IpSet::from_cidrs(@json.from_json(undecided))),
    )
  }
}

///|
test "four addresses have two origins but still count as one violated check" {
  let req = one
    .replace_all(old="/29", new="/30")
    .replace_all(old="DROP", new="ACCEPT")
  let a = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.1", "default", "violated"),
      part("192.0.2.2", "192.0.2.3", "ACCEPT", "satisfied"),
    ],
    counterexample=0,
    expect="ACCEPT",
  )
  let b = fixture(
    "VIOLATED",
    [part("192.0.2.0", "192.0.2.3", "default", "violated")],
    counterexample=0,
    expect="ACCEPT",
  )
  check_origins(req, a, b, [
    {
      "index": 0,
      "existing": ["192.0.2.0/31"],
      "regressed": ["192.0.2.2/31"],
      "previouslyUnknown": [],
    },
  ])
  assert_true(counts(req, a, b) is { "summary": { "violated": 1, .. }, .. })
}

///|
test "repeated checks retain three origins and exclude new undecided addresses" {
  let a = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.0", "ACCEPT", "violated"),
      part("192.0.2.1", "192.0.2.1", "unknown", "undecided"),
      part("192.0.2.2", "192.0.2.7", "default", "satisfied"),
    ],
    counterexample=0,
    count=16,
  )
  let b = fixture(
    "VIOLATED",
    [
      part("192.0.2.0", "192.0.2.5", "REJECT", "violated"),
      part("192.0.2.6", "192.0.2.7", "state", "undecided"),
    ],
    counterexample=0,
    count=16,
  )
  let req = Array::make(16, one).join(",")
  let expected : Array[Json] = []
  for i in 0..<16 {
    expected.push({
      "index": i,
      "existing": ["192.0.2.0/32"],
      "regressed": ["192.0.2.2/31", "192.0.2.4/31"],
      "previouslyUnknown": ["192.0.2.1/32"],
    })
  }
  check_origins(req, a, b, expected)
  assert_true(
    counts(req, a, b)
    is {
      "regressedChecks": 16,
      "existingViolationChecks": 16,
      "previouslyUnknownChecks": 16,
      "undecidedChecks": 16,
      ..
    },
  )
}

///|
test "old uncertainty alone cannot prove regression and nonviolations keep empty rows" {
  let unknown = fixture("UNKNOWN", [
    part("192.0.2.0", "192.0.2.7", "unknown", "undecided"),
  ])
  let proven = fixture("PROVEN", [
    part("192.0.2.0", "192.0.2.7", "default", "satisfied"),
  ])
  let bad = fixture(
    "VIOLATED",
    [part("192.0.2.0", "192.0.2.7", "REJECT", "violated")],
    counterexample=0,
  )
  check_origins(one, unknown, bad, [
    {
      "index": 0,
      "existing": [],
      "regressed": [],
      "previouslyUnknown": ["192.0.2.0/29"],
    },
  ])
  for current in [unknown, proven] {
    check_origins(one, bad, current, [
      { "index": 0, "existing": [], "regressed": [], "previouslyUnknown": [] },
    ])
  }
}

///|
test "both IPv4 endpoints survive intersection without wrapping across zero" {
  let req = one.replace_all(old="192.0.2.0/29", new="0.0.0.0/0")
  let a = fixture(
    "VIOLATED",
    [
      part("0.0.0.0", "0.0.0.1", "ACCEPT", "violated"),
      part("0.0.0.2", "255.255.255.255", "default", "satisfied"),
    ],
    counterexample=0,
  )
  let b = fixture(
    "VIOLATED",
    [
      part("0.0.0.0", "0.0.0.0", "ACCEPT", "violated"),
      part("0.0.0.1", "255.255.255.254", "default", "satisfied"),
      part("255.255.255.255", "255.255.255.255", "ACCEPT", "violated"),
    ],
    counterexample=0,
  )
  check_origins(req, a, b, [
    {
      "index": 0,
      "existing": ["0.0.0.0/32"],
      "regressed": ["255.255.255.255/32"],
      "previouslyUnknown": [],
    },
  ])
}

///|
test "invalid evidence or empty requirements return only the same error as P7" {
  let a = fixture("PROVEN", [
    part("192.0.2.0", "192.0.2.7", "default", "satisfied"),
  ])
  let bad = a.replace_all(old="192.0.2.7", new="sensitive text")
  for (req, old, current) in [("", a, a), (one, bad, a), (one, a, bad)] {
    let value = editor_result(req, old, current)
    assert_true(value is { "error": String(_), .. })
    assert_eq(value, result(req, old, current))
    assert_false(value.stringify().contains("sensitive"))
  }
}
