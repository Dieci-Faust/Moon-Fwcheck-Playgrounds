///|
#derive(@json.FromJson)
priv struct Span {
  line : Int32
  column : Int32
  length : Int32
}

///|
priv struct Document {
  lines : @coordinates.Lines
  bom : Bool
}

///|
priv suberror ReviewError {
  Rejected(String)
  InvalidLocation
}

///|
/// cmd/web removes one leading BOM. VS Code usually consumes it when
/// decoding a file, but the editor buffer can also contain a literal BOM.
fn Document::attach(
  self : Document,
  item : Json,
  source : String,
  destination : String,
  optional~ : Bool = false,
) -> Unit raise ReviewError {
  guard item is Object(fields) else { raise InvalidLocation }
  guard fields.get(source) is Some(value) && value != Json::null() else {
    if optional {
      return
    }
    raise InvalidLocation
  }
  let span : Span = @json.from_json(value) catch { _ => raise InvalidLocation }
  guard span.column > 0 else { raise InvalidLocation }
  let skip = if self.bom && span.line == 1 { 1 } else { 0 }
  let raw = @fw.SourceSpan::new(span.line, span.column + skip, span.length)
  guard self.lines.locate(raw) is Some(position) else { raise InvalidLocation }
  fields[destination] = ToJson::to_json(position)
}

///|
/// Retain the original code-point spans alongside half-open editor ranges.
fn annotate(text : String, output : Json) -> Json raise ReviewError {
  if output is { "error": String(message), .. } {
    raise Rejected(message)
  }
  guard output is { "report": report, .. } &&
    report
    is {
      "parseDiagnostics": Array(parse),
      "diagnostics": Array(findings),
      "traces": Array(traces),
      ..
    } else {
    raise InvalidLocation
  }
  let doc : Document = {
    lines: @coordinates.index(text),
    bom: text.has_prefix("\u{feff}"),
  }
  for item in parse {
    doc.attach(item, "span", "range")
  }
  for item in findings {
    doc.attach(item, "span", "range")
    doc.attach(item, "relatedSpan", "relatedRange", optional=true)
  }
  for trace in traces {
    guard trace is { "steps": Array(steps), .. } else { raise InvalidLocation }
    for step in steps {
      doc.attach(step, "span", "range")
    }
    doc.attach(trace, "stopSpan", "stopRange", optional=true)
  }
  report
}

///|
fn evaluate(
  text : String,
  family : String,
  packet : String,
) -> Json raise ReviewError {
  guard text.length() <= 256 * 1024 else {
    raise Rejected("规则文件不能超过 256 KiB")
  }
  let request : Map[String, Json] = {
    "rules": Json::string(text),
    "family": Json::string(family),
  }
  if !packet.is_empty() {
    guard packet.length() <= 4096 else { raise Rejected("查询过长") }
    let probe = @json.parse(
      packet,
      reject_duplicate_keys=true,
      preserve_number_repr=true,
    ) catch {
      _ => raise Rejected("请提供单个无重复字段的查询 JSON 对象")
    }
    guard probe is Object(fields) else {
      raise Rejected("查询必须是 JSON 对象")
    }
    for key in fields.keys() {
      if fields[key] is (Array(_) | Object(_)) {
        raise Rejected("查询字段必须是简单值")
      }
      guard key
        is ("src"
        | "dst"
        | "proto"
        | "sport"
        | "dport"
        | "inIface"
        | "outIface"
        | "table"
        | "tableIndex"
        | "chain") else {
        raise Rejected("查询包含未知字段")
      }
    }
    request["packet"] = probe
  }
  let raw = @web.run(Json::object(request).stringify())
  let output = @json.parse(raw) catch { _ => raise InvalidLocation }
  annotate(text, output)
}

///|
/// Pass an empty packet string for static analysis only.
#export_name("review")
pub fn review(text : String, family : String, packet : String) -> String {
  let result : Json = evaluate(text, family, packet) catch {
    Rejected(message) => { "error": Json::string(message) }
    InvalidLocation => { "error": "分析结果与当前文档坐标不一致" }
  }
  result.stringify()
}
