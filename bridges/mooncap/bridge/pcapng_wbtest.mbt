///|
fn ng_word(value : Int32, big~ : Bool = false) -> Bytes {
  let buf = @buffer.Buffer()
  if big {
    buf.write_int_be(value)
  } else {
    buf.write_int_le(value)
  }
  buf.to_bytes()
}

///|
fn ng_block(kind : Int32, body : Bytes, big~ : Bool = false) -> Bytes {
  let size = ng_word(12 + body.length(), big~)
  ng_word(kind, big~) + size + body + size
}

///|
fn section(big~ : Bool = false, options~ : Bytes = b"") -> Bytes {
  let version = if big { b"\x00\x01\x00\x00" } else { b"\x01\x00\x00\x00" }
  ng_block(
    0x0a0d0d0a,
    ng_word(0x1a2b3c4d, big~) + version + Bytes::make(8, b'\xff') + options,
    big~,
  )
}

///|
fn idb(link : Int32, big~ : Bool = false, options~ : Bytes = b"") -> Bytes {
  let kind = if big { link << 16 } else { link }
  ng_block(1, ng_word(kind, big~) + ng_word(65535, big~) + options, big~)
}

///|
fn epb(
  packet : Bytes,
  iface~ : Int32 = 0,
  ticks~ : Int32 = 0,
  big~ : Bool = false,
  options~ : Bytes = b"",
) -> Bytes {
  let size = ng_word(packet.length(), big~)
  let padding = Bytes::make((4 - packet.length() % 4) % 4, b'\x00')
  let prefix = ng_word(iface, big~) + ng_word(0) + ng_word(ticks, big~)
  ng_block(6, prefix + size + size + packet + padding + options, big~)
}

///|
test "PCAPNG multiple interfaces, both byte orders, out-of-order and duplicate packets" {
  let expected = queries(capture_bytes([udp4(), tcp6(), udp4(), udp6()])).unwrap()
  for big in [true, false] {
    let first = epb(udp4(), ticks=1000, big~)
    let capture = section(big~) +
      idb(101, big~) +
      idb(1, big~) +
      first +
      epb(ethernet(tcp6()), iface=1, big~) +
      first +
      epb(ethernet(udp6()), iface=1, big~)
    assert_eq(queries(capture), Ok(expected))
  }
}

///|
test "PCAPNG checks declared section length and accepts well-formed metadata" {
  let end = ng_word(0)
  let comment = b"\x01\x00\x03\x00abc\x00" + end
  let name = b"\x02\x00\x04\x00eth0"
  let nanos = b"\x09\x00\x01\x00\x09\x00\x00\x00"
  let flags = b"\x02\x00\x04\x00" + ng_word(1) + end
  let statistics = ng_block(5, Bytes::make(12, b'\x00') + comment)
  let body = idb(1, options=name + nanos + end) +
    epb(ethernet(udp4()), options=flags) +
    statistics
  let header = section(options=comment)
  let exact = replace_bytes(header, 16, ng_word(body.length()) + end)
  assert_eq(queries(exact + body), queries(capture_bytes([udp4()])))
  rejects(exact + body + statistics, 0, "block 1: pcapng_section_length")
  rejects(header + statistics, 0, "block 2: pcapng_interface_missing")
}

///|
test "PCAPNG rejects unsupported blocks, additional sections and absent interfaces" {
  let header = section() + idb(101)
  let valid = header + epb(udp4())
  rejects(header, 0, "empty_capture")
  rejects(section() + idb(113), 0, "block 2: link_type_unsupported")
  rejects(valid + section(big=true), 0, "block 4: pcapng_multiple_sections")
  for kind in [2, 3, 4, 0x1234] {
    let other = ng_block(kind, ng_word(4) + b"data")
    rejects(valid + other + epb(tcp6()), 0, "block 4: pcapng_unsupported_block")
  }
  rejects(valid + epb(udp6(), iface=1), 2, "pcapng_interface_missing")
  rejects(valid + epb(udp6(), iface=-1), 2, "pcapng_interface_missing")
}

///|
test "PCAPNG identifies malformed block boundaries and packet cuts" {
  let valid = section() + idb(101) + epb(udp4())
  let second = epb(udp6())
  for n in 1..<second.length() {
    let data = valid + second[:n].to_owned()
    if n < 4 {
      rejects(data, 0, "block 4: pcapng_block_header_truncated")
    } else if n < 12 {
      rejects(data, 2, "pcapng_block_header_truncated")
    } else {
      rejects(data, 2, "pcapng_block_truncated")
    }
  }
  rejects(
    replace_bytes(valid, 8, ng_word(0)),
    0,
    "block 1: pcapng_byte_order_magic",
  )
  rejects(
    replace_bytes(valid, 44, ng_word(4)),
    0,
    "block 2: pcapng_block_length_mismatch",
  )
  rejects(
    valid + replace_bytes(second, 4, ng_word(33)),
    2,
    "pcapng_block_length",
  )
  rejects(
    valid + replace_bytes(second, 4, ng_word(-4)),
    2,
    "pcapng_block_truncated",
  )
  rejects(
    valid + replace_bytes(second, 20, ng_word(53)),
    2,
    "pcapng_packet_truncated",
  )
  rejects(
    valid + replace_bytes(second, 20, ng_word(-1)),
    2,
    "packet_limit_exceeded",
  )
  rejects(valid + replace_bytes(second, 79, b"x"), 2, "pcapng_packet_padding")
}

///|
test "PCAPNG respects each interface snaplen and the original packet length" {
  let header = section() + idb(101) + replace_bytes(idb(1), 12, ng_word(44))
  let first = header + epb(udp6())
  assert_eq(queries(first), queries(capture_bytes([udp6()])))
  rejects(first + epb(ethernet(udp4()), iface=1), 2, "record_length_mismatch")
  rejects(
    first + replace_bytes(epb(udp6()), 24, ng_word(52)),
    2,
    "record_length_mismatch",
  )
  rejects(first + epb(replace_bytes(udp6(), 50, b"x")), 2, "udp_checksum")
}

///|
test "PCAPNG malformed metadata or a declared FCS invalidates the batch" {
  let header = section() + idb(101)
  let truncated = b"\x01\x00\x05\x00abcd"
  rejects(section(options=truncated), 0, "block 1: pcapng_option_truncated")
  rejects(
    section() + idb(101, options=truncated),
    0,
    "block 2: pcapng_option_truncated",
  )
  rejects(header + epb(udp6(), options=truncated), 1, "pcapng_option_truncated")
  rejects(
    header + epb(udp6(), options=ng_word(0) + ng_word(0)),
    1,
    "pcapng_option_end",
  )
  let bad_pad = b"\x01\x00\x03\x00abcd"
  rejects(header + epb(udp6(), options=bad_pad), 1, "pcapng_option_padding")
  let fcs = b"\x0d\x00\x01\x00\x20\x00\x00\x00"
  rejects(section() + idb(1, options=fcs), 0, "block 2: pcapng_if_fcslen")
  for flags in [0x80, 0x01000000] {
    let bad_flags = b"\x02\x00\x04\x00" + ng_word(flags)
    rejects(header + epb(udp6(), options=bad_flags), 1, "pcapng_epb_flags")
  }
}

///|
test "PCAPNG counts physical packets only and never silently drops a 257th" {
  let out = @buffer.Buffer()
  out.write_bytesview(section() + idb(101))
  let one = epb(udp4())
  for _ in 0..<256 {
    out.write_bytesview(one)
  }
  let data = out.to_bytes()
  guard queries(data).unwrap() is Array(items) else {
    fail("expected an array")
  }
  assert_eq(items.length(), 256)
  rejects(data + one, 257, "capture_record_limit")
}
