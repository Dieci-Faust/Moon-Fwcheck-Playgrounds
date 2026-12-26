///|
priv suberror PolicyError {
  Invalid(String)
}

///|
priv struct Requirement {
  src : String
  network : @ip.IpSet
  dst : @fw.IpAddr
  sport : Int32
  dport : Int32
  expect : String
}

///|
fn decode(text : String, limit : Int32) -> Json raise PolicyError {
  guard text.length() <= limit else {
    raise Invalid("输入超过大小限制")
  }
  let raw = text.strip_prefix("\u{feff}").unwrap_or(text[:])
  @json.parse(raw, reject_duplicate_keys=true, preserve_number_repr=true) catch {
    _ => raise Invalid("请检查 JSON 格式和重复字段")
  }
}

///|
/// Compare original number tokens to avoid accepting a fraction rounded
/// to an integer by the JSON decoder.
fn integer(value : Json, limit : Int32) -> Int32 raise PolicyError {
  guard value is Number(n, repr=Some(raw)) &&
    raw.iter().all(c => c.is_ascii_digit()) &&
    n <= limit.to_double() else {
    raise Invalid("端口、数量或序号无效")
  }
  n.to_int()
}

///|
fn requirement(value : Json) -> Requirement raise PolicyError {
  guard value is Object(fields) &&
    fields.length() == 6 &&
    value
    is {
      "src": String(src),
      "dst": String(dst),
      "proto": "tcp",
      "sport": sport,
      "dport": dport,
      "expect": String(expect),
      ..
    } &&
    expect is ("ACCEPT" | "DROP" | "REJECT" | "NO_ACCEPT") else {
    raise Invalid(
      "每项要求须指定源地址、目的地址、tcp、两个端口和预期裁决",
    )
  }
  let text = if src.contains("/") { src } else { src + "/32" }
  let cidr = @ip.Cidr::parse(text, strict=true) catch {
    _ =>
      raise Invalid(
        "源地址须为单个 IPv4 地址或已对齐的 IPv4 网段",
      )
  }
  guard cidr.network().width() == 32 &&
    @fw.IpRange::parse_cidr(src) is Some(V4(_)) &&
    @fw.IpAddr::parse(dst) is Some(target) &&
    target is V4(_) &&
    target.to_string() == dst else {
    raise Invalid("要求须使用 IPv4，目的地址须为单个地址")
  }
  let interval = @ip.Interval::new(cidr.network(), cidr.last()) catch {
    _ => raise Invalid("源地址区间无效")
  }
  {
    src,
    network: @ip.IpSet::from_ranges([interval]),
    dst: target,
    sport: integer(sport, 65535),
    dport: integer(dport, 65535),
    expect,
  }
}

///|
fn Requirement::packet(
  self : Requirement,
  src : String,
) -> @fw.Packet raise PolicyError {
  guard @fw.IpAddr::parse(src) is Some(address) &&
    @fw.Packet::new(address, self.dst, Tcp, self.sport, self.dport)
    is Some(packet) else {
    raise Invalid("代表包无效")
  }
  packet
}

///|
fn query(packet : @fw.Packet) -> Json {
  {
    "src": packet.src_ip.to_string(),
    "dst": packet.dst_ip.to_string(),
    "proto": packet.proto.to_string(),
    "sport": packet.src_port,
    "dport": packet.dst_port,
  }
}
