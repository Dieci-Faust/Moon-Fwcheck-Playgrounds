"""Independent reference for the two small, homogeneous address lists in P2."""

from ipaddress import collapse_addresses, ip_network
from random import Random


def expect(label, actual, expected):
    if actual != expected:
        raise SystemExit(f"{label}: expected {expected!r}, got {actual!r}")


def check_case(case, window, destination):
    network = ip_network(window)
    label = f"ipv{network.version}"
    base = network.network_address
    sources = [base + offset for offset in range(-1, 9)]
    expect(label, (case["family"], case["window"], case["destination"]),
           (label, window, destination))
    expect(f"{label} sources", case["sources"], list(map(str, sources)))

    # The original list intentionally repeats a pair and leaves address 6 out.
    original = [ip_network((base + i, network.max_prefixlen - bits))
                for i, bits in [(0, 1), (2, 1), (2, 1), (4, 0), (5, 0), (7, 0)]]
    compact = list(collapse_addresses(original))
    steps = {}
    for side, ranges, codes in [("before", original, ["FW002"]), ("after", compact, [])]:
        info = case[side]
        expect(f"{label} {side} CIDRs", info["cidrs"], list(map(str, ranges)))
        expect(f"{label} {side} count", info["count"], len(ranges))
        expect(f"{label} {side} diagnostics", info["diagnostics"], codes)
        steps[side] = []
        for row, port in zip(case["byPort"], [443, 80], strict=True):
            expect(f"{label} port", row["port"], port)
            verdicts = []
            for source in sources:
                # A miss visits every rule plus the default DROP at chain end.
                match = next((i for i, net in enumerate(ranges, 1)
                              if port == 443 and source in net), None)
                steps[side].append(match or len(ranges) + 1)
                verdicts.append("ACCEPT" if match else "DROP")
            expect(f"{label} {side} TCP/{port}", row[side], verdicts)

    before, after = steps["before"], steps["after"]
    expect(f"{label} checks", case["checks"], {
        "total": 20, "known": 20, "unknown": 0, "different": 0,
        "stepCountChanged": sum(a != b for a, b in zip(before, after, strict=True)),
        "beforeSteps": sum(before), "afterSteps": sum(after),
    })
    print(f"PASS {label}: {len(original)} -> {len(compact)} CIDRs, "
          f"20/20 verdicts, {sum(before)} -> {sum(after)} trace steps")


def check_compaction(report):
    v4, v6 = report["cases"]
    check_case(v4, "192.0.2.8/29", "198.51.100.20")
    check_case(v6, "2001:db8::8/125", "2001:db8:1::20")
    expect("order counterexample", report["counterexample"], {
        "source": "192.0.2.10", "port": 443,
        "before": "DROP", "after": "ACCEPT", "beforeLine": 4, "afterLine": 3,
    })
    print("PASS negative control: merging across an exception changes DROP to ACCEPT")


def stdin_cases():
    yield b"\xef\xbb\xbf192.0.2.10/31\r\n\r\n192.0.2.8/31", b"192.0.2.8/30"
    yield b"2001:db8::1/128\n2001:db8::/128\n", b"2001:db8::/127"
    item = b"192.0.2.0/24\n"
    yield item * 1024, item
    yield item * 1025, None
    yield item + b" " * (65536 - len(item)), item
    yield item + b" " * (65537 - len(item)), None
    for invalid in (b"", b"\t\n", b"192.0.2.10/24", item + b"2001:db8::/32",
                    item + b"invalid", item + b"\xff", item + b"\r"):
        yield invalid, None

    # Unsorted, overlapping subnets with holes, confined to documentation space.
    rng = Random(2304)
    for window in ("192.0.2.0/24", "2001:db8::/112"):
        base = ip_network(window)
        for count in (1, 31, 127, 1024):
            nets = [
                ip_network((base[rng.randrange(base.num_addresses)],
                            base.max_prefixlen - rng.randrange(4)), strict=False)
                for _ in range(count)
            ]
            payload = "\n".join(map(str, nets)).encode()
            expected = "\n".join(map(str, collapse_addresses(nets))).encode()
            yield payload, expected
