///|
priv struct RangeModel {
  ipv6 : Bool
  proto : Json
  chain : String
  input : Json
  output : Json
  ctstate : Json
}

///|
fn range_name(value : Json) -> Bool {
  value is String(name) &&
  !name.is_empty() &&
  !name.char_length_ge(129) &&
  name.iter().all(c => c == ']' || batch_name_char(c))
}

///|
fn RangeModel::parse(value : Json) -> RangeModel raise ReviewError {
  guard value is Object(fields) &&
    value
    is {
      "family": "ipv4"
      | "ipv6",
      "proto": "tcp"
      | "udp",
      "table": "filter",
      "chain": String(chain),
      ..
    } &&
    chain is ("INPUT" | "OUTPUT" | "FORWARD") else {
    raise Rejected("请检查地址族、协议及 filter 入口链")
  }
  for key, v in fields {
    match key {
      "family" | "proto" | "table" | "chain" => ()
      "inIface" if chain != "OUTPUT" && range_name(v) => ()
      "outIface" if chain != "INPUT" && range_name(v) => ()
      "ctstate" if v is ("NEW" | "ESTABLISHED" | "RELATED") => ()
      "ctstate" =>
        raise Rejected("ctstate 必须是 NEW、ESTABLISHED 或 RELATED")
      _ => raise Rejected("模型字段、网卡名称或方向无效")
    }
  }
  {
    ipv6: fields["family"] is "ipv6",
    proto: fields["proto"],
    chain,
    input: fields.get("inIface").unwrap_or(Json::null()),
    output: fields.get("outIface").unwrap_or(Json::null()),
    ctstate: fields.get("ctstate").unwrap_or(Json::null()),
  }
}

///|
// Check the shape and the M18 input limits only. There is no source
// snapshot in this format from which to construct an editor selection.
fn range_span(value : Json, diagnostic~ : Bool = false) -> Bool {
  value is Object(fields) &&
  fields.length() == 3 &&
  value
  is {
    "line": Number(line, ..),
    "column": Number(col, ..),
    "length": Number(len, ..),
    ..
  } &&
  line >= 1 &&
  line <= 20000 &&
  col >= 1 &&
  len >= (if diagnostic { 0.0 } else { 1.0 }) &&
  col + len <= 10239
}

///|
fn range_diagnostics(
  items : Array[Json],
  sources : (String, String, RangeModel)?,
) -> Unit raise ReviewError {
  let mut saw_right = false
  for item in items {
    let fields = range_fields(item, [
      "side", "sourceUri", "tableIndex", "span", "code", "message",
    ])
    guard fields["side"] is ("left" | "right") &&
      fields["sourceUri"] is String(uri) &&
      !uri.is_empty() &&
      fields["code"] is String(code) &&
      fields["message"] is String(message) &&
      !message.is_empty() &&
      (fields["span"] is Null || range_span(fields["span"], diagnostic=true)) else {
      raise Rejected("诊断字段或源位置无效")
    }
    guard !saw_right || fields["side"] is "right" else {
      raise Rejected("诊断应按左侧、右侧排列")
    }
    saw_right = fields["side"] is "right"
    if !(fields["tableIndex"] is Null) {
      ignore(range_int(fields["tableIndex"], 19999))
    }
    match sources {
      Some((left, right, model)) => {
        guard uri == (if fields["side"] is "left" { left } else { right }) &&
          !(fields["tableIndex"] is Null) &&
          range_span(fields["span"]) &&
          code
          is ("table"
          | "chain"
          | "action"
          | "interface"
          | "state"
          | "unmodeled"
          | "negation"
          | "protocol") else {
          raise Rejected("未支持条件的诊断与来源不符")
        }
        if code == "interface" {
          let valid = match message {
            "supply inIface for inbound interface conditions" =>
              model.chain != "OUTPUT" && model.input is Null
            "supply outIface for outbound interface conditions" =>
              model.chain != "INPUT" && model.output is Null
            _ => true
          }
          guard valid else {
            raise Rejected("缺少网卡的诊断与模型不一致")
          }
        }
        if message == "supply ctstate for conntrack state conditions" {
          guard code == "state" && model.ctstate is Null else {
            raise Rejected("缺少 ctstate 的诊断与模型不一致")
          }
        }
      }
      None => {
        guard code
          is ("PARSE001"
          | "PARSE002"
          | "PARSE003"
          | "PARSE004"
          | "PARSE005"
          | "PARSE006"
          | "size"
          | "encoding"
          | "input"
          | "incomplete"
          | "nameTooLong"
          | "invalidName"
          | "missingSeparator"
          | "missingFilter"
          | "implicitFilter"
          | "missingInput"
          | "missingChain"
          | "missingDefault"
          | "selection") else {
          raise Rejected("只有诊断的报告必须包含策略输入错误")
        }
      }
    }
  }
}

///|
fn RangeModel::check_packet(
  self : RangeModel,
  value : Json,
  box : RangeBox,
) -> Unit raise ReviewError {
  // M19 omits ctstate on both model and packets when unspecified. Unlike
  // the interface fields, an explicit null is not a valid packet field.
  let names = [
    "sourceIp", "destinationIp", "sourcePort", "destinationPort", "protocol", "inIface",
    "outIface",
  ]
  if !(self.ctstate is Null) {
    names.push("ctstate")
  }
  let p = range_fields(value, names)
  guard p["protocol"] == self.proto &&
    p["inIface"] == self.input &&
    p["outIface"] == self.output &&
    p.get("ctstate").unwrap_or(Json::null()) == self.ctstate &&
    range_addr(p["sourceIp"], self.ipv6) == box.axes[0].0 &&
    range_addr(p["destinationIp"], self.ipv6) == box.axes[1].0 &&
    range_int(p["sourcePort"], 65535) == box.axes[2].0.to_int() &&
    range_int(p["destinationPort"], 65535) == box.axes[3].0.to_int() else {
    raise Rejected("代表包与模型或四轴下界不一致")
  }
}

///|
// Only follow transitions asserted by the report. No rule matching, source
// lookup or inference of unrecorded steps is possible from these events.
fn range_event(event : Json) -> (String, String) raise ReviewError {
  if event == ({ "kind": "endOfChain" } : Json) {
    return ("end", "")
  }
  guard event is Object(e) &&
    e.length() == 2 &&
    event is { "kind": "skipped" | "matched", "action": Object(a), .. } &&
    a.get("kind") is Some(String(kind)) else {
    raise Rejected("追踪事件无效")
  }
  let target = match kind {
    "jump" | "goto" if a.length() == 2 &&
      a.get("target") is Some(String(name) as target) &&
      range_name(target) &&
      !@fw.is_builtin_chain_in_table("filter", name) => name
    "accept" | "drop" | "return" if a.length() == 1 => ""
    _ => raise Rejected("追踪动作或目标链无效")
  }
  if e["kind"] is "skipped" {
    ("skip", "")
  } else {
    (kind, target)
  }
}

///|
fn RangeModel::trace(
  self : RangeModel,
  value : Json,
  box : RangeBox,
  count : Int32,
) -> String raise ReviewError {
  let trace = range_fields(value, [
    "table", "entryChain", "packet", "outcome", "stopChain", "stopSpan", "steps",
  ])
  guard trace["table"] is "filter" &&
    trace["entryChain"] == Json::string(self.chain) &&
    trace["steps"] is Array(steps) &&
    count > 0 &&
    count == steps.length() &&
    trace["stopChain"] is String(stop) &&
    range_span(trace["stopSpan"]) else {
    raise Rejected("追踪入口、步数或停止位置无效")
  }
  self.check_packet(trace["packet"], box)
  let outcome = range_fields(trace["outcome"], ["kind", "message", "verdict"])
  guard outcome["verdict"] is String(verdict) && verdict is ("ACCEPT" | "DROP") else {
    raise Rejected("完整格缺少 ACCEPT 或 DROP 裁决")
  }
  let callers = []
  let mut chain = self.chain
  for i, step in steps {
    let s = range_fields(step, ["chain", "span", "event"])
    guard s["chain"] == Json::string(chain) && range_span(s["span"]) else {
      raise Rejected("步骤的链名或位置无效")
    }
    let (kind, target) = range_event(s["event"])
    let last = i + 1 == count
    match kind {
      "skip" => ()
      "jump" | "goto" => {
        if kind == "jump" {
          callers.push(chain)
        }
        chain = target
      }
      "accept" | "drop" => {
        guard last &&
          chain == stop &&
          s["span"] == trace["stopSpan"] &&
          outcome["kind"] is "ruleVerdict" &&
          verdict == kind.to_upper() &&
          outcome["message"] == Json::string(verdict) else {
          raise Rejected("命中动作与停止位置或裁决不符")
        }
        return verdict
      }
      // Both explicit RETURN and the end of a chain can resume a caller.
      // With no caller, the entry's declaration supplies the default,
      // even if the last event was in a user chain reached with goto.
      _ =>
        match callers.pop() {
          Some(caller) => chain = caller
          None => {
            guard last &&
              stop == self.chain &&
              outcome["kind"] is "defaultPolicy" &&
              outcome["message"] == Json::string("default policy \{verdict}") &&
              (
                kind != "end" ||
                chain != self.chain ||
                s["span"] == trace["stopSpan"]
              ) else {
              raise Rejected("默认策略与停止位置或裁决不符")
            }
            return verdict
          }
        }
    }
  }
  raise Rejected("完整格的追踪未到达停止动作")
}
