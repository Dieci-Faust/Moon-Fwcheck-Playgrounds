///|
fn counts(req : String, a : String, b : String) -> Json raise {
  let before = a.replace_all(old="after.v4", new="before.v4")
  @json.parse(review_summary("[" + req + "]", before, b))
}

///|
test "four-address review publishes counts for both kinds of violation and nothing else" {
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
  let expected : Json = {
    "summary": { "proven": 0, "violated": 1, "unknown": 0 },
    "regressedChecks": 1,
    "existingViolationChecks": 1,
    "previouslyUnknownChecks": 0,
    "undecidedChecks": 0,
    "missingTableChecks": 0,
    "implicitDefaultAcceptChecks": 0,
  }
  assert_eq(counts(req, a, b), expected)
}

///|
test "each duplicate can contribute to all three violation counts and still have undecided addresses" {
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
  assert_true(
    counts(req, a, b)
    is {
      "summary": { "violated": 16, "unknown": 0, .. },
      "regressedChecks": 16,
      "existingViolationChecks": 16,
      "previouslyUnknownChecks": 16,
      "undecidedChecks": 16,
      ..
    },
  )
  assert_true(counts(req + "," + one, a, b) is { "error": String(_), .. })
}

///|
test "only overlap with the new violation counts at either IPv4 boundary" {
  let req = one.replace_all(old="192.0.2.0/29", new="0.0.0.0/0")
  let a = fixture(
    "VIOLATED",
    [
      part("0.0.0.0", "0.0.0.0", "ACCEPT", "violated"),
      part("0.0.0.1", "255.255.255.254", "unknown", "undecided"),
      part("255.255.255.255", "255.255.255.255", "default", "satisfied"),
    ],
    counterexample=0,
  )
  let b = fixture(
    "VIOLATED",
    [
      part("0.0.0.0", "255.255.255.254", "default", "satisfied"),
      part("255.255.255.255", "255.255.255.255", "ACCEPT", "violated"),
    ],
    counterexample=1,
  )
  for (old, current) in [(a, b), (b, a)] {
    assert_true(
      counts(req, old, current)
      is {
        "regressedChecks": 1,
        "existingViolationChecks": 0,
        "previouslyUnknownChecks": 0,
        ..
      },
    )
  }
}

///|
test "previously unknown sources can violate without a confirmed regression" {
  let a = fixture("UNKNOWN", [
    part("192.0.2.0", "192.0.2.7", "unknown", "undecided"),
  ])
  let b = fixture(
    "VIOLATED",
    [part("192.0.2.0", "192.0.2.7", "REJECT", "violated")],
    counterexample=0,
  )
  assert_true(
    counts(one, a, b)
    is {
      "regressedChecks": 0,
      "existingViolationChecks": 0,
      "previouslyUnknownChecks": 1,
      "undecidedChecks": 0,
      "missingTableChecks": 0,
      ..
    },
  )
}

///|
test "either side can flag a missing table or assumed default, each at most once per check" {
  let incomplete = part("192.0.2.0", "192.0.2.7", "unknown", "undecided")
  guard incomplete is { "trace": Object(trace), .. } else {
    fail("expected a trace")
  }
  trace["stopSpan"] = Json::null()
  trace["steps"] = []
  trace["outcome"] = { "kind": "missingTable", "message": "no table" }
  let missing = fixture("UNKNOWN", [incomplete]).replace_all(
    old="\"tableIndex\":0",
    new="\"tableIndex\":null",
  )
  let implicit = fixture(
    "VIOLATED",
    [part("192.0.2.0", "192.0.2.7", "implicit", "violated")],
    counterexample=0,
  ).replace_all(
    old="\"index\":0",
    new="\"index\":0,\"assumptions\":[\"implicitDefaultAccept\"]",
  )
  for (old, current) in [(missing, implicit), (implicit, missing)] {
    assert_true(
      counts(one, old, current)
      is { "missingTableChecks": 1, "implicitDefaultAcceptChecks": 1, .. },
    )
  }
  assert_true(
    counts(one, missing, missing)
    is {
      "summary": { "unknown": 1, .. },
      "undecidedChecks": 1,
      "missingTableChecks": 1,
      "implicitDefaultAcceptChecks": 0,
      ..
    },
  )
  assert_true(
    counts(one, implicit, implicit)
    is { "missingTableChecks": 0, "implicitDefaultAcceptChecks": 1, .. },
  )
}

///|
test "review rejects invalid evidence without echoing its contents" {
  let a = fixture("PROVEN", [
    part("192.0.2.0", "192.0.2.7", "default", "satisfied"),
  ])
  let bad = a.replace_all(old="192.0.2.7", new="sensitive rule text")
  let value = counts(one, a, bad)
  assert_true(value is { "error": String(_), .. })
  assert_eq(value, result(one, a, bad))
  assert_false(value.stringify().contains("sensitive"))
  assert_false(value.stringify().contains("192.0.2"))
}
