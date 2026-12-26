///|
fn ng_error(block : Int32, record : Int32, code : String) -> ConversionError {
  if record > 0 {
    { record_number: record, code, }
  } else {
    { record_number: 0, code: "block \{block}: \{code}", }
  }
}

///|
/// MoonCap 0.1 skips unknown blocks and accepts multiple sections and simple
/// packets. Check the layout first to keep exactly one EPB per output query.
/// Each saved offset also locates any subsequent MoonCap decoder error.
fn pcapng_queries(
  data : Bytes,
  limits : @core.Limits,
) -> Result[Json, ConversionError] {
  guard data.length() >= 12 else {
    return Err(ng_error(1, 0, "pcapng_block_header_truncated"))
  }
  let order : @core.Endianness = match data[8:12].to_owned() {
    b"\x4d\x3c\x2b\x1a" => Little
    b"\x1a\x2b\x3c\x4d" => Big
    _ => return Err(ng_error(1, 0, "pcapng_byte_order_magic"))
  }
  let locations : Array[(Int32, Int32)] = []
  let mut offset = 0
  let mut packets = 0
  let mut interfaces = 0U
  while offset < data.length() {
    let block = locations.length() + 1
    let header = @core.Cursor::new(data[offset:])
    let kind = header.read_u32(order).unwrap_or(0U)
    let record = if kind == 6U { packets + 1 } else { 0 }
    if block > 1 && kind == 0x0a0d0d0aU {
      return Err(ng_error(block, 0, "pcapng_multiple_sections"))
    }
    guard data.length() - offset >= 12 else {
      return Err(ng_error(block, record, "pcapng_block_header_truncated"))
    }
    let size = header.read_u32(order).unwrap()
    if size < 12U || size % 4U != 0U {
      return Err(ng_error(block, record, "pcapng_block_length"))
    }
    if size > (data.length() - offset).reinterpret_as_uint() {
      return Err(ng_error(block, record, "pcapng_block_truncated"))
    }
    let end = offset + size.reinterpret_as_int()
    let body = data[offset + 8:end - 4]
    if check_ng_block(
        body,
        kind,
        order,
        interfaces,
        data.length() - end,
        limits,
      )
      is Err(code) {
      return Err(ng_error(block, record, code))
    }
    if kind == 1U {
      interfaces += 1U
    } else if kind == 6U {
      packets += 1
      if packets > limits.max_capture_records {
        return Err(ng_error(block, packets, "capture_record_limit"))
      }
    }
    locations.push((offset, record))
    offset = end
  }
  // MoonCap validates the matching trailers, section version, interface IDs,
  // timestamps and packet boundaries. Its only recoverable diagnostics are
  // opaque IDB options and skipped block types, screened by the allowlist above.
  let capture = match @capture.parse_pcapng(data[:], limits) {
    Ok(value) => value
    Err(error) => {
      let mut i = locations.length() - 1
      while i > 0 && locations[i].0 > error.offset.to_int() {
        i -= 1
      }
      return Err(ng_error(i + 1, locations[i].1, error.code))
    }
  }
  guard capture.records.length() == packets else {
    return Err({ record_number: 0, code: "pcapng_record_count_mismatch", })
  }
  convert_records(capture.records, capture.interfaces.map(info => info.snaplen))
}

///|
fn check_ng_block(
  body : BytesView,
  kind : UInt32,
  order : @core.Endianness,
  interfaces : UInt32,
  remaining : Int32,
  limits : @core.Limits,
) -> Result[Unit, String] {
  let cursor = @core.Cursor::new(body)
  match kind {
    0x0a0d0d0aU => {
      guard body.length() >= 16 else { return Err("pcapng_section_length") }
      cursor.skip(8).unwrap()
      let size = cursor.read_u64(order).unwrap()
      if size != 0xffffffffffffffffUL && size != remaining.to_uint64() {
        return Err("pcapng_section_length")
      }
    }
    1U => {
      guard body.length() >= 8 else { return Err("pcapng_idb_length") }
      guard cursor.read_u16(order).unwrap() is (1U | 101U) else {
        return Err("link_type_unsupported")
      }
      if cursor.read_u16(order).unwrap() != 0U {
        return Err("pcapng_idb_reserved")
      }
      cursor.skip(4).unwrap()
    }
    6U => {
      guard body.length() >= 20 else { return Err("pcapng_epb_length") }
      cursor.skip(12).unwrap()
      let size = cursor.read_u32(order).unwrap()
      if size > limits.max_packet_bytes.reinterpret_as_uint() {
        return Err("packet_limit_exceeded")
      }
      let length = size.reinterpret_as_int()
      let padding = (4 - length % 4) % 4
      if 20 + length + padding > body.length() {
        return Err("pcapng_packet_truncated")
      }
      cursor.skip(4 + length).unwrap()
      if !zero_padding(cursor.take(padding).unwrap()) {
        return Err("pcapng_packet_padding")
      }
    }
    5U => {
      // Wireshark may append interface statistics, which contain no packets.
      guard body.length() >= 12 else { return Err("pcapng_isb_length") }
      if cursor.read_u32(order).unwrap() >= interfaces {
        return Err("pcapng_interface_missing")
      }
      cursor.skip(8).unwrap()
    }
    _ => return Err("pcapng_unsupported_block")
  }
  check_ng_options(cursor, kind, order)
}

///|
/// Comments, names and other metadata stay opaque. Check the TLV envelope,
/// and reject declared frame errors or FCS bytes that could look like padding.
fn check_ng_options(
  cursor : @core.Cursor,
  kind : UInt32,
  order : @core.Endianness,
) -> Result[Unit, String] {
  while cursor.remaining() > 0 {
    // All block fields and padded option sizes are multiples of four.
    let code = cursor.read_u16(order).unwrap()
    let size = cursor.read_u16(order).unwrap().reinterpret_as_int()
    if code == 0U {
      if size != 0 || cursor.remaining() != 0 {
        return Err("pcapng_option_end")
      }
      break
    }
    let padding = (4 - size % 4) % 4
    guard size + padding <= cursor.remaining() else {
      return Err("pcapng_option_truncated")
    }
    let value = cursor.take(size).unwrap()
    if !zero_padding(cursor.take(padding).unwrap()) {
      return Err("pcapng_option_padding")
    }
    if kind == 1U && code == 13U && (size != 1 || value[0] != b'\x00') {
      return Err("pcapng_if_fcslen")
    }
    if kind == 6U && code == 2U {
      guard size == 4 else { return Err("pcapng_epb_flags") }
      let flags = @core.Cursor::new(value).read_u32(order).unwrap()
      if (flags & 0xffff01e0U) != 0U {
        return Err("pcapng_epb_flags")
      }
    }
  }
  Ok(())
}
