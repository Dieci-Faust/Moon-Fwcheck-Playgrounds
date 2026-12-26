///|
/// Fixed vectors with independently calculated checksums and an odd-length
/// payload. The IPv6 addresses are 2001:db8::ff and 2001:db8:1::1.
fn udp4() -> Bytes {
  b"\x45\x00\x00\x1f\x00\x00\x00\x00\x40\x11\x8e\x97\xc0\x00\x02\x01\xc6\x33\x64\x02" +
  b"\x30\x39\x00\x35\x00\x0b\x1e\xd0abc"
}

///|
fn v6_addresses() -> Bytes {
  b"\x20\x01\x0d\xb8\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\xff" +
  b"\x20\x01\x0d\xb8\x00\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x01"
}

///|
fn udp6() -> Bytes {
  b"\x60\x00\x00\x00\x00\x0b\x11\x40" +
  v6_addresses() +
  b"\x30\x39\x00\x35\x00\x0b\xae\x94abc"
}

///|
fn tcp6() -> Bytes {
  b"\x60\x00\x00\x00\x00\x17\x06\x40" +
  v6_addresses() +
  b"\x30\x39\x01\xbb\x00\x00\x00\x00\x00\x00\x00\x00\x50\x02\x10\x00\x4d\x16\x00\x00abc"
}

///|
fn replace_bytes(data : Bytes, at : Int32, value : Bytes) -> Bytes {
  data[:at].to_owned() + value + data[at + value.length():].to_owned()
}

///|
fn ethernet(packet : Bytes, tags~ : Bytes = b"") -> Bytes {
  let ethertype = if packet[0] == b'\x60' { b"\x86\xdd" } else { b"\x08\x00" }
  b"\x02\x00\x00\x00\x00\x01\x02\x00\x00\x00\x00\x02" +
  tags +
  ethertype +
  packet
}

///|
fn ethernet_capture(frames : Array[Bytes]) -> Bytes {
  replace_bytes(capture_bytes(frames), 20, b"\x01")
}

///|
test "classic PCAP mixes IP families and protocols on RAW or Ethernet II" {
  let packets = [udp4(), tcp6(), sample_pcap()[40:80].to_owned(), udp6()]
  let result = queries(capture_bytes(packets)).unwrap()
  assert_true(
    result
    is [
      {
        "src": "192.0.2.1",
        "dst": "198.51.100.2",
        "proto": "udp",
        "sport": 12345,
        "dport": 53,
        ..
      },
      {
        "src": "2001:db8:0:0:0:0:0:ff",
        "dst": "2001:db8:1:0:0:0:0:1",
        "proto": "tcp",
        "sport": 12345,
        "dport": 443,
        ..
      },
      { "src": "203.0.113.9", "proto": "tcp", "dport": 6379, .. },
      {
        "src": "2001:db8:0:0:0:0:0:ff",
        "proto": "udp",
        "sport": 12345,
        "dport": 53,
        ..
      },
    ],
  )
  assert_eq(
    queries(ethernet_capture(packets.map(x => ethernet(x)))),
    Ok(result),
  )
}

///|
test "only IPv4 UDP may omit its checksum, corruption invalidates the whole batch" {
  let no_sum = replace_bytes(udp4(), 26, b"\x00\x00")
  assert_eq(queries(capture_bytes([no_sum])), queries(capture_bytes([udp4()])))
  let missing = replace_bytes(udp6(), 46, b"\x00\x00")
  rejects(capture_bytes([no_sum, missing]), 2, "ipv6_udp_checksum_missing")
  for packet in [udp4(), udp6()] {
    let corrupt = replace_bytes(packet, packet.length() - 1, b"x")
    rejects(capture_bytes([tcp6(), corrupt, no_sum]), 2, "udp_checksum")
  }
  // A changed IPv6 source must fail, even with untouched transport bytes.
  rejects(
    capture_bytes([replace_bytes(tcp6(), 23, b"\x7f")]),
    1,
    "tcp_checksum",
  )
  rejects(
    capture_bytes([replace_bytes(udp6(), 23, b"\x7f")]),
    1,
    "udp_checksum",
  )
}

///|
test "UDP length must consume exactly the IP payload regardless of checksum" {
  let packet = replace_bytes(udp4(), 26, b"\x00\x00")
  rejects(capture_bytes([replace_bytes(packet, 25, b"\x07")]), 1, "udp_length")
  rejects(
    capture_bytes([replace_bytes(packet, 25, b"\x08")]),
    1,
    "udp_length_mismatch",
  )
  rejects(
    capture_bytes([replace_bytes(packet, 25, b"\x0c")]),
    1,
    "udp_payload_truncated",
  )
  rejects(capture_bytes([udp6() + b"\x00"]), 1, "ipv6_length_mismatch")
  rejects(capture_bytes([udp6()[:50].to_owned()]), 1, "ipv6_packet_truncated")
  rejects(
    capture_bytes([replace_bytes(tcp6(), 52, b"\x40")]),
    1,
    "tcp_data_offset",
  )
}

///|
test "reject IPv6 extensions, atomic fragments and unsupported protocols" {
  let packet = udp6()
  for next in [0U, 43U, 44U, 60U] {
    let ext = b"\x60\x00\x00\x00\x00\x13" +
      Bytes::from_array([next.to_byte()]) +
      b"\x40" +
      v6_addresses() +
      b"\x11\x00\x00\x00\x00\x00\x00\x00" +
      packet[40:].to_owned()
    rejects(capture_bytes([packet, ext]), 2, "ipv6_next_header_unsupported")
  }
  let icmp = replace_bytes(udp4(), 9, b"\x01\x8e\xa7")
  rejects(capture_bytes([icmp]), 1, "unsupported_protocol")
  let fragment = replace_bytes(udp4(), 6, b"\x00\x01\x40\x11\x8e\x96")
  rejects(capture_bytes([fragment]), 1, "non_initial_fragment")
}

///|
test "only exact zero padding to a 60 byte Ethernet frame is accepted" {
  let frame = ethernet(udp4())
  let padded = frame + Bytes::make(15, b'\x00')
  assert_eq(
    queries(ethernet_capture([padded])),
    queries(capture_bytes([udp4()])),
  )
  for
    bad in [frame + b"\x00", padded + b"\x00", replace_bytes(padded, 59, b"x")] {
    rejects(ethernet_capture([frame, bad]), 2, "ipv4_length_mismatch")
  }
  rejects(ethernet_capture([b"short"]), 1, "ethernet_header_truncated")
  rejects(
    ethernet_capture([replace_bytes(frame, 12, b"\x08\x06")]),
    1,
    "expected_ip",
  )
}

///|
test "single and stacked VLAN tags preserve addresses and ports" {
  let tag = b"\x81\x00\x00\x01"
  let pair = b"\x88\xa8\x00\x02" + tag
  let frames = [ethernet(udp4(), tags=tag), ethernet(tcp6(), tags=pair)]
  assert_eq(
    queries(ethernet_capture(frames)),
    queries(capture_bytes([udp4(), tcp6()])),
  )
  rejects(
    ethernet_capture([ethernet(udp4(), tags=pair + tag)]),
    1,
    "ethernet_vlan_limit",
  )
  rejects(
    ethernet_capture([frames[0][:17].to_owned()]),
    1,
    "ethernet_vlan_truncated",
  )
}

///|
test "the in-memory API enforces the same one MiB limit as stdin" {
  rejects(Bytes::make(1024 * 1024 + 1, b'\x00'), 0, "input_exceeds_1_mib")
  rejects(Bytes::make(1024 * 1024, b'\x00'), 0, "capture_format_unknown")
}
