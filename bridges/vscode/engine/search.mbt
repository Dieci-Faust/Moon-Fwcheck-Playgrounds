///|
priv enum SearchTerm {
  Address(@fw.IpRange)
  Ports(@fw.PortSet)
  Keyword(String, @fw.Protocol?)
}

///|
fn search_terms(
  query : String,
  ipv6 : Bool,
) -> Array[SearchTerm] raise ReviewError {
  guard query.length() <= 4096 else { raise Rejected("查询过长") }
  let terms : Array[SearchTerm] = []
  for part in query.replace_all(old="\t", new=" ").split(" ") {
    if part.is_empty() {
      continue
    }
    let word = part.to_owned().to_lower()
    if @fw.IpRange::parse_cidr(word) is Some(net) {
      guard net.is_v6() == ipv6 else {
        raise Rejected("地址与当前文档的地址族不一致")
      }
      terms.push(Address(net))
    } else if @fw.PortSet::parse_list(word) is Some(ports) {
      terms.push(Ports(ports))
    } else {
      guard !word.contains_any(chars=",:/!") &&
        !word.any(c => c.is_ascii_control()) &&
        !word.all(c => c.is_ascii_digit() || c is ('.' | '-' | '+')) else {
        raise Rejected("请检查 IP、CIDR、端口或关键字")
      }
      terms.push(Keyword(word, @fw.Protocol::parse(word)))
    }
  }
  guard !terms.is_empty() else {
    raise Rejected("请输入要查找的规则条件")
  }
  terms
}

///|
/// A missing selector and an explicit /0 have the same AST match space.
/// Recover only written conditions from lexer tokens on accepted rule lines.
/// This also retains repeated flags, --ports and the operand of a negation.
fn written_conditions(tokens : ArrayView[@fw.Token]) -> Array[SearchTerm] {
  let fields : Array[SearchTerm] = []
  for i, token in tokens {
    guard token.kind is Flag(flag) && i + 1 < tokens.length() else { continue }
    let j = if tokens[i + 1].kind is Bang { i + 2 } else { i + 1 }
    guard j < tokens.length() && tokens[j].kind is (Word(value) | Quoted(value)) else {
      continue
    }
    match flag {
      "-s" | "--source" | "--src" | "-d" | "--destination" | "--dst" =>
        if @fw.IpRange::parse_cidr(value) is Some(net) {
          fields.push(Address(net))
        }
      "--sport"
      | "--source-port"
      | "--sports"
      | "--source-ports"
      | "--dport"
      | "--destination-port"
      | "--dports"
      | "--destination-ports"
      | "--ports" =>
        if @fw.PortSet::parse_list(value) is Some(ports) {
          fields.push(Ports(ports))
        }
      "-p" | "--protocol" =>
        fields.push(Keyword(value.to_lower(), @fw.Protocol::parse(value)))
      _ => ()
    }
  }
  fields
}

///|
fn SearchTerm::matches(self : SearchTerm, fields : Array[SearchTerm]) -> Bool {
  fields.any(fn(field) {
    match (self, field) {
      (Address(a), Address(b)) => a.overlaps(b)
      (Ports(a), Ports(b)) => a.overlaps(b)
      (Keyword(a, p), Keyword(b, q)) => a == b || (p is Some(_) && p == q)
      _ => false
    }
  })
}

///|
/// Keep comment words separate from selectors. Names used anywhere as a
/// chain or target have the same meaning even on lines referring to them.
fn comment_keywords(
  fields : Array[SearchTerm],
  comment : String,
  reserved : Map[String, Bool],
) -> Unit {
  let token = StringBuilder::StringBuilder()
  fn flush() {
    if token.is_empty() {
      return
    }
    let word = token.to_string().to_lower()
    token.reset()
    if !reserved.contains(word) &&
      @fw.Protocol::parse(word) is None &&
      !@fw.is_builtin_target_extension(word.to_upper()) {
      fields.push(Keyword(word, None))
    }
  }
  for c in comment {
    if c.is_whitespace() ||
      (c.is_ascii_punctuation() && c != '_' && c != '-') ||
      c is ('，' | '。' | '、' | '：' | '；' | '（' | '）') {
      flush()
    } else {
      token.write_char(c)
    }
  }
  flush()
}

///|
/// Apply the editor's limits to the exact UTF-8 input, including a BOM.
fn check_search_input(text : String) -> Unit raise ReviewError {
  let limit = 256 * 1024
  guard text.length() <= limit else {
    raise Rejected("规则文件不能超过 256 KiB")
  }
  let bytes = @utf8.encode(text)
  guard bytes.length() <= limit else {
    raise Rejected("规则文件不能超过 256 KiB")
  }
  let mut start = 0
  let mut lines = 0
  for i, b in bytes {
    if i == start {
      lines += 1
      guard lines <= 2000 else { raise Rejected("规则不能超过 2000 行") }
    }
    match b {
      b'\n' => start = i + 1
      b'\r' =>
        if i + 1 == bytes.length() || bytes[i + 1] != b'\n' {
          raise Rejected("请使用 LF 或 CRLF 换行")
        }
      0 => raise Rejected("规则中不能包含 NUL 字符")
      _ if i - start >= 10238 =>
        raise Rejected("单行不能超过 10238 个 UTF-8 字节")
      _ => ()
    }
  }
}

///|
fn find_rules(
  text : String,
  family : String,
  query : String,
) -> Json raise ReviewError {
  guard family is ("ipv4" | "ipv6") else {
    raise Rejected("地址族请选择 IPv4 或 IPv6")
  }
  let terms = search_terms(query, family == "ipv6")
  check_search_input(text)
  let raw = text.strip_prefix("\u{feff}").unwrap_or(text[:]).to_owned()
  let parsed = if family == "ipv6" {
    @fw.parse_iptables_v6(raw)
  } else {
    @fw.parse_iptables_v4(raw)
  }
  let rules : Map[Int32, @fw.Rule] = Map([])
  let reserved : Map[String, Bool] = Map([])
  for
    name in [
      "input", "output", "forward", "prerouting", "postrouting", "accept", "drop",
      "reject", "return", "log", "count", "jump", "goto",
    ] {
    reserved[name] = true
  }
  for table in parsed.policy.tables {
    for chain in table.chains {
      reserved[chain.name.to_lower()] = true
      for rule in chain.rules {
        rules[rule.line] = rule
        if rule.action.target_chain() is Some(target) {
          reserved[target.to_lower()] = true
        }
      }
    }
  }
  // Rule execution order (notably -I) may differ from document order.
  let tokens = @fw.lex_iptables(raw).tokens
  let positions = @coordinates.index(text)
  let hits : Array[Json] = []
  let mut cursor = 0
  while cursor < tokens.length() {
    let start = cursor
    let line = tokens[start].span.line
    while cursor < tokens.length() && tokens[cursor].span.line == line {
      cursor += 1
    }
    guard rules.get(line) is Some(rule) else { continue }
    let fields = written_conditions(tokens[start:cursor])
    fields.push(Keyword(rule.chain.to_lower(), None))
    match rule.action {
      Jump(target) | Goto(target) => {
        fields.push(Keyword(target.to_lower(), None))
        fields.push(
          Keyword(if rule.action is Goto(_) { "goto" } else { "jump" }, None),
        )
      }
      action => fields.push(Keyword(action.to_string().to_lower(), None))
    }
    if rule.comment is Some(comment) {
      comment_keywords(fields, comment, reserved)
    }
    guard terms.all(term => term.matches(fields)) else { continue }
    let skip = if line == 1 && text.has_prefix("\u{feff}") { 1 } else { 0 }
    let span = @fw.SourceSpan::new(line, rule.span.col + skip, rule.span.len)
    guard positions.locate(span) is Some(range) else { raise InvalidLocation }
    hits.push({ "range": ToJson::to_json(range) })
  }
  { "hits": Json::array(hits) }
}

///|
/// Search explicit rule references without interpreting packet verdicts.
#export_name("searchRules")
pub fn search_rules(text : String, family : String, query : String) -> String {
  let result : Json = find_rules(text, family, query) catch {
    Rejected(message) => { "error": Json::string(message) }
    InvalidLocation => { "error": "规则位置与当前文档坐标不一致" }
  }
  result.stringify()
}
