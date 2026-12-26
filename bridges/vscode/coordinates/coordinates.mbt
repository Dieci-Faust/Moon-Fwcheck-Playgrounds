///|
/// Zero-based VS Code positions. The end is exclusive.
#derive(ToJson, Eq, Debug)
pub struct Selection {
  line : Int32
  start : Int32
  end : Int32
}

///|
struct Lines {
  rows : Array[Row]
}

///|
/// Code point and UTF-16 offsets agree until the first supplementary
/// character. Store only the UTF-16 boundaries after that common prefix.
priv struct Row {
  length : Int32
  tail : Array[Int32]
}

///|
fn Row::utf16(self : Row, boundary : Int32) -> Int32 {
  let prefix = self.length - self.tail.length()
  if boundary <= prefix {
    boundary
  } else {
    self.tail[boundary - prefix - 1]
  }
}

///|
/// Index the exact document passed to Moon-Fwcheck, including any leading BOM.
/// CRLF, LF and CR each end one row. Even an empty document has a first row.
pub fn index(text : String) -> Lines {
  let rows : Array[Row] = []
  let mut length = 0
  let mut units = 0
  let mut tail : Array[Int32] = []
  let mut after_cr = false
  for c in text {
    if c == '\n' && after_cr {
      after_cr = false
      continue
    }
    after_cr = c == '\r'
    if after_cr || c == '\n' {
      rows.push({ length, tail, })
      length = 0
      units = 0
      tail = []
    } else {
      length += 1
      units += c.utf16_len()
      if units != length {
        tail.push(units)
      }
    }
  }
  rows.push({ length, tail, })
  { rows, }
}

///|
/// Convert a one-based, single-line span in code points. Check bounds before
/// adding the length, allowing an empty selection at the end of the line.
pub fn Lines::locate(self : Lines, span : @fw.SourceSpan) -> Selection? {
  guard span.line > 0 && span.col > 0 && span.len >= 0 else { return None }
  let line = span.line - 1
  guard self.rows.get(line) is Some(row) else { return None }
  let start = span.col - 1
  guard start <= row.length && span.len <= row.length - start else {
    return None
  }
  Some({ line, start: row.utf16(start), end: row.utf16(start + span.len), })
}
