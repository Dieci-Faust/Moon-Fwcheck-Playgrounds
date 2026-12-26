///|
fn sample_run(side : String) -> Json {
  let point : Json = {
    "physicalLocation": {
      "artifactLocation": { "uri": "fixture.v4" },
      "region": { "startLine": 6 },
    },
  }
  {
    "tool": { "driver": { "name": "example", "rules": [{ "id": "TRACE001" }] } },
    "properties": { "side": Json::string(side) },
    "results": [
      {
        "ruleId": "TRACE001",
        "ruleIndex": 0,
        "message": { "text": "synthetic trace" },
        "locations": [point],
        "relatedLocations": [point],
        "codeFlows": [
          { "threadFlows": [{ "locations": [{ "location": point }] }] },
        ],
        "properties": { "packetIndex": 0, "firstDifference": null },
      },
    ],
  }
}

///|
fn log_text(runs : Array[Json]) -> String {
  let log : Json = { "version": "2.1.0", "runs": Json::array(runs) }
  log.stringify()
}

///|
fn reject(reports : Array[String], number : Int32, code : String) -> Unit raise {
  try merge(reports) catch {
    Invalid(actual, reason) => {
      assert_eq(actual, number)
      assert_eq(reason, code)
    }
  } noraise {
    _ => fail("expected rejection \{code}")
  }
}

///|
test "retain complete runs in order even for repeated reports and identical paths" {
  let left = sample_run("left")
  let right = sample_run("right")
  let pair = log_text([left, right])
  let output = merge([pair, log_text([right]), pair])
  assert_eq(
    @json.parse(output),
    @json.parse(log_text([left, right, right, left, right])),
  )
}

///|
test "omitting codeFlows passes the schema but changes the evidence" {
  let run = sample_run("left")
  let original = log_text([run])
  guard run is { "results": [Object(result)], .. } else { fail("no result") }
  result.remove("codeFlows")
  let reduced = log_text([run])
  let full = @json.parse(merge([original]))
  let partial = @json.parse(merge([reduced]))
  assert_true(full == @json.parse(original))
  assert_true(partial == @json.parse(reduced))
  assert_true(full != partial)
  assert_false(verify([original], reduced))
}

///|
test "the original number tokens survive beyond double precision" {
  let report =
    #|{"version":"2.1.0","runs":[{"tool":{"driver":{"name":"test"}},"properties":{"id":9007199254740993,"rate":1.250e-2,"offset":-0}}]}
  let output = merge([report])
  assert_true(output.contains("\"id\":9007199254740993"))
  assert_true(output.contains("\"rate\":1.250e-2"))
  assert_true(output.contains("\"offset\":-0"))
  assert_true(verify([report], output))
  assert_false(
    verify(
      [report],
      output.replace_all(old="9007199254740993", new="9007199254740992"),
    ),
  )
  assert_false(
    verify([report], output.replace_all(old="1.250e-2", new="0.0125")),
  )
}

///|
test "verification ignores formatting and object key order, but not run order" {
  let a = sample_run("left")
  let b = sample_run("right")
  let swapped_keys : Json = { "runs": [a, b], "version": "2.1.0" }
  let reports = [log_text([a]), log_text([b])]
  assert_true(verify(reports, swapped_keys.stringify(indent=2)))
  assert_false(verify(reports, log_text([b, a])))
  assert_false(verify(reports, log_text([a, a])))
  assert_false(verify(reports, log_text([a])))
  let damaged = log_text([a, b]).replace_all(
    old="\"packetIndex\":0",
    new="\"packetIndex\":7",
  )
  assert_false(verify(reports, damaged))
}

///|
test "an optional common URI survives independently of input order" {
  let plain = log_text([sample_run("left")])
  let named =
    #|{"$schema":"https://example.invalid/sarif","version":"2.1.0","runs":[{"tool":{"driver":{"name":"test"}}}]}
  for inputs in [[named, plain], [plain, named, named]] {
    assert_true(
      @json.parse(merge(inputs))
      is { "$schema": "https://example.invalid/sarif", .. },
    )
  }
  let other = named.replace_all(old="/sarif", new="/other")
  reject([plain, named, other], 3, "conflicting_schema")
  reject([named.replace_all(old="https://", new="")], 1, "invalid_sarif")
  reject(["{\"version\":\"2.1.0\",\"$schema\":42}"], 1, "invalid_schema_uri")
}

///|
test "invalid location or missing tool fails even with an alternate schema URI" {
  let good = log_text([sample_run("left")])
  let bad = good.replace_all(old="\"startLine\":6", new="\"startLine\":0")
  reject([good, bad], 2, "invalid_sarif")
  let missing =
    #|{"$schema":"https://example.invalid/permissive","version":"2.1.0","runs":[{}]}
  reject([missing], 1, "invalid_sarif")
}

///|
test "reject invalid versions, absent or empty runs and non-object roots" {
  reject(["null"], 1, "invalid_sarif")
  reject(["{}"], 1, "invalid_version")
  reject(["{\"version\":\"2.0.0\"}"], 1, "invalid_version")
  reject(["{\"version\":\"2.1.0\"}"], 1, "invalid_runs")
  reject(["{\"version\":\"2.1.0\",\"runs\":null}"], 1, "invalid_runs")
  reject([log_text([])], 1, "invalid_runs")
}

///|
test "fail closed on unmerged root metadata and external property references" {
  for key in ["properties", "inlineExternalProperties", "extra"] {
    reject(["{\"\{key}\":[]}"], 1, "unsupported_root_fields")
  }
  let run = sample_run("right")
  guard run is Object(fields) else { fail("no run") }
  fields["externalPropertyFileReferences"] = Json::empty_object()
  reject([log_text([sample_run("left"), run])], 1, "external_properties")
}

///|
test "detect duplicate decoded keys and syntax errors without printing input" {
  let duplicate =
    #|{"version":"2.1.0","runs":[{"tool":{"driver":{"name":"secret","\u006eame":"shadow"}}}]}
  let good = log_text([sample_run("right")])
  reject([good, duplicate], 2, "invalid_json")
  reject([good + " broken"], 1, "invalid_json")
  assert_eq(
    Show::to_string(Invalid(2, "invalid_json")),
    "report 2: invalid_json",
  )
}

///|
test "nesting includes containers but not quoted delimiters and escapes" {
  let quoted = Json::string("\\\"{" + "[".repeat(140) + "\\").stringify()
  let prefix =
    #|{"version":"2.1.0","runs":[{"tool":{"driver":{"name":"example"}},"properties":{"x":
  let nested = fn(n) {
    prefix + "[".repeat(n) + quoted + "]".repeat(n) + "}}]}"
  }
  assert_eq(@json.parse(merge([nested(124)])), @json.parse(nested(124)))
  reject([nested(125)], 1, "invalid_json")
}

///|
test "enforce both report and cumulative run limits at their boundaries" {
  let run : Json = { "tool": { "driver": { "name": "sample" } } }
  let four = log_text(Array::make(4, run))
  let output = merge(Array::make(16, four))
  assert_eq(@json.parse(output), @json.parse(log_text(Array::make(64, run))))
  reject([], 0, "invalid_report_count")
  reject(Array::make(17, log_text([run])), 0, "invalid_report_count")
  reject([log_text(Array::make(65, run))], 1, "too_many_runs")
  reject([log_text(Array::make(64, run)), log_text([run])], 2, "too_many_runs")
}
