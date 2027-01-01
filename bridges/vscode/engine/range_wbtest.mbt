///|
// Two addresses on each side and two ports on each axis make 16
// combinations per cell. The second right trace could not start.
let mixed_range =
  #|{
  #|  "verdict":"DIFFERENT","firstDifference":0,
  #|  "model":{"family":"ipv4","proto":"tcp","table":"filter","chain":"OUTPUT","outIface":"wan0"},
  #|  "leftUri":"L","rightUri":"R",
  #|  "region":{"src":["192.0.2.0","192.0.2.1"],"dst":["198.51.100.2","198.51.100.3"],"sport":[0,1],"dport":[21,24]},
  #|  "budget":{"maxRegions":2,"maxTotalSteps":3,"maxSteps":1,"regionsUsed":2,"stepsUsed":3},
  #|  "cells":[{
  #|    "region":{"src":["192.0.2.0","192.0.2.1"],"dst":["198.51.100.2","198.51.100.3"],"sport":[0,1],"dport":[21,22]},
  #|    "leftSteps":1,"rightSteps":1,"reason":null,
  #|    "left":{"table":"filter","entryChain":"OUTPUT","stopChain":"OUTPUT","stopSpan":{"line":2,"column":1,"length":7},
  #|      "packet":{"sourceIp":"192.0.2.0","destinationIp":"198.51.100.2","protocol":"tcp","sourcePort":0,"destinationPort":21,"inIface":null,"outIface":"wan0"},
  #|      "outcome":{"kind":"defaultPolicy","message":"default policy DROP","verdict":"DROP"},
  #|      "steps":[{"chain":"OUTPUT","span":{"line":2,"column":1,"length":7},"event":{"kind":"endOfChain"}}]},
  #|    "right":{"table":"filter","entryChain":"OUTPUT","stopChain":"OUTPUT","stopSpan":{"line":3,"column":1,"length":2},
  #|      "packet":{"sourceIp":"192.0.2.0","destinationIp":"198.51.100.2","protocol":"tcp","sourcePort":0,"destinationPort":21,"inIface":null,"outIface":"wan0"},
  #|      "outcome":{"kind":"ruleVerdict","message":"ACCEPT","verdict":"ACCEPT"},
  #|      "steps":[{"chain":"OUTPUT","span":{"line":3,"column":1,"length":2},"event":{"kind":"matched","action":{"kind":"accept"}}}]}
  #|  },{
  #|    "region":{"src":["192.0.2.0","192.0.2.1"],"dst":["198.51.100.2","198.51.100.3"],"sport":[0,1],"dport":[23,24]},
  #|    "leftSteps":1,"rightSteps":0,"left":null,"right":null,
  #|    "reason":{"kind":"stepBudget","side":"right","span":null}
  #|  }],"diagnostics":[]
  #|}

///|
test "M18 projects firstDifference zero with remaining unknown combinations" {
  assert_eq(
    @json.parse(range_report(mixed_range)),
    (
      {
        "counts": {
          "gained": "16",
          "lost": "0",
          "sameVerdict": "0",
          "unknown": "16",
        },
        "cells": [
          { "kind": "gained", "count": "16" },
          { "kind": "unknown", "count": "16" },
        ],
        "firstGained": { "index": 0, "steps": 2 },
        "firstLost": Json::null(),
        "pathChanged": [],
        "matrix": Json::null(),
      } : Json),
  )
}

///|
test "M18 checks original JSON tokens, bounds, model, packet, path and verdict" {
  for
    (before, after) in [
      (
        "\"firstDifference\":0", "\"firstDifference\":0,\"\\u0066irstDifference\":0",
      ),
      ("\"column\":1", "\"column\":1.00000000000000001"),
      ("\"sourcePort\":0", "\"sourcePort\":-0"),
      ("\"stepsUsed\":3", "\"stepsUsed\":3e0"),
      ("[0,1]", "[1,0]"),
      ("[23,24]", "[24,24]"),
      ("[23,24]", "[22,23]"),
      ("[23,24]", "[23,25]"),
      ("198.51.100.3", "::1"),
      ("[21,24]", "[21,65536]"),
      ("\"leftUri\":\"L\"", "\"leftUri\":\"\""),
      ("\"inIface\":null", "\"inIface\":\"lan0\""),
      ("\"outIface\":\"wan0\"", "\"outIface\":\"bad name\""),
      ("\"sourcePort\":0", "\"sourcePort\":1"),
      ("\"kind\":\"accept\"", "\"kind\":\"drop\""),
      ("\"verdict\":\"DROP\"", "\"verdict\":\"REJECT\""),
      ("\"kind\":\"matched\"", "\"kind\":\"skipped\""),
      ("\"stopChain\":\"OUTPUT\"", "\"stopChain\":\"ACL\""),
      ("\"firstDifference\":0", "\"firstDifference\":1"),
      ("DIFFERENT", "UNKNOWN"),
      ("\"rightSteps\":0", "\"rightSteps\":1"),
      ("\"maxTotalSteps\":3", "\"maxTotalSteps\":4"),
      ("\"regionsUsed\":2", "\"regionsUsed\":1"),
      ("\"maxRegions\":2", "\"maxRegions\":1"),
      ("\"reason\":null", "\"reason\":null,\"extra\":0"),
    ] {
    let changed = mixed_range.replace_all(old=before, new=after)
    assert_true(
      @json.parse(range_report(changed)) is { "error": String(_), .. },
      msg=before,
    )
  }
}

///|
test "M18 pending instruction at both limits is charged to the single-packet limit" {
  let tied = mixed_range.replace_all(
    old="\"side\":\"right\",\"span\":null",
    new="\"side\":\"left\",\"span\":{\"line\":3,\"column\":1,\"length\":2}",
  )
  assert_true(@json.parse(range_report(tied)) is { "error": String(_), .. })
  let limit = tied.replace_all(old="stepBudget", new="stepLimit")
  assert_eq(range_report(limit), range_report(mixed_range))
  assert_eq(
    range_report(tied.replace_all(old="\"maxSteps\":1", new="\"maxSteps\":2")),
    range_report(mixed_range),
  )
}

///|
test "M18 unallocated tail retains its exact volume without consuming a slot" {
  let tail = mixed_range
    .replace_all(old="\"maxRegions\":2", new="\"maxRegions\":1")
    .replace_all(
      old="\"regionsUsed\":2,\"stepsUsed\":3",
      new="\"regionsUsed\":1,\"stepsUsed\":2",
    )
    .replace_all(
      old="\"leftSteps\":1,\"rightSteps\":0",
      new="\"leftSteps\":0,\"rightSteps\":0",
    )
    .replace_all(
      old="\"stepBudget\",\"side\":\"right\"",
      new="\"regionLimit\",\"side\":null",
    )
  assert_eq(range_report(tail), range_report(mixed_range))
}

///|
test "M18 exact 2^288 volume and unsupported domain checks" {
  let region : Json = {
    "src": ["::", "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    "dst": ["::", "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    "sport": [0, 65535],
    "dport": [0, 65535],
  }
  let report : Json = {
    "verdict": "UNKNOWN",
    "firstDifference": Json::null(),
    "model": {
      "family": "ipv6",
      "proto": "udp",
      "table": "filter",
      "chain": "FORWARD",
    },
    "leftUri": "a",
    "rightUri": "b",
    "region": region,
    "diagnostics": [],
    "budget": {
      "maxSteps": 5,
      "maxRegions": 0,
      "maxTotalSteps": 0,
      "stepsUsed": 0,
      "regionsUsed": 0,
    },
    "cells": [
      {
        "region": region,
        "leftSteps": 0,
        "rightSteps": 0,
        "left": Json::null(),
        "right": Json::null(),
        "reason": {
          "kind": "regionLimit",
          "side": Json::null(),
          "span": Json::null(),
        },
      },
    ],
  }
  assert_true(
    @json.parse(range_report(report.stringify()))
    is {
      "counts": {
        "unknown": "497323236409786642155382248146820840100456150797347717440463976893159497012533375533056",
        ..
      },
      "firstGained": Null,
      "firstLost": Null,
      "matrix": Null,
      ..
    },
  )
  let diagnostic =
    #|"diagnostics":[{"side":"right","sourceUri":"b","tableIndex":0,"span":{"line":3,"column":1,"length":2},"code":"interface","message":"supply outIface for outbound interface conditions"}]
  let missing = report
    .stringify()
    .replace_all(old="\"diagnostics\":[]", new=diagnostic)
    .replace_all(old="regionLimit", new="unsupported")
  assert_eq(range_report(missing), range_report(report.stringify()))
  let supplied = missing.replace_all(
    old="\"FORWARD\"",
    new="\"FORWARD\",\"outIface\":\"wan0\"",
  )
  assert_true(@json.parse(range_report(supplied)) is { "error": String(_), .. })
}

///|
test "M18 diagnostic-only input errors carry no coverage or verdict" {
  let only =
    #|{"diagnostics":[{"side":"left","sourceUri":"a","tableIndex":0,"span":null,"code":"missingChain","message":"missing FORWARD declaration"}]}
  assert_eq(@json.parse(range_report(only)), ({ "inputError": true } : Json))
  for bad in ["interface", "state", "unknown"] {
    assert_true(
      @json.parse(range_report(only.replace_all(old="missingChain", new=bad)))
      is { "error": String(_), .. },
    )
  }
}
