///|
const FILE_LIMIT = 262144

///|
fn[T] fatal(message : String) -> T {
  // Do not emit terminal escapes or bidi controls from input diagnostics.
  let out = StringBuilder()
  for c in message {
    let v = c.to_int()
    if v < 32 || v > 126 {
      out.write_string("\\u{" + v.to_string(radix=16) + "}")
    } else {
      out.write_char(c)
    }
  }
  eprintln("p23: \{out.to_string()}")
  @env.exit(2)
}

///|
#cfg(target="wasm")
async fn load(path : String, side : String) -> Bytes {
  guard @fs.kind(path, follow_symlink=true) is Regular else {
    fatal("\{side}: expected a regular file")
  }
  let handle = @fs.open(path, mode=ReadOnly)
  defer handle.close()
  let len = handle.size()
  guard handle.kind() is Regular && len >= 0L && len <= FILE_LIMIT.to_int64() else {
    fatal("\{side}: expected a regular file up to \{FILE_LIMIT} bytes")
  }
  let bytes = handle.read_exactly(len.to_int())
  let extra = FixedArray::make(1, b'\x00')
  guard handle.read_into(extra.mut_view()) == 0 else {
    fatal("\{side}: file grew while reading")
  }
  bytes
}

///|
/// Bound reads on Node too. A short read or one byte beyond the size
/// from the opened descriptor invalidates the entire input.
#cfg(target="js")
extern "js" fn read_bounded(path : String, cap : Int32) -> Bytes =
  #| (path, cap) => {
  #|   const fs = process.getBuiltinModule("fs")
  #|   try {
  #|     const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK)
  #|     try {
  #|       const stat = fs.fstatSync(fd)
  #|       if (!stat.isFile() || stat.size > cap) return Buffer.alloc(0)
  #|       const buf = Buffer.alloc(stat.size + 1)
  #|       let used = 0
  #|       while (used < buf.length) {
  #|         const n = fs.readSync(fd, buf, used, buf.length - used, null)
  #|         if (n === 0) break
  #|         used += n
  #|       }
  #|       if (used === stat.size) return buf.subarray(0, used)
  #|     } finally { fs.closeSync(fd) }
  #|   } catch {}
  #|   return Buffer.alloc(0)
  #| }

///|
#cfg(target="js")
#warnings("-unused_async")
async fn load(path : String, side : String) -> Bytes {
  let bytes = read_bounded(path, FILE_LIMIT)
  guard bytes.length() > 0 else {
    fatal(
      "\{side}: expected a readable nonempty file up to \{FILE_LIMIT} bytes",
    )
  }
  bytes
}

///|
fn number(s : String) -> Int32 {
  guard s.length() > 0 && s.length() <= 6 else { fatal("invalid budget") }
  let mut n = 0
  for c in s {
    guard c >= '0' && c <= '9' else { fatal("invalid budget") }
    n = n * 10 + c.to_int() - 48
  }
  n
}

///|
#cfg(target="wasm")
const OFFSET = 1

///|
#cfg(target="js")
const OFFSET = 2

///|
#cfg(target="wasm")
fn incomplete() -> Unit {
  @env.exit(3)
}

///|
/// Allow pending writes to the pipe to drain.
#cfg(target="js")
extern "js" fn incomplete() -> Unit =
  #| () => { process.exitCode = 3 }

///|
async fn main {
  let args = @env.args()[OFFSET:]
  let budget : Budget = match args {
    [_, _] => { regions: 256, total: 50000, steps: 10000, }
    [_, _, r, t, s] =>
      { regions: number(r), total: number(t), steps: number(s), }
    _ => fatal("usage: p23 OLD.v4 NEW.nft [maxRegions maxTotalSteps maxSteps]")
  }
  let old = load(args[0], "iptables") catch {
    _ => fatal("iptables: cannot read")
  }
  let new = load(args[1], "nft") catch { _ => fatal("nft: cannot read") }
  let result = audit(old, new, budget) catch {
    Failure(message) => fatal(message)
  }
  println(result.render(budget))
  if result.unknown > 0 {
    incomplete()
  }
}
