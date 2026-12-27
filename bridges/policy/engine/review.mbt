///|
/// Count each requirement once per category. A requirement can include all
/// three kinds of violations as well as an undecided part on the new side.
fn review_counts(
  requirements : String,
  before : String,
  after : String,
) -> Json raise PolicyError {
  let (requests, old, current, summary) = checked_reports(
    requirements, before, after,
  )
  let mut regressed = 0
  let mut existing = 0
  let mut previously_unknown = 0
  let mut undecided = 0
  let mut missing_table = 0
  let mut implicit_accept = 0
  for i, req in requests {
    let a = old[i]
    let b = current[i]
    let parts = violation_origins(
      req.network,
      a.violated,
      a.undecided,
      b.violated,
    )
    if !parts.regressed.is_empty() {
      regressed += 1
    }
    if !parts.existing.is_empty() {
      existing += 1
    }
    if !parts.previously_unknown.is_empty() {
      previously_unknown += 1
    }
    if !b.undecided.is_empty() {
      undecided += 1
    }
    if a.evidence.reasons.contains("missingTable") ||
      b.evidence.reasons.contains("missingTable") {
      missing_table += 1
    }
    if a.implicit_accept || b.implicit_accept {
      implicit_accept += 1
    }
  }
  {
    "summary": summary,
    "regressedChecks": regressed,
    "existingViolationChecks": existing,
    "previouslyUnknownChecks": previously_unknown,
    "undecidedChecks": undecided,
    "missingTableChecks": missing_table,
    "implicitDefaultAcceptChecks": implicit_accept,
  }
}

///|
/// Emit only aggregate counts derived from validated range reports.
#export_name("reviewSummary")
pub fn review_summary(
  requirements : String,
  beforeReport : String,
  afterReport : String,
) -> String {
  let result : Json = review_counts(requirements, beforeReport, afterReport) catch {
    Invalid(message) => { "error": Json::string(message) }
  }
  result.stringify()
}
