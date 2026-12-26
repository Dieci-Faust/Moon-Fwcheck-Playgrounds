///|
priv suberror InputError {
  InvalidInput(String)
}

///|
/// Count raw bytes, including the optional leading UTF-8 BOM.
async fn read_report(
  reader : &@io.BinaryReader,
  remaining : Int32,
  candidate : Bool,
) -> (String, Int32) {
  let input = @buffer.Buffer()
  while reader.read() is Some(chunk) {
    if !candidate && chunk.length() > 16 * 1024 * 1024 - input.length() {
      raise InvalidInput("report_exceeds_16_mib")
    }
    if chunk.length() > remaining - input.length() {
      if candidate {
        raise InvalidInput("candidate_exceeds_32_mib")
      }
      raise InvalidInput("batch_exceeds_32_mib")
    }
    input.write_bytesview(chunk)
  }
  let text = @utf8.decode(input.to_bytes(), ignore_bom=true) catch {
    _ => raise InvalidInput("invalid_utf8")
  }
  if text.has_prefix("\u{feff}") {
    raise InvalidInput("duplicate_bom")
  }
  (text, input.length())
}

///|
async fn load(
  path : String,
  remaining : Int32,
  candidate : Bool,
) -> (String, Int32) {
  if path == "-" {
    return read_report(stdin, remaining, candidate)
  }
  let file = @fs.open(path, mode=ReadOnly)
  defer file.close()
  read_report(file, remaining, candidate)
}

///|
/// A zero index refers to the whole batch. Never echo a path or report.
fn[T] reject(index : Int32, code : String) -> T {
  eprintln("report \{index}: \{code}")
  @env.exit(2)
}

///|
async fn main {
  let args = @env.args()[1:]
  if args is ["--help"] {
    let help =
      #|Usage: merge [--verify MERGED] FILE [FILE ...]
      #|Merge 1-16 UTF-8 SARIF 2.1.0 reports (1-64 runs) in order. Use - once for stdin.
      #|Limits: 16 MiB per input, 32 MiB total, 32 MiB for MERGED. Includes BOM.
      #|Writes JSON to stdout. --verify prints OK on a match or exits 1 on a mismatch.
      #|Ignore whitespace and object key order. Array order and exact number tokens matter.
      #|Invalid inputs exit 2. Report 0 denotes the batch or MERGED.
    println(help)
    return
  }
  let verify = args is ["--verify", ..]
  let start = if verify { 2 } else { 0 }
  guard args.length() > start && args.length() - start <= 16 else {
    reject(0, "invalid_report_count")
  }
  let paths = args[start:]
  let mut uses_stdin = verify && args[1] == "-"
  for index, path in paths {
    if path == "-" {
      if uses_stdin {
        reject(index + 1, "duplicate_stdin")
      }
      uses_stdin = true
    } else if path == "--help" || path == "--verify" {
      reject(index + 1, "unexpected_option")
    }
  }
  let reports : Array[String] = []
  let mut remaining = 32 * 1024 * 1024
  for index, path in paths {
    let (text, size) = load(path, remaining, false) catch {
      InvalidInput(code) => reject(index + 1, code)
      _ => reject(index + 1, "read_error")
    }
    reports.push(text)
    remaining -= size
  }
  if verify {
    let (candidate, _) = load(args[1], 32 * 1024 * 1024, true) catch {
      InvalidInput(code) => reject(0, code)
      _ => reject(0, "read_error")
    }
    let matches = @sarif.verify(reports, candidate) catch {
      @sarif.Invalid(index, code) => reject(index, code)
    }
    if !matches {
      eprintln("report 0: evidence_mismatch")
      @env.exit(1)
    }
    println("OK")
    return
  }
  let result = @sarif.merge(reports) catch {
    @sarif.Invalid(index, code) => reject(index, code)
  }
  stdout.text.write(result + "\n") catch {
    _ => reject(0, "write_error")
  }
}
