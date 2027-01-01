///|
// Reuse the validated OUTPUT traces with a single destination and source port.
// The two sources deliberately use different cuts of the same four ports.
test "directional evidence counts an earlier interruption and preserves each port cut" {
  let sample = mixed_range
    .replace_all(old="198.51.100.3", new="198.51.100.2")
    .replace_all(old="[0,1]", new="[0,0]")
  let report = @json.parse(sample)
  guard report is Object(doc) else { fail("expected a report") }
  doc["budget"] = {
    "maxRegions": 5,
    "regionsUsed": 5,
    "maxSteps": 1,
    "maxTotalSteps": 9,
    "stepsUsed": 9,
  }
  doc["firstDifference"] = 1
  let cells = []
  for
    i, (source, lo, hi) in [
      (0, 21, 21),
      (0, 22, 22),
      (0, 23, 24),
      (1, 21, 22),
      (1, 23, 24),
    ] {
    let ip = "192.0.2.\{source}"
    let original = sample
      .replace_all(old="192.0.2.0", new=ip)
      .replace_all(
        old="\"destinationPort\":21",
        new="\"destinationPort\":\{lo}",
      )
    guard @json.parse(original) is { "cells": [Object(cell), ..], .. } &&
      cell["region"] is Object(region) else {
      fail("expected a range cell")
    }
    region["src"] = [Json::string(ip), Json::string(ip)]
    region["dport"] = [@json.to_json(lo), @json.to_json(hi)]
    match i {
      0 => {
        cell["left"] = Json::null()
        cell["right"] = Json::null()
        cell["rightSteps"] = 0
        cell["reason"] = {
          "kind": "stepLimit",
          "side": "left",
          "span": { "line": 2, "column": 1, "length": 7 },
        }
      }
      2 => {
        let left = cell["left"]
        cell["left"] = cell["right"]
        cell["right"] = left
      }
      3 => {
        // Default DROP and an explicit DROP follow different paths.
        guard cell["right"] is Object(right) &&
          right["steps"] is [{ "event": Object(event), .. }] else {
          fail("missing event")
        }
        right["outcome"] = {
          "kind": "ruleVerdict",
          "verdict": "DROP",
          "message": "DROP",
        }
        event["action"] = { "kind": "drop" }
      }
      _ => ()
    }
    cells.push(Json::object(cell))
  }
  doc["cells"] = Json::array(cells)
  assert_true(
    @json.parse(range_report(report.stringify()))
    is {
      "firstGained": { "index": 1, "steps": 3, .. },
      "firstLost": { "index": 2, "steps": 5, .. },
      "counts": {
        "gained": "3",
        "lost": "2",
        "sameVerdict": "2",
        "unknown": "1",
        ..
      },
      "pathChanged": [3],
      "matrix": {
        "sources": ["192.0.2.0", "192.0.2.1"],
        "ports": [21, 22, 23, 24],
        "indices": [[0, 1, 2, 2], [3, 3, 4, 4]],
        ..
      },
      ..
    },
  )
}

///|
test "matrix checks exact widths before conversion and preserves the highest IPv6 addresses" {
  let top = (BigInt(1) << 128) - 1
  let domain : RangeBox = {
    axes: [(top - 1, top), (0, 0), (7, 7), (65535, 65535)],
  }
  assert_eq(
    domain.matrix([domain], true),
    (
      {
        "sources": [
          "ffff:ffff:ffff:ffff:ffff:ffff:ffff:fffe", "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
        ],
        "ports": [65535],
        "indices": [[0], [0]],
      } : Json),
  )
  domain.axes[0] = (0, top)
  assert_eq(domain.matrix([domain], true), Json::null())
  domain.axes[0] = (0, 15)
  domain.axes[3] = (0, 15)
  assert_true(domain.matrix([domain], false) is Object(_))
  domain.axes[3] = (0, 16)
  assert_eq(domain.matrix([domain], false), Json::null())
}
