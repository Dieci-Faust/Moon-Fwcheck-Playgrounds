///|
#derive(@json.FromJson)
priv struct BatchProbe {
  src : String
  dst : String
  proto : String
  sport : Int32?
  dport : Int32?
  inIface : String?
  outIface : String?
  table : String?
  tableIndex : Int32?
  chain : String?
}

///|
/// Only on a syntax error, locate the first broken array item. The JSON
/// reader still decides validity. Ignore commas in strings and containers.
fn failed_item(raw : StringView) -> Int32 {
  guard raw.trim_start().strip_prefix("[") is Some(body) else { return 1 }
  let mut item = 1
  let mut start = 0
  let mut depth = 0
  let mut quoted = false
  let mut escaped = false
  for i, c in body.code_units() {
    if escaped {
      escaped = false
    } else if quoted && c == '\\' {
      escaped = true
    } else if c == '"' {
      quoted = !quoted
    } else if !quoted {
      match c {
        '{' | '[' => depth += 1
        '}' | ']' => depth -= 1
        ',' if depth == 0 => {
          ignore(@json.parse(body[start:i], reject_duplicate_keys=true)) catch {
            _ => return item
          }
          start = i + 1
          item += 1
        }
        _ => ()
      }
    }
  }
  item
}

///|
fn batch_items(packets : String) -> Array[Json] raise ReviewError {
  let limit = 256 * 1024
  guard packets.length() <= limit && @utf8.encode(packets).length() <= limit else {
    raise Rejected("查询文件不能超过 256 KiB，请分批导入")
  }
  let raw = packets.strip_prefix("\u{feff}").unwrap_or(packets[:])
  let input = @json.parse(
    raw,
    reject_duplicate_keys=true,
    preserve_number_repr=true,
  ) catch {
    _ =>
      raise Rejected(
        "第 \{failed_item(raw)} 项，请检查 JSON 格式或重复字段",
      )
  }
  match input {
    Object(_) => [input]
    Array(items) if 1 <= items.length() && items.length() <= 64 => items
    Array(_) =>
      raise Rejected(
        "每批需要 1 至 64 项查询，请检查数量或分批导入",
      )
    _ => raise Rejected("第 1 项，查询必须是 JSON 对象")
  }
}

///|
/// Match the public web bridge's name restrictions. Its invisible characters
/// include fillers and variation selectors, while private-use names are valid.
fn batch_name_char(c : Char) -> Bool {
  let n = c.to_int()
  if n is (0xE000..<=0xF8FF | 0xF0000..<=0xFFFFD | 0x100000..<=0x10FFFD) {
    return true
  }
  c.is_printable() &&
  !c.is_whitespace() &&
  c != ']' &&
  !(n
  is (0x034F
  | 0x115F
  | 0x1160
  | 0x17B4
  | 0x17B5
  | 0x2065
  | 0x2800
  | 0x3164
  | 0xFE00..<=0xFE0F
  | 0xFFA0
  | 0xFFF0..<=0xFFF8
  | 0xE0000..<=0xE01EF))
}

///|
fn batch_probe(
  item : Json,
  ipv6 : Bool,
) -> (BatchProbe, @fw.Packet) raise ReviewError {
  guard item is Object(fields) else {
    raise Rejected("查询必须是 JSON 对象")
  }
  for key, value in fields {
    match key {
      "sport" | "dport" | "tableIndex" => {
        // Preserve the number token so fractions cannot round to valid ports.
        guard value is Number(_, repr=Some(raw)) &&
          raw.iter().all(c => c.is_ascii_digit()) else {
          raise Rejected("\{key} 必须是非负十进制整数")
        }
      }
      "src" | "dst" | "proto" => ()
      "chain" | "table" | "inIface" | "outIface" => {
        guard value is String(name) &&
          !name.is_empty() &&
          !name.char_length_ge(129) &&
          name.iter().all(batch_name_char) else {
          raise Rejected("请检查表、链或接口名称")
        }
      }
      _ => raise Rejected("查询包含未知字段")
    }
  }
  let probe : BatchProbe = @json.from_json(item) catch {
    _ => raise Rejected("请检查 src、dst、proto 和字段类型")
  }
  guard @fw.IpAddr::parse(probe.src) is Some(src) &&
    @fw.IpAddr::parse(probe.dst) is Some(dst) &&
    (src is V6(_)) == ipv6 &&
    (dst is V6(_)) == ipv6 else {
    raise Rejected("源地址和目的地址必须与所选地址族一致")
  }
  guard @fw.Protocol::parse(probe.proto) is Some(proto) && proto != Any else {
    raise Rejected("请输入具体的协议名或协议号")
  }
  if proto.supports_ports() {
    guard probe.sport is Some(_) && probe.dport is Some(_) else {
      raise Rejected("TCP 和 UDP 必须同时提供 sport 和 dport")
    }
  } else if probe.sport is Some(_) || probe.dport is Some(_) {
    raise Rejected("仅 TCP 和 UDP 支持端口")
  }
  guard @fw.Packet::new(
      src,
      dst,
      proto,
      probe.sport.unwrap_or(0),
      probe.dport.unwrap_or(0),
      in_iface?=probe.inIface,
      out_iface?=probe.outIface,
    )
    is Some(packet) else {
    raise Rejected("请检查协议、地址族和 0 至 65535 的端口范围")
  }
  (probe, packet)
}

///|
fn batch_trace(
  policy : @fw.PolicyFile,
  item : Json,
) -> @fw.TraceResult raise ReviewError {
  let (probe, packet) = batch_probe(item, policy.is_ipv6)
  let table = probe.table.unwrap_or("filter")
  let chain = probe.chain.unwrap_or("INPUT")
  if probe.tableIndex is Some(i) {
    guard policy.tables.get(i) is Some(t) && t.name == table else {
      raise Rejected("所选规则表的序号与名称不匹配")
    }
    // The root API looks up the first table by name. Keep the selected
    // occurrence's original spans and restore the order for the next query.
    policy.tables.swap(i, 0)
    defer policy.tables.swap(i, 0)
    return @fw.trace_packet(policy, packet, table, chain)
  }
  @fw.trace_packet(policy, packet, table, chain)
}

///|
/// Parse a snapshot already validated by cmd/web with its single-BOM rule.
fn trace_policy(text : String, family : String) -> @fw.PolicyFile {
  let rules = text.strip_prefix("\u{feff}").unwrap_or(text[:]).to_owned()
  if family == "ipv6" {
    @fw.parse_iptables_v6(rules).policy
  } else {
    @fw.parse_iptables_v4(rules).policy
  }
}

///|
/// Like the published verifier, distinguish a synthesized chain declaration
/// from an explicit one by its shared rule span. -I can reorder those rules.
fn implicit_entry(table : @fw.Table?, name : String) -> Bool {
  table is Some(t) &&
  t.find_chain(name) is Some(chain) &&
  chain.rules.any(rule => rule.span == chain.span)
}

///|
/// Retain the selected table on both editor entry points. A single-query
/// web report needs a second parse only if it actually used default ACCEPT.
fn annotate_entry(
  trace : Json,
  item : Json,
  load : () -> @fw.PolicyFile,
) -> Unit raise ReviewError {
  guard trace is Object(fields) else { raise InvalidLocation }
  if item is { "tableIndex": index, .. } {
    fields["tableIndex"] = index
  }
  if trace
    is {
      "outcome": { "kind": "defaultPolicy", "verdict": "ACCEPT", .. },
      "table": String(name),
      "entryChain": String(chain),
      ..
    } {
    let policy = load()
    let table = match item {
      { "tableIndex": Number(index, ..), .. } =>
        policy.tables.get(index.to_int())
      _ => policy.find_table(name)
    }
    if implicit_entry(table, chain) {
      fields["implicitDefaultAccept"] = true
    }
  }
}

///|
fn checked_batch(
  text : String,
  family : String,
  packets : String,
) -> Json raise ReviewError {
  let items = batch_items(packets)
  // Apply the same document checks as Trace Packet once per snapshot.
  ignore(evaluate(text, family, ""))
  let policy = trace_policy(text, family)
  let traces = []
  let mut remaining = 30000
  for i, item in items {
    let trace = batch_trace(policy, item) catch {
      Rejected(msg) => raise Rejected("第 \{i + 1} 项，\{msg}")
      InvalidLocation => raise InvalidLocation
    }
    remaining -= trace.steps.length()
    guard remaining >= 0 else {
      raise Rejected(
        "第 \{i + 1} 项使整批超过 30000 个执行步骤，请分批追踪",
      )
    }
    traces.push(trace)
  }
  let report = @json.parse(@fw.render_report(Json, traces~)) catch {
    _ => raise InvalidLocation
  }
  guard annotate(text, { "report": report }) is { "traces": Array(result), .. } &&
    result.length() == items.length() else {
    raise InvalidLocation
  }
  for i, item in items {
    annotate_entry(result[i], item, () => policy)
  }
  { "traces": Json::array(result) }
}

///|
/// Return the entire ordered batch, including duplicate and undecided traces.
#export_name("traceBatch")
pub fn trace_batch(text : String, family : String, packets : String) -> String {
  let result : Json = checked_batch(text, family, packets) catch {
    Rejected(message) => { "error": Json::string(message) }
    InvalidLocation => { "error": "追踪结果与当前文档坐标不一致" }
  }
  result.stringify()
}
