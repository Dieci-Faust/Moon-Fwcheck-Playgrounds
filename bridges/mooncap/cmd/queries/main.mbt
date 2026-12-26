///|
fn[T] reject(record_number : Int32, code : String) -> T {
  eprintln("record \{record_number}: \{code}")
  @env.exit(2)
}

///|
async fn main {
  guard @env.args().length() == 1 else { reject(0, "expected_stdin_only") }
  let input = @buffer.Buffer()
  while (stdin.read() catch { _ => reject(0, "stdin_read_error") })
        is Some(chunk) {
    if chunk.length() > 1024 * 1024 - input.length() {
      reject(0, "input_exceeds_1_mib")
    }
    input.write_bytesview(chunk)
  }
  match @bridge.queries(input.to_bytes()) {
    Ok(items) => stdout.text.write(items.stringify() + "\n")
    Err(error) => reject(error.record_number, error.code)
  }
}
