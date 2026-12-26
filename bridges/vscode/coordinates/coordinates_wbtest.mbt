///|
test "CRLF, LF and CR end rows without extending a selection" {
  let lines = index("A\r\n\nB\rC\r\r\n")
  for i, length in [1, 0, 1, 1, 0, 0] {
    assert_eq(
      lines.locate(@fw.SourceSpan::new(i + 1, 1, length)),
      Some({ line: i, start: 0, end: length, }),
    )
    assert_eq(lines.locate(@fw.SourceSpan::new(i + 1, length + 1, 1)), None)
  }
  assert_eq(lines.locate(@fw.SourceSpan::new(7, 1, 0)), None)
}

///|
test "empty documents and final empty lines accept only a zero-width span" {
  for i, text in ["", "\n", "\r\n\r"] {
    let lines = index(text)
    assert_eq(
      lines.locate(@fw.SourceSpan::new(i + 1, 1, 0)),
      Some({ line: i, start: 0, end: 0, }),
    )
    assert_eq(lines.locate(@fw.SourceSpan::new(i + 1, 2, 0)), None)
    assert_eq(lines.locate(@fw.SourceSpan::new(i + 1, 1, 1)), None)
    assert_eq(lines.locate(@fw.SourceSpan::new(i + 2, 1, 0)), None)
  }
}

///|
test "all boundaries count BOM, tab, combining marks, ZWJ and surrogate pairs" {
  let lines = index("\u{feff}中\te\u{301}👩\u{200d}💻x\n😀😀z")
  let boundaries = [0, 1, 2, 3, 4, 5, 7, 8, 10, 11]
  for first, start in boundaries {
    for last in first..<boundaries.length() {
      assert_eq(
        lines.locate(@fw.SourceSpan::new(1, first + 1, last - first)),
        Some({ line: 0, start, end: boundaries[last], }),
      )
    }
  }
  assert_eq(
    lines.locate(@fw.SourceSpan::new(2, 2, 2)),
    Some({ line: 1, start: 2, end: 5, }),
  )
  assert_true(
    ToJson::to_json(lines.locate(@fw.SourceSpan::new(2, 2, 2)).unwrap())
    is { "line": 1, "start": 2, "end": 5, .. },
  )
}

///|
test "reject negative, overflowing and out-of-range spans without clipping" {
  let lines = index("😀x\nok")
  for
    (line, col, len) in [
      (0, 1, 0),
      (1, 0, 0),
      (1, 1, -1),
      (-2147483648, 1, 0),
      (1, -2147483648, 0),
      (1, 1, -2147483648),
      (2147483647, 1, 0),
      (1, 2147483647, 1),
      (1, 2, 2147483647),
      (1, 4, 0),
      (1, 3, 1),
      (1, 2, 2),
    ] {
    assert_eq(lines.locate(@fw.SourceSpan::new(line, col, len)), None)
  }
}

///|
test "the published lexer counts code points in and before a quoted token" {
  let text = "# comment\r\n\t\"中😀\" BAD"
  let lines = index(text)
  let tokens = @fw.lex_iptables(text).tokens
  assert_eq(lines.locate(tokens[0].span), Some({ line: 1, start: 1, end: 6, }))
  assert_eq(lines.locate(tokens[1].span), Some({ line: 1, start: 7, end: 10, }))
}
