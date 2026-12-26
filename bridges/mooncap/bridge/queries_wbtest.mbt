///|
test "four ordered queries use the published packet model" {
  assert_eq(@fw.version(), "moon-fwcheck 0.3.0")
  let data = sample_pcap()
  assert_true(
    queries(data).unwrap()
    is [
      {
        "src": "203.0.113.9",
        "dst": "198.51.100.20",
        "proto": "tcp",
        "sport": 42000,
        "dport": 6379,
        ..
      },
      { "dport": 443, .. },
      { "src": "203.0.113.9", "dport": 22, .. },
      { "src": "192.0.2.10", "dport": 22, .. },
    ],
  )
  // Independently calculated checksums for the first IPv4 and TCP headers.
  assert_eq(data[50:52].to_owned(), b"\x14\x7f")
  assert_eq(data[76:78].to_owned(), b"\x7c\x95")
}

///|
test "retain duplicates, direction and physical order despite reversed timestamps" {
  let a = b"\xc0\x00\x02\x01"
  let b = b"\xc6\x33\x64\x02"
  let first = datagram(a, b, 0U, 65535U)
  let reverse = datagram(b, a, 65535U, 0U)
  let data = capture_bytes([first, reverse, first])
  let unordered = data[:24].to_owned() + b"\x05" + data[25:].to_owned()
  guard queries(unordered).unwrap() is [x, y, z] else {
    fail("expected three records")
  }
  assert_eq(x, z)
  assert_true(
    x
    is {
      "src": "192.0.2.1",
      "dst": "198.51.100.2",
      "sport": 0,
      "dport": 65535,
      ..
    },
  )
  assert_true(
    y
    is {
      "src": "198.51.100.2",
      "dst": "192.0.2.1",
      "sport": 65535,
      "dport": 0,
      ..
    },
  )
}

///|
fn rejects(data : Bytes, record_number : Int32, code : String) -> Unit raise {
  assert_eq(queries(data), Err({ record_number, code, }))
}

///|
test "reject empty, unsupported and oversized batches" {
  let data = sample_pcap()
  rejects(b"", 0, "pcap_global_header_truncated")
  rejects(capture_bytes([]), 0, "empty_capture")
  rejects(
    data[:20].to_owned() + b"\x71" + data[21:].to_owned(),
    0,
    "link_type_unsupported",
  )
  let packet = data[40:80].to_owned()
  guard queries(capture_bytes(Array::make(256, packet))).unwrap()
    is Array(items) else {
    fail("expected an array")
  }
  assert_eq(items.length(), 256)
  rejects(capture_bytes(Array::make(257, packet)), 257, "capture_record_limit")
}

///|
test "report each physical record when a header or packet is cut short" {
  let data = sample_pcap()
  for i in 0..<4 {
    let start = 24 + i * 56
    for n in 1..<16 {
      rejects(
        data[:start + n].to_owned(),
        i + 1,
        "pcap_record_header_truncated",
      )
    }
    for n in 16..<56 {
      rejects(data[:start + n].to_owned(), i + 1, "pcap_packet_truncated")
    }
  }
  // MoonCap parses the entire container before decoding individual records.
  rejects(capture_bytes([b""]) + b"\x00", 2, "pcap_record_header_truncated")
}

///|
test "captured length, original length, snaplen and IP length must agree" {
  let data = sample_pcap()
  let packet = data[40:80].to_owned()
  for length in [b"\x27", b"\x29"] {
    rejects(
      data[:92].to_owned() + length + data[93:].to_owned(),
      2,
      "record_length_mismatch",
    )
  }
  rejects(
    data[:16].to_owned() + b"\x27\x00" + data[18:].to_owned(),
    1,
    "record_length_mismatch",
  )
  rejects(capture_bytes([packet, packet + b"\x00"]), 2, "ipv4_length_mismatch")
  rejects(
    capture_bytes([packet, packet[:39].to_owned()]),
    2,
    "ipv4_packet_truncated",
  )
}

///|
test "an invalid IPv4 or TCP checksum invalidates the entire batch" {
  let data = sample_pcap()
  let packet = data[40:80].to_owned()
  let bad_ip = packet[:10].to_owned() + b"\x00\x00" + packet[12:].to_owned()
  let bad_tcp = packet[:36].to_owned() + b"\x00\x00" + packet[38:].to_owned()
  rejects(capture_bytes([packet, bad_ip, packet]), 2, "ipv4_checksum")
  rejects(capture_bytes([packet, packet, bad_tcp]), 3, "tcp_checksum")
}

///|
test "never guess missing ports or silently skip unsupported records" {
  let packet = sample_pcap()[40:80].to_owned()
  rejects(capture_bytes([packet, b""]), 2, "raw_ip_truncated")
  rejects(capture_bytes([packet, b"\x60"]), 2, "ipv6_header_truncated")
  // Header-only datagrams with valid IPv4 checksums.
  let addresses = packet[12:20].to_owned()
  let header = b"\x45\x00\x00\x14\x00\x00\x00\x00\x40"
  let tcp = header + b"\x06\x14\x93" + addresses
  let udp = header + b"\x11\x14\x88" + addresses
  let fragment = b"\x45\x00\x00\x14\x00\x00\x20\x00\x40\x06\xf4\x92" + addresses
  rejects(capture_bytes([packet, tcp]), 2, "tcp_header_truncated")
  rejects(capture_bytes([packet, udp]), 2, "udp_header_truncated")
  rejects(capture_bytes([packet, fragment]), 2, "fragmented_datagram")
}
