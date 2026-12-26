///|
/// One-based physical packet number. File errors use zero and PCAPNG
/// metadata errors also identify the one-based block in the message.
#derive(Eq, Debug)
pub struct ConversionError {
  record_number : Int32
  code : String
}

///|
/// MoonCap reports a byte offset for a malformed container. Count complete
/// records before that offset without decoding or returning a partial batch.
fn capture_error(data : Bytes, error : @core.DecodeError) -> ConversionError {
  let offset = error.offset.to_int()
  guard offset >= 24 && @capture.detect_capture(data[:]) is Ok(Pcap(order, _)) else {
    return { record_number: 0, code: error.code, }
  }
  let cursor = @core.Cursor::new(data[24:offset])
  let mut number = 1
  while cursor.remaining() >= 16 {
    cursor.skip(8).unwrap()
    let size = cursor.read_u32(order).unwrap()
    guard size <= (cursor.remaining() - 4).reinterpret_as_uint() else { break }
    cursor.skip(4 + size.reinterpret_as_int()).unwrap()
    number += 1
  }
  { record_number: number, code: error.code, }
}

///|
/// Offline classic PCAP or PCAPNG. Preserve direction, file order and duplicates.
/// A failed record rejects the whole array so compare indices stay aligned.
pub fn queries(data : Bytes) -> Result[Json, ConversionError] {
  if data.length() > 1024 * 1024 {
    return Err({ record_number: 0, code: "input_exceeds_1_mib", })
  }
  let limits = @core.Limits::checked(
    max_capture_records=256,
    // An IPv6 packet can carry 65535 bytes *after* its fixed header.
    max_packet_bytes=65535 + 40 + 14 + 8,
    max_block_bytes=1024 * 1024,
    max_flow_buffer_bytes=1,
    max_flows=1,
    max_diagnostics=1,
  ).unwrap()
  if @capture.detect_capture(data[:]) is Ok(PcapNg) {
    return pcapng_queries(data, limits)
  }
  let capture = match @capture.parse_pcap(data[:], limits) {
    Err(error) => return Err(capture_error(data, error))
    Ok(value) => value
  }
  guard capture.link_type is (1U | 101U) else {
    return Err({ record_number: 0, code: "link_type_unsupported", })
  }
  convert_records(capture.records, [capture.snaplen])
}

///|
fn convert_records(
  records : Array[@capture.CaptureRecord],
  snaplens : Array[UInt32],
) -> Result[Json, ConversionError] {
  guard !records.is_empty() else {
    return Err({ record_number: 0, code: "empty_capture", })
  }
  let items : Array[Json] = []
  for index, record in records {
    // MoonCap resolves interface IDs before constructing each record.
    match query(record, snaplens[record.interface_id.reinterpret_as_int()]) {
      Ok(item) => items.push(item)
      Err(code) => return Err({ record_number: index + 1, code, })
    }
  }
  Ok(Json::array(items))
}

///|
fn query(
  record : @capture.CaptureRecord,
  snaplen : UInt32,
) -> Result[Json, String] {
  if record.captured_len != record.original_len || record.captured_len > snaplen {
    return Err("record_length_mismatch")
  }
  let frame = match @link.decode_link(record) {
    Ok(value) => value
    Err(error) => return Err(error.code)
  }
  if frame.vlan_tags.length() > 2 {
    return Err("ethernet_vlan_limit")
  }
  guard frame.kind is (Ipv4 | Ipv6) else { return Err("expected_ip") }
  // Require a direct next header. In particular, even a single atomic
  // fragment must not masquerade as a regular TCP/UDP datagram.
  if frame.kind is Ipv6 &&
    frame.payload.length() >= 40 &&
    !(frame.payload[6] is (b'\x06' | b'\x11')) {
    return Err("ipv6_next_header_unsupported")
  }
  let network = match @net.decode_network(frame) {
    Ok(value) => value
    Err(error) => return Err(error.code)
  }
  guard network is Ip(ip) else { return Err("expected_ip") }
  if !ip.diagnostics.is_empty() {
    return Err(ip.diagnostics[0].code)
  }
  let ip_length = (ip.source_offset - frame.source_offset).to_int() +
    ip.payload.length()
  if ip_length != frame.payload.length() {
    // Accept zero padding only to reach the 60-byte Ethernet minimum (no FCS).
    if record.link_type != 1U ||
      record.data.length() != 60 ||
      !zero_padding(frame.payload[ip_length:]) {
      return Err("ipv\{ip.version}_length_mismatch")
    }
  }
  let (src, dst) = match (ip.source, ip.destination) {
    (V4(src), V4(dst)) | (V6(src), V6(dst)) => (src, dst)
    _ => return Err("expected_ip")
  }
  let (proto, sport, dport) = match @transport.decode_transport(network) {
    Ok(Tcp(tcp)) => {
      guard transport_checksum(src, dst, ip.protocol, ip.payload) == 0U else {
        return Err("tcp_checksum")
      }
      (@fw.Tcp, tcp.source_port, tcp.destination_port)
    }
    Ok(Udp(udp)) => {
      guard udp.length == ip.payload.length().reinterpret_as_uint() else {
        return Err("udp_length_mismatch")
      }
      if udp.checksum == 0U {
        // Only IPv4 permits an omitted UDP checksum.
        if ip.version == 6 {
          return Err("ipv6_udp_checksum_missing")
        }
      } else if transport_checksum(src, dst, ip.protocol, ip.payload) != 0U {
        return Err("udp_checksum")
      }
      (@fw.Udp, udp.source_port, udp.destination_port)
    }
    Ok(_) => return Err("unsupported_protocol")
    Err(error) => return Err(error.code)
  }
  guard @fw.Packet::new(
      address(src),
      address(dst),
      proto,
      sport.reinterpret_as_int(),
      dport.reinterpret_as_int(),
    )
    is Some(packet) else {
    return Err("invalid_packet")
  }
  Ok({
    "src": packet.src_ip.to_string(),
    "dst": packet.dst_ip.to_string(),
    "proto": packet.proto.to_string(),
    "sport": packet.src_port,
    "dport": packet.dst_port,
  })
}

///|
fn zero_padding(data : BytesView) -> Bool {
  for byte in data {
    if byte != b'\x00' {
      return false
    }
  }
  true
}

///|
fn address(bytes : Bytes) -> @fw.IpAddr {
  if bytes.length() == 16 {
    let cursor = @core.Cursor::new(bytes[:])
    let hi = cursor.read_u64(Big).unwrap()
    let lo = cursor.read_u64(Big).unwrap()
    return V6(@fw.Ipv6Addr::new(hi, lo))
  }
  @fw.IpAddr::parse(
    "\{bytes[0].to_int()}.\{bytes[1].to_int()}.\{bytes[2].to_int()}.\{bytes[3].to_int()}",
  ).unwrap()
}

///|
/// RFC 768 / 8200 / 9293 pseudo-header followed by the complete transport data.
fn transport_checksum(
  src : Bytes,
  dst : Bytes,
  protocol : UInt32,
  segment : Bytes,
) -> UInt32 {
  let length = be16(segment.length().reinterpret_as_uint())
  let next = be16(protocol)
  let suffix = if src.length() == 16 {
    b"\x00\x00" + length + b"\x00\x00" + next
  } else {
    next + length
  }
  @net.internet_checksum((src + dst + suffix + segment)[:])
}

///|
fn be16(value : UInt32) -> Bytes {
  Bytes::from_array([(value >> 8).to_byte(), value.to_byte()])
}
