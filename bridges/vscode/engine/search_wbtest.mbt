///|
fn search_lines(
  text : String,
  query : String,
  family~ : String = "ipv4",
) -> Array[Int32] raise {
  guard @json.parse(search_rules(text, family, query))
    is { "hits": Array(hits), .. } else {
    fail("expected search hits")
  }
  let lines = []
  for hit in hits {
    guard hit is { "range": { "line": Number(line, ..), .. }, .. } else {
      fail("missing hit location")
    }
    lines.push(line.to_int())
  }
  lines
}

///|
test "search only written selectors, including explicit wildcards and excluded operands" {
  let text =
    #|-A INPUT -p tcp -j ACCEPT
    #|-A INPUT -s 192.0.2.0/25 -p tcp --dport 22 -j ACCEPT
    #|-A INPUT ! -d 192.0.2.128/25 -p tcp --dport ! 22 -j REJECT
    #|-A INPUT --source 0.0.0.0/0 -p tcp --sport 0:65535 -j DROP
    #|-A INPUT -m comment --comment "-s 192.0.2.0/24 -p udp --dport 22" -j LOG
    #|-A INPUT -s 192.0.2.7 --dport BAD -j DROP
    #|-A INPUT ! -p udp -j RETURN
  assert_eq(search_lines(text, "192.0.2.7"), [1, 3])
  assert_eq(search_lines(text, "192.0.2.128"), [2, 3])
  assert_eq(search_lines(text, "192.0.2.0/24"), [1, 2, 3])
  assert_eq(search_lines(text, "203.0.113.5"), [3])
  assert_eq(search_lines(text, "  tcp\t22  INPUT reJect "), [2])
  assert_eq(search_lines(text, "192.0.2.7 22 ACCEPT"), [1])
  assert_eq(search_lines(text, "udp"), [6])
  assert_eq(search_lines(text, "tcp 23"), [3])
  assert_eq(search_lines(text, "udp ACCEPT"), [])
}

///|
test "IPv6 addresses and CIDRs use range overlap across either endpoint" {
  let text =
    #|-A INPUT -s 2001:db8:1::/48 -p udp --sport 53 -j ACCEPT
    #|-A OUTPUT --destination 2001:db8:2::2 -p ipv6-icmp -j DROP
    #|-A INPUT -j REJECT
  assert_eq(search_lines(text, "2001:DB8:1::ff 53", family="ipv6"), [0])
  assert_eq(search_lines(text, "2001:db8::/32", family="ipv6"), [0, 1])
  assert_eq(search_lines(text, "2001:db8:2::/64 icmpv6", family="ipv6"), [1])
  assert_eq(search_lines(text, "::1", family="ipv6"), [])
}

///|
test "port ranges include their ends, lists keep holes and terms combine by intersection" {
  let text =
    #|-A INPUT -p tcp -m multiport --dports 22,443,8000:8010 -j ACCEPT
    #|-A INPUT -p 6 --dport 2200 -j DROP
    #|-A INPUT -p udp --source-port 8010:8020 -j ACCEPT
    #|-A FORWARD -p udp -m multiport --ports 53,123 -j RETURN
  assert_eq(search_lines(text, "22"), [0])
  assert_eq(search_lines(text, "2200 TCP"), [1])
  assert_eq(search_lines(text, "8010"), [0, 2])
  assert_eq(search_lines(text, "tcp 23:442"), [])
  assert_eq(search_lines(text, "2200,8019-8021"), [1, 2])
  assert_eq(search_lines(text, "443 8003"), [0])
  assert_eq(search_lines(text, "123"), [3])
}

///|
test "chain and action search uses source order and exact directive selections" {
  let text = "\u{feff}\t-A INPUT -j Admin\r\n  -A Admin -j RETURN\r\n-I INPUT 1 -g Admin\r\n--append Admin -j DROP\r\n"
  assert_eq(search_lines(text, "admin"), [0, 1, 2, 3])
  assert_eq(search_lines(text, "admin goto"), [2])
  assert_eq(search_lines(text, "Admin jump"), [0])
  assert_eq(search_lines(text, "Adm"), [])
  assert_true(
    @json.parse(search_rules(text, "ipv4", "admin"))
    is {
      "hits": [
        { "range": { "line": 0, "start": 2, "end": 4, .. }, .. },
        { "range": { "line": 1, "start": 2, "end": 4, .. }, .. },
        { "range": { "line": 2, "start": 0, "end": 2, .. }, .. },
        { "range": { "line": 3, "start": 0, "end": 8, .. }, .. },
      ],
      ..
    },
  )
}

///|
test "search whole comment words but keep selectors and chain names structural" {
  let text =
    #|-A INPUT -m comment --comment "Office, Web-prod 办公网，SSH 443 192.0.2.1 tcp DROP admin output" -j ACCEPT
    #|-A INPUT -m comment --comment "Offices admintools" -p tcp --dport 443 -j DROP
    #|-A INPUT -g Admin
    #|-A Admin -s 192.0.2.0/24 -j RETURN
    #|# Office
    #|-A INPUT -j LOG --log-prefix "Office"
  assert_eq(search_lines(text, "office SSH accept"), [0])
  assert_eq(search_lines(text, "Web-PROD 办公网"), [0])
  assert_eq(search_lines(text, "offic"), [])
  assert_eq(search_lines(text, "tcp"), [1])
  assert_eq(search_lines(text, "443"), [1])
  assert_eq(search_lines(text, "192.0.2.1"), [3])
  assert_eq(search_lines(text, "drop"), [1])
  assert_eq(search_lines(text, "admin"), [2, 3])
  assert_eq(search_lines(text, "output"), [])
}

///|
test "invalid search terms and mismatched families never become wildcards" {
  let text = "-A INPUT -p tcp --dport 443 -j DROP"
  for
    word in [
      "",
      " \t",
      "!",
      "192.0.2.999",
      "192.0.2.0/33",
      "::1",
      "2001:db8:::",
      "65536",
      "-1",
      "443,65536",
      "100:99",
      "100-99",
      "tcp\nDROP",
      "a".repeat(4097),
    ] {
    assert_true(
      @json.parse(search_rules(text, "ipv4", word))
      is { "error": String(_), .. },
    )
  }
  assert_true(
    @json.parse(search_rules(text, "other", "tcp"))
    is { "error": String(_), .. },
  )
}

///|
test "search limits count real input bytes and physical lines including a final LF" {
  let rule = "-A INPUT -j ACCEPT\n"
  assert_eq(search_lines("\n".repeat(1999) + rule, "accept"), [1999])
  let full = ("#" + "🌙".repeat(2047) + "xx\n").repeat(32)
  assert_eq(search_lines(full, "input"), [])
  for
    text in [
      full + "\n",
      "\n".repeat(2000) + rule,
      "#".repeat(10239),
      "\r" + rule,
      "\u{0}" + rule,
    ] {
    assert_true(
      @json.parse(search_rules(text, "ipv4", "input"))
      is { "error": String(_), .. },
    )
  }
}
