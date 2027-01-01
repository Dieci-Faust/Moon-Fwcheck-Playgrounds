///|
// Keep the two source addresses and both port intervals of mixed_range.
// Fix the other axes so that each cell covers four matrix points.
fn point_range(report : String) -> String {
  report
  .replace_all(old="198.51.100.3", new="198.51.100.2")
  .replace_all(old="[0,1]", new="[0,0]")
}

///|
test "point preview returns only the two five-tuples in full and compact reports" {
  let expected : Json = {
    "query": {
      "src": "192.0.2.1",
      "dst": "198.51.100.2",
      "proto": "tcp",
      "sport": 0,
      "dport": 22,
    },
    "representative": {
      "src": "192.0.2.0",
      "dst": "198.51.100.2",
      "proto": "tcp",
      "sport": 0,
      "dport": 21,
    },
  }
  for report in [mixed_range, compact_example()] {
    let raw = point_range(report)
    assert_eq(@json.parse(range_point_preview(raw, 0, 1, 1)), expected)
  }
}

///|
test "point replay changes both live packet axes and keeps the representative intact" {
  let report = point_range(mixed_range)
  let result = @json.parse(
    range_point_replay(report, 0, 1, 1, range_left, range_right),
  )
  guard result
    is {
      "left": { "line": 1, "start": 0, "end": 7, .. },
      "right": { "line": 2, "start": 0, "end": 2, .. },
      "query": query,
      "traces": { "left": left, "right": right, .. },
      ..
    } else {
    fail(result.stringify())
  }
  assert_eq(
    query,
    (
      {
        "src": "192.0.2.1",
        "dst": "198.51.100.2",
        "proto": "tcp",
        "sport": 0,
        "dport": 22,
        "chain": "OUTPUT",
        "outIface": "wan0",
        "maxSteps": 1,
      } : Json),
  )
  let expected = report
    .replace_all(old="192.0.2.0", new="192.0.2.1")
    .replace_all(old="\"destinationPort\":21", new="\"destinationPort\":22")
  guard @json.parse(expected) is { "cells": [Object(cell), ..], .. } else {
    fail("missing cell")
  }
  assert_eq(left, cell["left"])
  assert_eq(right, cell["right"])
  assert_true(
    @json.parse(range_packet(report, 0))
    is { "packets": [{ "src": "192.0.2.0", "dport": 21, .. }], .. },
  )
}

///|
test "point preview and replay reject invalid axes, wrong or unknown cells, stale evidence and fixed state" {
  let report = point_range(mixed_range)
  for
    (doc, index, row, col) in [
      (mixed_range, 0, 0, 0),
      (report, -1, 0, 0),
      (report, 2, 0, 0),
      (report, 0, -1, 0),
      (report, 0, 2, 0),
      (report, 0, 0, -1),
      (report, 0, 0, 4),
      (report, 0, 1, 2),
      (report, 1, 1, 2),
      (report.replace_all(old="[23,24]", new="[23,23]"), 0, 1, 1),
      (point_range(with_range_state("\"RELATED\"")), 0, 1, 1),
    ] {
    for
      result in [
        @json.parse(range_point_preview(doc, index, row, col)),
        @json.parse(
          range_point_replay(doc, index, row, col, range_left, range_right),
        ),
      ] {
      assert_true(
        result is Object(fields) &&
        fields.length() == 1 &&
        fields.get("error") is Some(String(_)),
      )
    }
  }
}

///|
test "a passing representative cannot replace an interrupted point, or vice versa" {
  let report = point_range(mixed_range)
  // The unmatched rule consumes the only step. Change only the port or
  // source condition, so a replay of the wrong packet would still succeed.
  for only in ["--dport 21", "-s 192.0.2.0/32"] {
    let rules = range_right.replace(old="--dport 21:22", new=only)
    assert_true(
      @json.parse(range_replay(report, 0, range_left, rules))
      is { "right": { "line": 2, .. }, .. },
    )
    assert_true(
      @json.parse(range_point_replay(report, 0, 1, 1, range_left, rules))
      is { "error": String(message), .. } &&
      message.contains("所选包"),
    )
  }
  let selected_only = range_right.replace(old="21:22", new="22")
  assert_true(
    @json.parse(range_point_replay(report, 0, 1, 1, range_left, selected_only))
    is { "error": String(message), .. } &&
    message.contains("代表包"),
  )
}

///|
test "IPv6 address aliases explain strict rejection only for an otherwise equal trace" {
  let original = point_range(mixed_range)
    .replace_all(old="ipv4", new="ipv6")
    .replace_all(old="192.0.2.0", new="2001:db8:0:0:0:0:0:0")
    .replace_all(old="192.0.2.1", new="2001:db8::1")
    .replace_all(old="198.51.100.2", new="2001:db8:1:0:0:0:0:2")
  let alternate = original.replace_all(
    old="2001:db8:1:0:0:0:0:2",
    new="2001:db8:1::2",
  )
  for rules in [range_left, range_left.replace(old="DROP", new="ACCEPT")] {
    let output = @json.parse(
      range_point_replay(alternate, 0, 1, 1, rules, range_right),
    )
    guard output is { "error": String(message), .. } else {
      fail(output.stringify())
    }
    assert_eq(message.contains("IPv6 地址数值相同"), rules == range_left)
  }
}

///|
test "compact IPv6 points reject changed paths even with the same verdict" {
  let report = point_range(compact_example())
    .replace_all(old="ipv4", new="ipv6")
    .replace_all(old="192.0.2.0", new="2001:db8:0:0:0:0:0:0")
    .replace_all(old="192.0.2.1", new="2001:db8::1")
    .replace_all(old="198.51.100.2", new="2001:db8:1:0:0:0:0:2")
  for action in ["drop", "accept"] {
    let compact = report.replace(
      old="\"kind\":\"drop\"",
      new="\"kind\":\"\{action}\"",
    )
    let rules = range_right.replace(
      old="-A OUTPUT -o",
      new="-A OUTPUT -p udp -j \{action.to_upper()}\n-A OUTPUT -o",
    )
    let output = @json.parse(
      range_point_replay(compact, 0, 1, 1, range_left, rules),
    )
    guard output
      is {
        "query": { "src": String(source), "dport": 22, .. },
        "right": { "line": 3, .. },
        "traces": {
          "right": {
            "packet": { "sourceIp": String(ip), "destinationPort": 22, .. },
            "steps": [_, _],
            ..
          },
          ..
        },
        ..
      } else {
      fail(output.stringify())
    }
    assert_eq(source, "2001:db8:0:0:0:0:0:1")
    assert_eq(ip, source)
    // The representative still skips the first rule. The selected packet
    // now matches it and either changes verdict or reaches ACCEPT early.
    let changed = rules.replace(old="-p udp", new="-p tcp --dport 22")
    assert_true(
      @json.parse(range_replay(compact, 0, range_left, changed))
      is { "right": { "line": 3, .. }, .. },
    )
    assert_true(
      @json.parse(range_point_replay(compact, 0, 1, 1, range_left, changed))
      is { "error": String(message), .. } &&
      message.contains("所选包"),
    )
  }
}
