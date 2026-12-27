///|
priv struct VerdictSets {
  accepted : @ip.IpSet
  dropped : @ip.IpSet
  rejected : @ip.IpSet
  implicit : @ip.IpSet
}

///|
/// A fragment can have both explicit hits and a synthesized default ACCEPT.
/// Only addresses that actually reached that default depend on the assumption.
fn Coverage::verdicts(self : Coverage) -> VerdictSets {
  let actual = self.evidence
  let rules = @ip.IpSet::from_ranges(actual.rule_accept)
  let defaults = @ip.IpSet::from_ranges(actual.default_accept)
  {
    accepted: if self.implicit_accept {
      rules
    } else {
      rules.union(defaults)
    },
    dropped: @ip.IpSet::from_ranges(actual.drop),
    rejected: @ip.IpSet::from_ranges(actual.reject),
    implicit: if self.implicit_accept {
      defaults
    } else {
      @ip.IpSet::empty()
    },
  }
}

///|
/// Intersect inclusive ranges to align both partitions without enumerating
/// addresses. Neither an unknown nor an assumed decision is a confirmed hit.
fn access_changes(index : Int32, before : Coverage, after : Coverage) -> Json {
  let a = before.verdicts()
  let b = after.verdicts()
  let granted = a.dropped.union(a.rejected).intersection(b.accepted)
  let revoked = a.accepted.intersection(b.dropped.union(b.rejected))
  let changed_denial = a.dropped
    .intersection(b.rejected)
    .union(a.rejected.intersection(b.dropped))
  {
    "index": index,
    "granted": cidrs(granted),
    "revoked": cidrs(revoked),
    "changedDenial": cidrs(changed_denial),
    "beforeImplicit": cidrs(a.implicit),
    "afterImplicit": cidrs(b.implicit),
  }
}
