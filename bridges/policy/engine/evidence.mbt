///|
/// Collected independently for each requirement and each policy.
priv struct Notes {
  reasons : Array[String]
  mut default_accept : Bool
}

///|
fn Notes::remember(self : Notes, reason : String) -> Unit {
  if !self.reasons.contains(reason) {
    self.reasons.push(reason)
  }
}

///|
/// Validate the original number tokens before a JS reader can round them.
/// A 256 KiB snapshot can end with an empty span one past the last character.
fn check_span(value : Json) -> Unit raise PolicyError {
  let limit = 256 * 1024
  guard value is { "line": line, "column": column, "length": length, .. } &&
    integer(line, limit + 1) > 0 &&
    integer(column, limit + 1) > 0 else {
    raise Invalid("追踪位置的行列须从 1 开始")
  }
  ignore(integer(length, limit))
}

///|
/// The range verifier probes the first address of each inclusive interval.
/// Keep the original trace in the report and identify it by its region index.
fn check_trace(
  trace : Json,
  packet : @fw.Packet,
  actual : Json,
  has_table : Bool,
  notes : Notes,
) -> Unit raise PolicyError {
  if trace is Null {
    raise Invalid(
      "验证预算耗尽，部分区域没有追踪，请拆分要求或缩小范围",
    )
  }
  guard trace
    is {
      "table": "filter",
      "entryChain": "INPUT",
      "packet": {
        "sourceIp": String(src),
        "destinationIp": String(dst),
        "protocol": "tcp",
        "sourcePort": sport,
        "destinationPort": dport,
        "inIface": Null,
        "outIface": Null,
        ..
      },
      "steps": Array(steps),
      "stopChain": String(_),
      "stopSpan": stop,
      "outcome": Object(outcome),
      ..
    } &&
    steps.length() <= 10000 &&
    src == packet.src_ip.to_string() &&
    dst == packet.dst_ip.to_string() &&
    integer(sport, 65535) == packet.src_port &&
    integer(dport, 65535) == packet.dst_port &&
    outcome.get("kind") is Some(String(kind)) &&
    outcome.get("message") is Some(String(message)) &&
    !message.is_empty() else {
    raise Invalid("追踪与区域代表包不一致")
  }
  guard (kind == "missingTable") == !has_table && (stop is Null) == !has_table else {
    raise Invalid("追踪停止位置与所选表不一致")
  }
  if has_table {
    check_span(stop)
  }
  for step in steps {
    guard step is { "span": span, .. } else {
      raise Invalid("追踪步骤缺少位置")
    }
    check_span(span)
  }
  match kind {
    "ruleVerdict" | "defaultPolicy" => {
      guard actual is String(verdict) &&
        verdict is ("ACCEPT" | "DROP" | "REJECT") &&
        outcome.get("verdict") == Some(actual) &&
        !steps.is_empty() else {
        raise Invalid("实际裁决与追踪不一致")
      }
      if kind == "ruleVerdict" {
        guard steps.last()
          is Some(
            {
              "span": span,
              "event": {
                "kind": "matched",
                "action": { "kind": String(action), .. },
                ..
              },
              ..
            },
          ) &&
          span == stop &&
          action == verdict.to_lower() else {
          raise Invalid("最终规则与裁决不一致")
        }
      } else if verdict == "REJECT" {
        raise Invalid("默认策略不能为 REJECT")
      } else if verdict == "ACCEPT" {
        notes.default_accept = true
      }
    }
    "uncertainMatch"
    | "missingTable"
    | "missingEntryChain"
    | "noDefaultPolicy"
    | "incompletePolicy"
    | "missingTarget"
    | "invalidTarget"
    | "unmodeledTarget"
    | "loop"
    | "stepLimit" => {
      guard actual is Null && outcome.get("verdict") is None else {
        raise Invalid("未裁决的追踪不能带有确定裁决")
      }
      if kind == "uncertainMatch" {
        guard steps.last()
          is Some(
            {
              "event": { "kind": "uncertain", "reasons": Array(reasons), .. },
              ..
            },
          ) &&
          !reasons.is_empty() else {
          raise Invalid("未裁决的追踪缺少原因")
        }
        for reason in reasons {
          guard reason is { "kind": String(code), .. } &&
            code
            is ("missingInputInterface"
            | "missingOutputInterface"
            | "unmodeledMatch") else {
            raise Invalid("无法识别未裁决的匹配原因")
          }
          notes.remember(code)
        }
      } else {
        notes.remember(kind)
      }
    }
    _ => raise Invalid("无法识别追踪结果")
  }
}

///|
fn region(
  item : Json,
  req : Requirement,
  has_table : Bool,
  notes : Notes,
) -> (@ip.Interval, String, @fw.Packet) raise PolicyError {
  guard item
    is {
      "src": [String(lo), String(hi)],
      "dst": [String(a), String(b)],
      "sport": [s1, s2],
      "dport": [d1, d2],
      "status": String(status),
      "actual": actual,
      "trace": trace,
      ..
    } &&
    a == req.dst.to_string() &&
    b == a &&
    integer(s1, 65535) == req.sport &&
    integer(s2, 65535) == req.sport &&
    integer(d1, 65535) == req.dport &&
    integer(d2, 65535) == req.dport else {
    raise Invalid("区域与要求的目的地址或端口不一致")
  }
  let bounds = @ip.Interval::new(@ip.Address::parse(lo), @ip.Address::parse(hi)) catch {
    _ => raise Invalid("区域源地址区间无效")
  }
  let packet = req.packet(lo)
  check_trace(trace, packet, actual, has_table, notes)
  let expected = match actual {
    Null => "undecided"
    String(v) if v == req.expect || (req.expect == "NO_ACCEPT" && v != "ACCEPT") =>
      "satisfied"
    _ => "violated"
  }
  guard status == expected else {
    raise Invalid("区域状态与预期裁决不一致")
  }
  (bounds, status, packet)
}
