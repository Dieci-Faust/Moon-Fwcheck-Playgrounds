///|
/// Four independent synthetic IPv4/TCP headers, in the example's query order.
pub fn sample_pcap() -> Bytes {
  let outside = b"\xcb\x00\x71\x09" // 203.0.113.9
  let management = b"\xc0\x00\x02\x0a" // 192.0.2.10
  let service = b"\xc6\x33\x64\x14" // 198.51.100.20
  capture_bytes([
    datagram(outside, service, 42000U, 6379U),
    datagram(outside, service, 42000U, 443U),
    datagram(outside, service, 42000U, 22U),
    datagram(management, service, 42000U, 22U),
  ])
}

///|
fn datagram(src : Bytes, dst : Bytes, sport : UInt32, dport : UInt32) -> Bytes {
  // 20-byte IPv4 header, no options, total length 40, TTL 64, TCP.
  let header = b"\x45\x00\x00\x28\x00\x00\x00\x00\x40\x06"
  let sum = @net.internet_checksum((header + b"\x00\x00" + src + dst)[:])
  let ip = header + be16(sum) + src + dst
  // Bare TCP header, SYN, window 4096. No application data.
  let tcp = be16(sport) +
    be16(dport) +
    Bytes::make(8, b'\x00') +
    b"\x50\x02\x10\x00"
  ip +
  tcp +
  be16(transport_checksum(src, dst, 6U, tcp + Bytes::make(4, b'\x00'))) +
  b"\x00\x00"
}

///|
fn capture_bytes(packets : Array[Bytes]) -> Bytes {
  let out = @buffer.Buffer()
  out.write_bytesview(b"\xd4\xc3\xb2\xa1\x02\x00\x04\x00") // little-endian PCAP 2.4
  out.write_int64_le(0L)
  out.write_int_le(65535)
  out.write_int_le(101) // LINKTYPE_RAW
  for index, packet in packets {
    out.write_int_le(index)
    out.write_int_le(0)
    out.write_int_le(packet.length())
    out.write_int_le(packet.length())
    out.write_bytesview(packet)
  }
  out.to_bytes()
}
