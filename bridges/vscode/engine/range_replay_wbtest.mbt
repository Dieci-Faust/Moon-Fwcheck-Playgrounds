///|
// Use the two cells in mixed_range. Only the first has both traces.
let range_left = "*filter\n:OUTPUT DROP [0:0]\nCOMMIT\n"

///|
let range_right =
  #|*filter
  #|:OUTPUT DROP [0:0]
  #|-A OUTPUT -o wan0 -p tcp --dport 21:22 -j ACCEPT
  #|COMMIT

///|
test "M18 copies lower bounds and explicit per-packet budget, omitting absent interfaces" {
  let request = @json.parse(range_packet(mixed_range, 0))
  assert_eq(
    request,
    (
      {
        "family": "ipv4",
        "packets": [
          {
            "src": "192.0.2.0",
            "dst": "198.51.100.2",
            "proto": "tcp",
            "sport": 0,
            "dport": 21,
            "chain": "OUTPUT",
            "outIface": "wan0",
            "maxSteps": 1,
          },
        ],
      } : Json),
  )
}

///|
test "M18 refuses unknown or missing cells and revalidates the rest of the report for both actions" {
  let diagnostics =
    #|{"diagnostics":[{"side":"left","sourceUri":"a","tableIndex":0,"span":null,"code":"missingChain","message":"missing OUTPUT declaration"}]}
  for
    (report, index) in [
      (mixed_range, -1),
      (mixed_range, 1),
      (mixed_range, 2),
      (diagnostics, 0),
      (mixed_range.replace_all(old="[23,24]", new="[23,23]"), 0),
      (
        mixed_range.replace_all(
          old="\"side\":\"right\"",
          new="\"side\":\"right\",\"side\":\"right\"",
        ),
        0,
      ),
      (
        mixed_range.replace_all(
          old="\"maxSteps\":1",
          new="\"maxSteps\":1.00000000000000001",
        ),
        0,
      ),
    ] {
    assert_true(
      @json.parse(range_packet(report, index)) is { "error": String(_), .. },
    )
    assert_true(
      @json.parse(range_replay(report, index, range_left, range_right))
      is { "error": String(_), .. },
    )
  }
}

///|
test "M18 replay uses two recomputed UTF-16 stops after one BOM and CRLF" {
  let expected : Json = {
    "left": { "line": 1, "start": 0, "end": 7 },
    "right": { "line": 2, "start": 0, "end": 2 },
  }
  let bom_crlf = "\u{feff}" + range_left.replace_all(old="\n", new="\r\n")
  assert_eq(
    @json.parse(range_replay(mixed_range, 0, bom_crlf, range_right)),
    expected,
  )
  let shifted = mixed_range.replace_all(
    old="\"line\":3,\"column\":1",
    new="\"line\":4,\"column\":1",
  )
  let position = @json.parse(
    range_replay(shifted, 0, range_left, "# 🌙\r\n" + range_right),
  )
  assert_true(
    position is { "right": { "line": 3, "start": 0, "end": 2, .. }, .. },
  )
  assert_true(
    @json.parse(range_replay(shifted, 0, range_left, range_right))
    is { "error": String(_), .. },
  )
}

///|
test "M18 replay rejects implicit declarations, additional tables, malformed and oversized sources" {
  for
    (before, after) in [
      (range_right, range_left),
      ("# no header\n:OUTPUT DROP [0:0]\n", range_right),
      (
        range_left,
        range_right.replace_all(
          old=":OUTPUT DROP [0:0]",
          new="# no declaration",
        ),
      ),
      (range_left, range_right + "\n*nat\n:OUTPUT ACCEPT\nCOMMIT"),
      (range_left, range_right + "\nBROKEN"),
      (range_left, range_right.replace_all(old="COMMIT", new="")),
      (range_left, range_right.replace_all(old="wan0", new="wan1")),
      (range_left + "\r", range_right),
      (range_left, range_right + "\n#\u{0}"),
      (range_left + "#" + "🌙".repeat(65536), range_right),
    ] {
    let result = @json.parse(range_replay(mixed_range, 0, before, after))
    assert_true(
      result is Object(fields) &&
      fields.length() == 1 &&
      fields.get("error") is Some(String(_)),
    )
  }
}

///|
test "M18 replay detects an altered skipped action even when stop and verdict still match" {
  let report = @json.parse(mixed_range)
  guard report is { "budget": Object(budget), "cells": [Object(first), ..], .. } &&
    first["right"] is Object(right) &&
    right["steps"] is [Object(last)] else {
    fail("expected a single-step trace")
  }
  budget["maxTotalSteps"] = 4
  budget["maxSteps"] = 2
  budget["stepsUsed"] = 4
  first["rightSteps"] = 2
  right["stopSpan"] = { "line": 4, "column": 1, "length": 2 }
  let skipped : Json = {
    "chain": "OUTPUT",
    "span": last["span"],
    "event": { "kind": "skipped", "action": { "kind": "drop" } },
  }
  last["span"] = right["stopSpan"]
  right["steps"] = [skipped, Json::object(last)]
  let rules = range_right.replace_all(
    old="-A OUTPUT -o",
    new="-A OUTPUT -p udp -j DROP\n-A OUTPUT -o",
  )
  assert_true(
    @json.parse(range_replay(report.stringify(), 0, range_left, rules))
    is { "right": { "line": 3, .. }, .. },
  )
  let changed = rules.replace_all(old="udp -j DROP", new="udp -j ACCEPT")
  assert_true(
    @json.parse(range_replay(report.stringify(), 0, range_left, changed))
    is { "error": String(_), .. },
  )
}
