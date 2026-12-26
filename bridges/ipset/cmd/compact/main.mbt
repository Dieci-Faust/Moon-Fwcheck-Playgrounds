///|
priv suberror InputError {
  Invalid(String)
}

///|
async fn read_list(reader : &@io.BinaryReader) -> Array[String] {
  let buffer = @buffer.Buffer()
  while reader.read() is Some(chunk) {
    if chunk.length() > 65536 - buffer.length() {
      raise Invalid("input exceeds 65536 bytes")
    }
    buffer.write_bytesview(chunk)
  }
  let text = @utf8.decode(buffer.to_bytes(), ignore_bom=true) catch {
    _ => raise Invalid("expected UTF-8")
  }
  let lines = text.replace_all(old="\r\n", new="\n")
  if lines.contains("\r") {
    raise Invalid("expected LF or CRLF")
  }
  let items = []
  let mut count = 0
  for line in lines.strip_suffix("\n").unwrap_or(lines[:]).split("\n") {
    count += 1
    if count > 1024 {
      raise Invalid("input exceeds 1024 lines")
    }
    if !line.trim(chars=" \t").is_empty() {
      items.push(line.to_owned())
    }
  }
  if items.is_empty() {
    raise Invalid("expected at least one network CIDR")
  }
  items
}

///|
async fn main {
  if @env.args().length() != 1 {
    eprintln("compact: expected stdin only")
    @env.exit(2)
  }
  // Finish validation before writing anything to stdout.
  let result = @example.compact(read_list(stdin)) catch {
    err => {
      let message = match err {
        Invalid(message) => message
        @ipset.HostBitsSet(_) => "network CIDR has nonzero host bits"
        @ipset.InvalidRange(_) => "use only one address family per list"
        @ipset.IpError::_ => "invalid network CIDR"
        _ => "failed to read stdin"
      }
      eprintln("compact: \{message}")
      @env.exit(2)
    }
  }
  println(result.join("\n"))
}
