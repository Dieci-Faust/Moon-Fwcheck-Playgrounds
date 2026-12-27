"""Compare both backends and the file/pipe command to hand-written packet evidence."""

import json
import subprocess
import tempfile
from pathlib import Path


def check_replay(module, report, queries):
    fixtures = module / "fixtures"
    capture = module.parent / "mooncap/fixtures"
    packets = capture / "packets.json"
    reference = capture / "after.v4"
    expected = (fixtures / "expected.txt").read_bytes()
    if report != expected:
        raise SystemExit("nftcheck demo differs from the hand-written packet paths")
    if json.loads(queries) != json.loads(packets.read_bytes()):
        raise SystemExit("MoonCap queries differ from the four hand-written tuples")
    wasm = module / "_build/wasm/release/build/cmd/compare/compare.wasm"

    def invoke(*args, stdin=b"", output=None, error=None):
        result = subprocess.run(["moonrun", wasm, "--", *args], input=stdin, cwd=module,
                                capture_output=True, timeout=30)
        if error is None:
            ok = result.returncode == 0 and result.stdout == output and not result.stderr
        else:
            ok = (result.returncode == 2 and not result.stdout and
                  len(result.stderr.splitlines()) == 1 and error in result.stderr)
        if not ok:
            raise SystemExit(f"nftcheck command mismatch: expected {error or b'success'}, "
                             f"got exit {result.returncode}, stderr {result.stderr[:200]!r}")

    samples = {}
    for section in expected.split(b"[")[1:]:
        name, body = section.split(b"]\n", 1)
        samples[name.decode()] = body
    if list(samples) != ["input.nft", "multichain.nft", "tied.nft"]:
        raise SystemExit("Expected a single, ordered and tied ruleset")
    for name, body in samples.items():
        invoke(fixtures / name, packets, reference, output=body)
        invoke(fixtures / name, "-", reference, stdin=queries, output=body)

    single = fixtures / "input.nft"
    args = (single, "-", reference)
    invoke(*args, stdin=b"\xef\xbb\xbf" + queries, output=samples["input.nft"])
    invoke(*args, stdin=queries.replace(b"192.0.2.10", b"192.0.2.256"),
           error=b"invalid packets[3].src")
    invoke(*args, stdin=queries.replace(b"6379", b"6379.0000000000000001"),
           error=b"invalid packets[0].dport")
    invoke(*args, stdin=queries.replace(b'"tcp"', b'"udp"', 1),
           error=b"unsupported packets[0].proto")
    invoke(*args, stdin=b"\xff", error=b"invalid UTF-8 in packets")
    invoke(*args, stdin=b" " * 6_291_460, error=b"unsupported packets")
    invoke(single, "-", module.parent / "policy/fixtures/four/before-unknown.v4",
           stdin=queries.replace(b"192.0.2.10", b"192.0.2.1"),
           error=b"incomplete iptables:3 packets[3]")
    invoke("-", packets, reference, error=b"usage")
    invoke(*args, "extra", error=b"usage")
    invoke(fixtures, packets, reference, error=b"regular file")
    # A readable iptables file in the nft slot must fail at the *filter line.
    invoke(reference, packets, reference, error=b"invalid nft:2:")
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "input with spaces.nft"
        invoke(path, packets, reference, error=b"cannot read nft")
        path.write_bytes(single.read_bytes().replace(b"\n", b"\r\n"))
        invoke(path, packets, reference, output=samples["input.nft"])
        path.write_bytes(b" " * 6_291_460)
        invoke(path, packets, reference, error=b"unsupported nft")
    print("PASS 12 nft paths via demo, files and MoonCap stdin; invalid batches produce no rows")
