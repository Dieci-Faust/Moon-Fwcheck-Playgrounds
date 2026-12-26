///|
/// One-based physical record number, or zero for a whole-file error.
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
/// Classic PCAP, LINKTYPE_RAW. Preserve direction, file order and duplicates.
/// A failed record rejects the whole array so compare indices stay aligned.
pub fn queries(data : Bytes) -> Result[Json, ConversionError] {
  let limits = @core.Limits::checked(
    max_capture_records=256,
    max_packet_bytes=65535,
    max_block_bytes=65535,
    max_flow_buffer_bytes=1,
    max_flows=1,
    max_diagnostics=1,
  ).unwrap()
  let capture = match @capture.parse_pcap(data[:], limits) {
    Err(error) => return Err(capture_error(data, error))
    Ok(value) => value
  }
  guard capture.link_type == 101U else {
    return Err({ record_number: 0, code: "expected_raw_ip", })
  }
  guard !capture.records.is_empty() else {
    return Err({ record_number: 0, code: "empty_capture", })
  }
  let items : Array[Json] = []
  for index, record in capture.records {
    match query(record, capture.snaplen) {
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
  guard frame.kind is Ipv4 else { return Err("expected_ipv4") }
  let network = match @net.decode_network(frame) {
    Ok(value) => value
    Err(error) => return Err(error.code)
  }
  guard network is Ip(ip) else { return Err("expected_ipv4") }
  if !ip.diagnostics.is_empty() {
    return Err(ip.diagnostics[0].code)
  }
  let ip_header_length = ip.source_offset - frame.source_offset
  if ip_header_length.to_int() + ip.payload.length() != frame.payload.length() {
    return Err("ipv4_length_mismatch")
  }
  guard ip.protocol == 6U else { return Err("expected_tcp") }
  let tcp = match @transport.decode_transport(network) {
    Ok(Tcp(tcp)) => tcp
    Ok(_) => return Err("expected_tcp")
    Err(error) => return Err(error.code)
  }
  guard ip.source is V4(src) && ip.destination is V4(dst) else {
    return Err("expected_ipv4")
  }
  guard tcp_checksum(src, dst, ip.payload) == 0U else {
    return Err("tcp_checksum")
  }
  guard @fw.Packet::new(
      ipv4(src),
      ipv4(dst),
      Tcp,
      tcp.source_port.reinterpret_as_int(),
      tcp.destination_port.reinterpret_as_int(),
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
fn ipv4(bytes : Bytes) -> @fw.IpAddr {
  @fw.IpAddr::parse(
    "\{bytes[0].to_int()}.\{bytes[1].to_int()}.\{bytes[2].to_int()}.\{bytes[3].to_int()}",
  ).unwrap()
}

///|
/// TCP covers the IPv4 pseudo-header as well as the segment.
fn tcp_checksum(src : Bytes, dst : Bytes, segment : Bytes) -> UInt32 {
  let pseudo = src +
    dst +
    b"\x00\x06" +
    be16(segment.length().reinterpret_as_uint())
  @net.internet_checksum((pseudo + segment)[:])
}

///|
fn be16(value : UInt32) -> Bytes {
  Bytes::from_array([(value >> 8).to_byte(), value.to_byte()])
}
