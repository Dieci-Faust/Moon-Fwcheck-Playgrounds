///|
/// Report numbers start at one. Zero identifies a batch or output error.
/// The code is fixed so callers can display it without disclosing input data.
pub(all) suberror MergeError {
  Invalid(Int32, String)
}

///|
pub impl Show for MergeError with fn output(self, logger) {
  match self {
    Invalid(0, code) => logger <+ "batch: \{code}"
    Invalid(number, code) => logger <+ "report \{number}: \{code}"
  }
}

///|
/// The core parser switches to an explicit stack at its recursion threshold.
/// Bound nested containers before allocating the tree or invoking the schema.
fn check_depth(text : String, number : Int32) -> Unit raise MergeError {
  let mut depth = 0
  let mut quoted = false
  let mut escaped = false
  for c in text {
    if escaped {
      escaped = false
    } else if quoted && c == '\\' {
      escaped = true
    } else if c == '"' {
      quoted = !quoted
    } else if !quoted {
      match c {
        '[' | '{' => {
          depth += 1
          guard depth <= 128 else { raise Invalid(number, "invalid_json") }
        }
        ']' | '}' => depth -= 1
        _ => ()
      }
    }
  }
}

///|
fn parse_report(text : String, number : Int32) -> Json raise MergeError {
  check_depth(text, number)
  @json.parse(text, reject_duplicate_keys=true, preserve_number_repr=true) catch {
    _ => raise Invalid(number, "invalid_json")
  }
}

///|
/// Always resolve references within the bundled OASIS schema. An input
/// report's $schema is metadata and is never used to load a validator.
fn offline_validator() -> @jsonschema.Validator raise MergeError {
  let draft = @jsonschema.draft7_validator
  draft.new(@json.parse(schema_text), format_checker=draft.format_checker) catch {
    _ => raise Invalid(0, "internal_schema_error")
  }
}

///|
fn validate(
  validator : @jsonschema.Validator,
  report : Json,
  number : Int32,
) -> Unit raise MergeError {
  let valid = validator.is_valid(report) catch {
    _ => raise Invalid(number, "invalid_sarif")
  }
  guard valid else { raise Invalid(number, "invalid_sarif") }
}

///|
/// Reject metadata that would need an explicit reconciliation or reference policy.
fn collect(
  reports : Array[String],
  validator : @jsonschema.Validator,
) -> Json raise MergeError {
  guard 1 <= reports.length() && reports.length() <= 16 else {
    raise Invalid(0, "invalid_report_count")
  }
  let runs : Array[Json] = []
  let mut uri : String? = None
  for index, text in reports {
    let number = index + 1
    let report = parse_report(text, number)
    guard report is Object(fields) else {
      raise Invalid(number, "invalid_sarif")
    }
    for key in fields.keys() {
      guard key is ("version" | "runs" | "$schema") else {
        raise Invalid(number, "unsupported_root_fields")
      }
    }
    guard fields.get("version") is Some(String("2.1.0")) else {
      raise Invalid(number, "invalid_version")
    }
    if fields.get("$schema") is Some(value) {
      guard value is String(current) else {
        raise Invalid(number, "invalid_schema_uri")
      }
      if uri is Some(previous) && previous != current {
        raise Invalid(number, "conflicting_schema")
      }
      uri = Some(current)
    }
    guard fields.get("runs") is Some(Array(items)) && !items.is_empty() else {
      raise Invalid(number, "invalid_runs")
    }
    guard items.length() <= 64 - runs.length() else {
      raise Invalid(number, "too_many_runs")
    }
    for run in items {
      if run is { "externalPropertyFileReferences": _, .. } {
        raise Invalid(number, "external_properties")
      }
    }
    validate(validator, report, number)
    runs.append(items)
  }
  let result : Map[String, Json] = Map([])
  if uri is Some(value) {
    result["$schema"] = Json::string(value)
  }
  result["version"] = "2.1.0"
  result["runs"] = Json::array(runs)
  Json::object(result)
}

///|
/// Json's built-in equality compares numbers as Double. Compare their
/// original tokens instead so large identifiers and exact decimals survive.
fn same_evidence(a : Json, b : Json) -> Bool {
  match (a, b) {
    (Number(_, repr=x), Number(_, repr=y)) => x == y
    (Object(left), Object(right)) => {
      guard left.length() == right.length() else { return false }
      for key, value in left {
        guard right.get(key) is Some(other) && same_evidence(value, other) else {
          return false
        }
      }
      true
    }
    (Array(left), Array(right)) => {
      guard left.length() == right.length() else { return false }
      for i, item in left {
        guard same_evidence(item, right[i]) else { return false }
      }
      true
    }
    _ => a == b
  }
}

///|
/// Concatenate complete runs from 1–16 self-contained SARIF 2.1.0 reports.
/// Retain duplicates, input order and the optional common schema URI.
pub fn merge(reports : Array[String]) -> String raise MergeError {
  let validator = offline_validator()
  let merged = collect(reports, validator)
  let output = merged.stringify()
  let round_trip = parse_report(output, 0)
  guard same_evidence(round_trip, merged) else {
    raise Invalid(0, "invalid_output")
  }
  validate(validator, round_trip, 0)
  output
}

///|
/// Check a saved result against its inputs, ignoring whitespace and object key order.
pub fn verify(
  reports : Array[String],
  candidate : String,
) -> Bool raise MergeError {
  let validator = offline_validator()
  let expected = collect(reports, validator)
  let actual = parse_report(candidate, 0)
  validate(validator, actual, 0)
  same_evidence(expected, actual)
}
