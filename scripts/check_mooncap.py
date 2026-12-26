"""Replay MoonCap output offline against the checksum-pinned Moon-Fwcheck CLI."""

import json
import subprocess

from fwcheck_cli import verified_cli


def stdin_cases():
    # Independent fixed vector: big-endian classic PCAP, one synthetic IPv4/TCP header.
    header = bytes.fromhex("a1b2c3d4 00020004 00000000 00000000 0000ffff 00000065")
    record = bytes.fromhex(
        "00000000 00000000 00000028 00000028 "
        "45000028 00000000 4006147f cb007109 c6336414 "
        "a41018eb 00000000 00000000 50021000 7c950000"
    )
    query = b'{"src":"203.0.113.9","dst":"198.51.100.20","proto":"tcp","sport":42000,"dport":6379}'
    yield header + record * 2, b"[" + query + b"," + query + b"]"
    yield header + record + record[:-1], None
    yield header + record * 257, None
    yield b"", None
    yield bytes(1024 * 1024 + 1), None


def check_replay(module, data, path):
    reference = (module / "fixtures/packets.json").read_bytes()
    queries = json.loads(data)
    if queries != json.loads(reference) or len(queries) != 4:
        raise SystemExit("Decoded queries differ from the four ordered upstream queries")
    cli = verified_cli(module, path)

    def compare(payload):
        return subprocess.run(
            ["moonrun", str(cli), "--", "compare", "fixtures/before.v4", "fixtures/after.v4", "-"],
            cwd=module, input=payload, stdout=subprocess.PIPE, timeout=60, check=True,
        ).stdout

    actual = compare(data)
    if actual != compare(reference):
        raise SystemExit("Decoded and reference queries produced different reports")
    report = json.loads(actual)
    expected = [
        ("verdictChanged", "DROP", 7),
        ("same", "ACCEPT", 6),
        ("verdictChanged", "DROP", 3),
        ("pathChanged", "ACCEPT", 8),
    ]
    if report["summary"] != {"verdictChanged": 2, "same": 1, "pathChanged": 1, "undecided": 0}:
        raise SystemExit("Unexpected compare summary")
    for index, (query, packet, answer) in enumerate(zip(queries, report["packets"], expected, strict=True)):
        left, right = packet["left"], packet["right"]
        observed = packet["classification"], right["outcome"]["verdict"], right["stopSpan"]["line"]
        if packet["index"] != index or observed != answer:
            raise SystemExit(f"Unexpected comparison at record {index + 1}: {observed}")
        if left["outcome"]["verdict"] != "ACCEPT" or left["stopSpan"]["line"] != 6:
            raise SystemExit(f"Unexpected original verdict at record {index + 1}")
        print(f"#{index + 1} {query['src']} -> TCP/{query['dport']}: "
              f"ACCEPT L6 -> {answer[1]} L{answer[2]} ({answer[0]})")
    last = report["packets"][3]
    first = last["firstDifference"]
    if (first["index"], first["left"]["span"]["line"], first["right"]["span"]["line"]) != (0, 6, 6):
        raise SystemExit("The final packet should diverge at step 0, line 6 on each side")
    print("PASS MoonCap and reference queries produced byte-identical v0.3.0 compare reports")
