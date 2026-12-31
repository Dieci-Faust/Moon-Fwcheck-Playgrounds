///|
// Compare all fields of a step independently of JSON object key order.
// RangeModel::trace checks the exact shape and control flow on every use.
fn check_step_table(table : Array[Json]) -> Unit raise ReviewError {
  let seen = Map([])
  for step in table {
    guard step
      is {
        "chain": String(chain),
        "span": {
          "line": Number(line, ..),
          "column": Number(column, ..),
          "length": Number(length, ..),
          ..
        } as span,
        "event": { "kind": String(kind), .. } as event,
        ..
      } &&
      range_span(span) else {
      raise Rejected("紧凑报告的步骤表无效")
    }
    let (action, target) = match event {
      { "action": { "kind": String(a), "target": String(t), .. }, .. } => (a, t)
      { "action": { "kind": String(a), .. }, .. } => (a, "")
      _ => ("", "")
    }
    let key = (
      chain,
      line.to_int(),
      column.to_int(),
      length.to_int(),
      kind,
      action,
      target,
    )
    guard !seen.contains(key) else {
      raise Rejected("紧凑报告包含重复步骤表项")
    }
    seen[key] = ()
  }
}

///|
// Resolve v1 references in the private parsed tree, sharing each step object.
// Never stringify an expanded document. The source bytes stay unchanged for
// snapshot checks, and inline / compact paths share the same evidence checks.
fn resolve_range_steps(
  value : Json,
  cells : Array[Json],
  limit : Int32,
) -> Unit raise ReviewError {
  let tables = range_fields(value, ["left", "right"])
  let mut remaining = limit
  for tag, side in ["left", "right"] {
    guard tables[side] is Array(table) && table.length() <= remaining else {
      raise Rejected("紧凑报告的步骤表无效或超过步数预算")
    }
    check_step_table(table)
    let mut next = 0
    for i, cell in cells {
      guard cell is Object(fields) && fields.get(side) is Some(path) else {
        raise Rejected("紧凑报告缺少格 \{i} 的追踪字段")
      }
      if path is Null {
        continue
      }
      guard path is Object(trace) &&
        !trace.contains("steps") &&
        trace.remove_and_get("stepRefs") is Some(Array(refs)) &&
        !refs.is_empty() &&
        refs.length() <= remaining else {
        raise Rejected("格 \{i} 的步骤引用缺失、混用或超过预算")
      }
      remaining -= refs.length()
      let steps = []
      for item in refs {
        let id = range_int(item, 2 * table.length() - 1)
        let index = id / 2
        guard id % 2 == tag && index <= next else {
          raise Rejected(
            "格 \{i} 的步骤引用跨侧或首次出现顺序错误",
          )
        }
        if index == next {
          next += 1
        }
        steps.push(table[index])
      }
      trace["steps"] = Json::array(steps)
    }
    guard next == table.length() else {
      raise Rejected("紧凑报告有未使用的步骤表项")
    }
  }
}
