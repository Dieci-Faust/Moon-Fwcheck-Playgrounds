///|
// Insert the same skipped UDP rule used by the inline replay tests.
// This also exercises non-zero step charges on a cell with no references.
fn compact_example() -> String raise {
  let report = @json.parse(mixed_range)
  guard report is Object(doc) &&
    report is { "cells": [Object(cell), ..], "budget": Object(budget), .. } &&
    cell["left"] is Object(left) &&
    cell["right"] is Object(right) &&
    right["steps"] is [Object(stop)] else {
    fail("expected complete traces")
  }
  let skip : Json = {
    "chain": "OUTPUT",
    "span": { "line": 3, "column": 1, "length": 2 },
    "event": { "kind": "skipped", "action": { "kind": "drop" } },
  }
  doc["format"] = "fwcheck-range-steps-v1"
  stop["span"] = { "line": 4, "column": 1, "length": 2 }
  right["stopSpan"] = stop["span"]
  doc["stepTables"] = {
    "left": left["steps"],
    "right": [skip, Json::object(stop)],
  }
  left.remove("steps")
  right.remove("steps")
  left["stepRefs"] = [0]
  right["stepRefs"] = [1, 3]
  cell["rightSteps"] = 2
  budget["maxTotalSteps"] = 4
  budget["stepsUsed"] = 4
  budget["maxSteps"] = 2
  report.stringify()
}

///|
// Each extra skipped step raises the cost of the first confirmed change.
fn check_compact_projection(compact : String, steps : Int32) -> Unit raise {
  let expected = @json.parse(range_report(mixed_range))
  guard expected is { "firstGained": Object(first), .. } else {
    fail("expected a confirmed gain")
  }
  first["steps"] = @json.to_json(steps)
  assert_eq(@json.parse(range_report(compact)), expected)
}

///|
test "compact shares inline checks, including interrupted cells with no trace" {
  let compact = compact_example()
  check_compact_projection(compact, 3)
  assert_true(
    @json.parse(range_packet(compact, 0))
    is { "packets": [{ "maxSteps": 2, .. }], .. },
  )
  assert_true(@json.parse(range_packet(compact, 1)) is { "error": _, .. })
  let rules = range_right.replace(
    old="-A OUTPUT -o",
    new="-A OUTPUT -p udp -j DROP\n-A OUTPUT -o",
  )
  assert_eq(
    @json.parse(range_replay(compact, 0, range_left, rules)),
    (
      {
        "left": { "line": 1, "start": 0, "end": 7 },
        "right": { "line": 3, "start": 0, "end": 2 },
      } : Json),
  )
}

///|
test "compact rejects mixed formats, untrusted indices, invalid paths and unused steps" {
  let compact = compact_example()
  for
    (before, after) in [
      ("steps-v1", "steps-v2"),
      ("\"format\"", "\"other\""),
      ("\"stepTables\"", "\"other\""),
      ("\"stepRefs\":[0]", "\"steps\":[],\"stepRefs\":[0]"),
      ("\"stepRefs\":[0]", "\"steps\":[0]"),
      ("\"stepRefs\":[0]", "\"stepRefs\":[]"),
      ("[1,3]", "[0,3]"),
      ("[1,3]", "[3,1]"),
      ("[1,3]", "[1,5]"),
      ("[1,3]", "[1,-1]"),
      ("[1,3]", "[1,3.00000000000000001]"),
      ("[1,3]", "[1,3e0]"),
      ("[1,3]", "[1,true]"),
      ("[1,3]", "[1,1]"),
      ("[1,3]", "[1,3,1]"),
      ("\"left\":[{", "\"left\":[null,{"),
      ("\"skipped\"", "\"matched\""),
    ] {
    let changed = compact.replace(old=before, new=after)
    assert_not_eq(changed, compact)
    assert_true(
      @json.parse(range_report(changed)) is { "error": _, .. },
      msg=after,
    )
  }
  // Both encodings still resolve to the original skip followed by the stop.
  // Require the table-specific error so a later trace check cannot mask it.
  let report = @json.parse(compact)
  guard report
    is {
      "cells": [{ "right": Object(right), .. }, ..],
      "stepTables": Object(tables),
      ..
    } &&
    tables["right"] is [skip, stop] else {
    fail("expected two right steps")
  }
  let unused : Json = {
    "chain": "OUTPUT",
    "span": { "line": 5, "column": 1, "length": 2 },
    "event": { "kind": "skipped", "action": { "kind": "drop" } },
  }
  tables["right"] = [skip, stop, unused]
  assert_true(
    @json.parse(range_report(report.stringify()))
    is { "error": String(message), .. } &&
    message.contains("未使用的步骤表项"),
  )
  tables["right"] = [stop, skip]
  right["stepRefs"] = [3, 1]
  assert_true(
    @json.parse(range_report(report.stringify()))
    is { "error": String(message), .. } &&
    message.contains("首次出现顺序错误"),
  )
}

///|
test "compact rejects duplicate table entries independent of field order, but allows shared steps" {
  let report = @json.parse(compact_example())
  guard report
    is {
      "cells": [Object(cell), ..],
      "budget": Object(budget),
      "stepTables": { "right": Array(steps), .. },
      ..
    } &&
    cell["right"] is Object(right) else {
    fail("expected compact paths")
  }
  cell["rightSteps"] = 3
  budget["maxTotalSteps"] = 5
  budget["stepsUsed"] = 5
  budget["maxSteps"] = 3
  right["stepRefs"] = [1, 1, 3]
  check_compact_projection(report.stringify(), 4)
  steps.insert(1, {
    "event": { "action": { "kind": "drop" }, "kind": "skipped" },
    "span": { "column": 1, "line": 3, "length": 2 },
    "chain": "OUTPUT",
  })
  right["stepRefs"] = [1, 3, 5]
  assert_true(
    @json.parse(range_report(report.stringify())) is { "error": _, .. },
  )
}
