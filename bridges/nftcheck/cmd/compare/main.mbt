///|
/// Allow three UTF-8 bytes per UTF-16 unit plus one BOM, as in moon-nftcheck.
const MAX_BYTES = 6_291_459

///|
fn[T] fatal(message : String) -> T {
  let line = StringBuilder()
  for ch in message {
    if ch.is_printable() {
      line.write_char(ch)
    } else {
      line.write_string(ch.escape(quote=false))
    }
  }
  eprintln("compare: \{line.to_string()}")
  @env.exit(2)
}

///|
async fn read_bytes(path : String, source : String) -> Bytes {
  let limit = "unsupported \{source}: input exceeds \{MAX_BYTES} bytes"
  if path == "-" {
    let input = @buffer.Buffer()
    while stdin.read() is Some(chunk) {
      if chunk.length() > MAX_BYTES - input.length() {
        fatal(limit)
      }
      input.write_bytesview(chunk)
    }
    return input.to_bytes()
  }
  guard @fs.kind(path, follow_symlink=true) is Regular else {
    fatal("expected regular file for \{source}")
  }
  let file = @fs.open(path, mode=ReadOnly)
  defer file.close()
  guard file.kind() is Regular else {
    fatal("expected regular file for \{source}")
  }
  let size = file.size()
  guard size >= 0L && size <= MAX_BYTES.to_int64() else { fatal(limit) }
  let data = file.read_exactly(size.to_int())
  // Do not compare only a prefix if the file grew during the read.
  let probe = FixedArray::make(1, b'\x00')
  guard file.read_into(probe.mut_view()) == 0 else {
    fatal("\{source} changed while reading")
  }
  data
}

///|
async fn read_text(path : String, source : String) -> String {
  let bytes = read_bytes(path, source) catch {
    _ => fatal("cannot read \{source}")
  }
  @utf8.decode(bytes, ignore_bom=true) catch {
    _ => fatal("invalid UTF-8 in \{source}")
  }
}

///|
async fn main {
  guard @env.args() is [_, nft_path, packets_path, iptables_path] &&
    nft_path != "-" &&
    iptables_path != "-" else {
    fatal("usage: compare <file.nft> <packets.json|-> <after.v4>")
  }
  let nft = read_text(nft_path, "nft")
  let packets = read_text(packets_path, "packets")
  let iptables_v4 = read_text(iptables_path, "iptables")
  let report = @replay.compare(nft, packets, iptables_v4~) catch {
    err => fatal(@nft.Problem::to_string(err))
  }
  println(report)
}
