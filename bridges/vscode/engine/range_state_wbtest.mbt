///|
// The model and both traces in mixed_range have the same output interface.
fn with_range_state(state : String) -> String {
  mixed_range.replace_all(
    old="\"outIface\":\"wan0\"",
    new="\"outIface\":\"wan0\",\"ctstate\":\{state}",
  )
}

///|
test "M19 preserves the fixed state but cannot copy or replay it with the pinned engine" {
  for state in ["NEW", "ESTABLISHED", "RELATED"] {
    let report = with_range_state("\"\{state}\"")
    assert_true(
      @json.parse(range_report(report))
      is {
        "ctstate": String(value),
        "counts": { "gained": "16", "unknown": "16", .. },
        ..
      } &&
      value == state,
    )
    for
      result in [
        range_packet(report, 0),
        range_replay(report, 0, range_left, range_right),
      ] {
      assert_true(
        @json.parse(result) is { "error": String(message), .. } &&
        message.contains("trace --ctstate \{state}"),
      )
    }
  }
}

///|
test "M19 requires one valid state, present exactly when the model specifies it on both sides" {
  for
    state in [
      "null", "true", "1", "[]", "[\"NEW\"]", "\"\"", "\"new\"", "\"INVALID\"", "\"NEW,RELATED\"",
      "\"NEW\",\"\\u0063tstate\":\"NEW\"",
    ] {
    assert_true(
      @json.parse(range_report(with_range_state(state)))
      is { "error": String(_), .. },
      msg=state,
    )
  }
  let fixed = with_range_state("\"RELATED\"")
  for key in ["model", "left", "right"] {
    let report = @json.parse(fixed)
    guard report is { "model": Object(model), "cells": [Object(first), ..], .. } else {
      fail("expected a model and one complete cell")
    }
    let fields = if key == "model" {
      model
    } else {
      guard first[key] is { "packet": Object(packet), .. } else {
        fail("missing representative packet")
      }
      packet
    }
    fields["ctstate"] = "NEW"
    assert_true(
      @json.parse(range_report(report.stringify())) is { "error": _, .. },
    )
    fields.remove("ctstate")
    assert_true(
      @json.parse(range_report(report.stringify())) is { "error": _, .. },
    )
  }
  let extra = mixed_range.replace(
    old="\"sourcePort\":0",
    new="\"sourcePort\":0,\"ctstate\":null",
  )
  assert_true(@json.parse(range_report(extra)) is { "error": _, .. })
}

///|
test "M19 distinguishes missing state from an unsupported match even when a state is supplied" {
  let missing =
    #|{
    #|  "verdict":"UNKNOWN","firstDifference":null,
    #|  "model":{"family":"ipv4","proto":"tcp","table":"filter","chain":"INPUT"},
    #|  "leftUri":"L","rightUri":"R",
    #|  "region":{"src":["192.0.2.0","192.0.2.0"],"dst":["198.51.100.2","198.51.100.2"],"sport":[0,0],"dport":[80,81]},
    #|  "budget":{"maxRegions":2,"maxTotalSteps":3,"maxSteps":1,"regionsUsed":0,"stepsUsed":0},
    #|  "cells":[{
    #|    "region":{"src":["192.0.2.0","192.0.2.0"],"dst":["198.51.100.2","198.51.100.2"],"sport":[0,0],"dport":[80,81]},
    #|    "leftSteps":0,"rightSteps":0,"left":null,"right":null,
    #|    "reason":{"kind":"unsupported","side":null,"span":null}
    #|  }],
    #|  "diagnostics":[{"side":"left","sourceUri":"L","tableIndex":0,"span":{"line":3,"column":1,"length":2},
    #|    "code":"state","message":"supply ctstate for conntrack state conditions"}]
    #|}
  assert_true(
    @json.parse(range_report(missing))
    is { "counts": { "unknown": "2", .. }, .. },
  )
  let fixed = missing.replace(
    old="\"INPUT\"",
    new="\"INPUT\",\"ctstate\":\"NEW\"",
  )
  assert_true(@json.parse(range_report(fixed)) is { "error": _, .. })
  let unsupported = fixed.replace(
    old="supply ctstate for conntrack state conditions",
    new="unsupported state condition or additional match",
  )
  assert_true(
    @json.parse(range_report(unsupported))
    is { "ctstate": "NEW", "counts": { "unknown": "2", .. }, .. },
  )
}
