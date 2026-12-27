///|
test "validate generated evidence before key loss or number rounding" {
  let duplicate =
    #|{"runs":[{"same":1,"\u0073ame":0}]}
  assert_true(evidence_error(duplicate).contains("重复字段"))
  for number in ["1.0000000000000001", "1e-600", "9007199254740993", "-0"] {
    assert_eq(
      evidence_error("{\"packetIndex\":[\{number}]}"),
      "中的数字必须是精确整数",
    )
  }
  let valid =
    #|[{"same":0, "text":"1e-600 🌙"}, {"\u0073ame":9007199254740991}]
  assert_eq(evidence_error(valid), "")
}

///|
test "bound evidence nesting independently of the host JSON parser" {
  let values =
    #|1,"\"[[[[{\\"
  assert_eq(evidence_error("[".repeat(128) + values + "]".repeat(128)), "")
  assert_eq(evidence_error("[".repeat(129) + "]".repeat(129)), "嵌套过深")
  assert_true(evidence_error("{").contains("不是有效的 JSON"))
}
