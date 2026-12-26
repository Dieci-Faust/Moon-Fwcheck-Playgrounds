"""Contrast four packet samples with a reproducible, exhaustive policy example."""

import argparse
import ipaddress
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from check_replay import FILES, check_bundle, digest
from fwcheck_cli import verified_cli


ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "bridges/policy/fixtures"
FOUR = FIXTURES / "four"
P3 = ROOT / "bridges/mooncap/fixtures"
EVIDENCE = ("replay.json", "requirements.json", "before.verify.json",
            "after.verify.json", "projection.json")

# Handwritten verdict, stop line and ordered (event, line) steps for each
# address. The first counterexample and the first regression are distinct.
OLD_DROP = ("DROP", 2, [("skipped", 3), ("endOfChain", 2)])
OLD_ACCEPT = ("ACCEPT", 3, [("matched", 3)])
NEW_DROP = ("DROP", 2, [("endOfChain", 2)])
FOUR_PATHS = {
    "192.0.2.0": (OLD_DROP, NEW_DROP),
    "192.0.2.1": (OLD_DROP, NEW_DROP),
    "192.0.2.2": (OLD_ACCEPT, NEW_DROP),
    "192.0.2.3": (OLD_ACCEPT, NEW_DROP),
}


def require(ok, message):
    if not ok:
        raise SystemExit(f"Policy: {message}")


def read(folder, name):
    return json.loads((folder / name).read_bytes())


def requirement(src="192.0.2.0/24", port=22, expect="ACCEPT"):
    return dict(src=src, dst="198.51.100.20", proto="tcp", sport=42000, dport=port, expect=expect)


def check_samples(cli):
    original = (P3 / "after.v4").read_bytes()
    require((FIXTURES / "before.v4").read_bytes() == original, "unexpected original policy")
    narrowed = original.replace(b"192.0.2.0/24", b"192.0.2.0/25")
    # The modified example also records its provenance in the first comment.
    require((FIXTURES / "after.v4").read_bytes().splitlines()[1:] == narrowed.splitlines()[1:],
            "unexpected policy edit")
    result = subprocess.run(
        ["moonrun", cli, "--", "compare", "before.v4", "after.v4", "-"],
        cwd=FIXTURES, input=(P3 / "packets.json").read_bytes(),
        stdout=subprocess.PIPE, check=True, timeout=60,
    )
    pairs = json.loads(result.stdout)["packets"]
    require([p["classification"] for p in pairs] == ["same"] * 4, "P3 packet baseline")
    print("PASS all four P3 packet samples miss the /24 to /25 change")


def check_demo(folder):
    require(read(folder, "policy.json") == {
        "format": "moon-fwcheck-policy/v1",
        "sha256": {name: digest(folder / name) for name in EVIDENCE},
    }, "policy manifest or hashes")
    declarations = [requirement(), requirement(port=443), requirement("203.0.113.0/24", 22, "NO_ACCEPT")]
    require(read(folder, "requirements.json") == declarations, "unexpected declarations")
    projection = read(folder, "projection.json")
    require(projection["summary"] == {"proven": 2, "violated": 1, "unknown": 0}, "summary")
    for side in ("before", "after"):
        report = read(folder, f"{side}.verify.json")
        rows = zip(declarations, report["checks"], projection["checks"], strict=True)
        for i, (req, check, projected) in enumerate(rows):
            changed = i == 0 and side == "after"
            status = "VIOLATED" if changed else "PROVEN"
            lost = ["192.0.2.128/25"] if changed else []
            require(check["status"] == status and check["index"] == i, "range proof")
            require(projected[side] == {"status": status, "violated": lost, "undecided": []},
                    f"{side} projected address sets")
            if side == "after":
                require(projected["regressed"] == lost, "regressed sources")
                chosen = check["regions"][projected["regionIndex"]]
                require(chosen["src"][0] == projection["packets"][i]["src"], "representative region")
                if changed:
                    require(check["counterexample"] == projected["regionIndex"], "counterexample index")
            # Each address, including both endpoints, belongs to exactly one region.
            for addr in ipaddress.ip_network(req["src"]):
                parts = [r for r in check["regions"]
                         if ipaddress.ip_address(r["src"][0]) <= addr <= ipaddress.ip_address(r["src"][1])]
                drop = i == 2 or (changed and int(addr) % 256 >= 128)
                require(len(parts) == 1 and parts[0]["actual"] == ("DROP" if drop else "ACCEPT"),
                        f"{side} check {i}, unexpected coverage at {addr}")

    packets = [{k: v for k, v in req.items() if k != "expect"} for req in declarations]
    for packet in packets:
        packet["src"] = str(ipaddress.ip_network(packet["src"]).network_address)
    packets[0]["src"] = "192.0.2.128"
    require(projection["packets"] == packets, "unexpected representative packets")
    pair, _, _ = check_bundle(folder, packets, {
        "verdictChanged": 1, "pathChanged": 0, "same": 2, "undecided": 0,
    })
    for side, run, verdict, line in zip(("left", "right"), pair["runs"],
                                       ("ACCEPT", "DROP"), (8, 3), strict=True):
        rows = [r["properties"] for r in run["results"] if r["ruleId"] == "TRACE001"]
        require([r["packetIndex"] for r in rows] == [0, 1, 2], "representative order")
        first = rows[0]
        require(first["packet"]["sourceIp"] == "192.0.2.128" and
                first["outcome"]["verdict"] == verdict and first["stopSpan"]["line"] == line and
                first["firstDifference"][side]["span"]["line"] == 8, "wrong witness path")
    print("PASS 3 x 256 addresses per policy, SSH 192.0.2.128: ACCEPT L8 -> DROP L3")


def check_four_replay(folder, src):
    query = requirement(src)
    del query["expect"]
    paths = FOUR_PATHS[src]
    changed = paths[0][0] != paths[1][0]
    pair, _, _ = check_bundle(folder, [query], {
        "verdictChanged": int(changed), "pathChanged": int(not changed), "same": 0, "undecided": 0,
    })
    for run, expected in zip(pair["runs"], paths, strict=True):
        row, = [r for r in run["results"] if r["ruleId"] == "TRACE001"]
        props = row["properties"]
        locations = row["codeFlows"][0]["threadFlows"][0]["locations"]
        steps = [(step["properties"]["event"]["kind"],
                  step["location"]["physicalLocation"]["region"]["startLine"]) for step in locations]
        require(props["packetIndex"] == 0 and props["packet"]["sourceIp"] == src and
                (props["outcome"]["verdict"], props["stopSpan"]["line"], steps) == expected,
                f"unexpected replay path at {src}")


def check_four(folder):
    require(read(folder, "requirements.json") == [requirement("192.0.2.0/30")], "four-address request")
    for i, side in enumerate(("before", "after")):
        check, = read(folder, f"{side}.verify.json")["checks"]
        require(check["status"] == "VIOLATED" and check["counterexample"] == 0,
                f"{side} counterexample")
        for src, paths in FOUR_PATHS.items():
            addr = ipaddress.ip_address(src)
            part, = [r for r in check["regions"]
                     if ipaddress.ip_address(r["src"][0]) <= addr <= ipaddress.ip_address(r["src"][1])]
            trace = part["trace"]
            steps = [(s["event"]["kind"], s["span"]["line"]) for s in trace["steps"]]
            require(trace["packet"]["sourceIp"] == part["src"][0] and
                    part["actual"] == trace["outcome"]["verdict"] and
                    (part["actual"], trace["stopSpan"]["line"], steps) == paths[i],
                    f"{side} range path at {src}")

    projection = read(folder, "projection.json")
    row, = projection["checks"]
    require(row["before"]["violated"] == ["192.0.2.0/31"] and
            row["after"]["violated"] == ["192.0.2.0/30"] and
            row["regressed"] == ["192.0.2.2/31"], "existing violation counted as a regression")
    require(row["beforeRegionIndex"] == row["regionIndex"] == 0 and
            projection["packets"] == read(folder, "packets.json"), "first counterexample region")
    check_four_replay(folder, "192.0.2.0")
    print("PASS four addresses: first counterexample .0 DROP -> DROP, only .2 and .3 regressed")


def mixed_inputs(tmp):
    a, b = tmp / "a.v4", tmp / "b.v4"
    a.write_bytes(b"*filter\n:INPUT DROP [0:0]\n-A INPUT -s 192.0.2.0/31 -i lan0 -j ACCEPT\n"
                  b"-A INPUT -j ACCEPT\nCOMMIT\n")
    b.write_bytes(b"*filter\n:INPUT DROP [0:0]\n-A INPUT -j REJECT\nCOMMIT\n")
    accept = requirement("192.0.2.0/30")
    return a, b, accept, {**accept, "expect": "DROP"}, {**accept, "expect": "NO_ACCEPT"}


def check_custom(run, tmp):
    a, b, accept, drop, deny = mixed_inputs(tmp)
    req = tmp / "requests.json"

    def generate(name, items, code, before=a, after=b):
        folder = tmp / name
        req.write_bytes(json.dumps(items).encode())
        run(code, "--out", folder, "--before", before, "--after", after, "--requirements", req)
        if code == 2:
            require(not folder.exists(), "invalid input left partial output")
            return None
        projection = read(folder, "projection.json")
        rows = projection["checks"]
        require([r["index"] for r in rows] == list(range(len(items))) and
                [r["expect"] for r in rows] == [r["expect"] for r in items], "order or duplicates")
        return rows

    rows = generate("mixed", [accept, drop, deny, accept], 4)
    require([r["after"]["status"] for r in rows] == ["VIOLATED", "VIOLATED", "PROVEN", "VIOLATED"],
            "REJECT must satisfy NO_ACCEPT but not DROP")
    for row in (rows[0], rows[3]):
        require(row["before"]["undecided"] == ["192.0.2.0/31"] and
                row["regressed"] == ["192.0.2.2/31"], "unknown sources counted as regressions")
    unknown = generate("unknown", [accept], 3, b, a)
    require(unknown[0]["after"]["status"] == "UNKNOWN" and
            unknown[0]["after"]["reasons"] == ["missingInputInterface"],
            "missing interface must stay unknown")
    region = read(tmp / "unknown", "after.verify.json")["checks"][0]["regions"][0]
    trace = region["trace"]
    require(trace["outcome"]["kind"] == "uncertainMatch" and
            trace["steps"][0]["event"]["reasons"] == [{"kind": "missingInputInterface"}],
            "unknown reason lost")
    generate("limit", [deny] * 16, 0)
    generate("over", [deny] * 17, 2)
    generate("host-bits", [{**accept, "src": "192.0.2.1/30"}], 2)
    generate("extra", [{**accept, "inIface": "lan0"}], 2)
    mixed = generate("mixed-status", [drop, accept], 4, b, a)
    require(mixed[0]["after"]["status"] == "VIOLATED" and
            mixed[0]["after"]["reasons"] == ["missingInputInterface"] and
            mixed[0]["regionIndex"] == 1 and mixed[1]["after"]["status"] == "UNKNOWN",
            "an earlier unknown obscured a violation, or the reason was lost")
    a.write_bytes(b"-A INPUT -p udp -j DROP\n")
    fragment = generate("fragment", [accept], 0, b, a)
    require(fragment[0]["after"]["assumptions"] == ["implicitDefaultAccept"],
            "implicit default ACCEPT must be visible")
    a.write_bytes(b"*nat\n:PREROUTING ACCEPT [0:0]\nCOMMIT\n")
    missing = generate("no-filter", [accept], 3, b, a)
    absent = read(tmp / "no-filter", "after.verify.json")["checks"][0]["regions"][0]["trace"]
    require(absent["stopSpan"] is None and missing[0]["after"]["reasons"] == ["missingTable"],
            "missing filter table must have no invented location")
    print("PASS duplicate requirements, partial uncertainty, REJECT, 16/17 and strict CIDRs")
    print("PASS mixed violation and uncertainty, implicit ACCEPT and missing table")


def check_trace_binding(folder):
    # An old interval starts at .0 while the new representative is .128.
    # Even if its bounds, verdict, projection and hashes agree, its path must
    # match the actual execution of the selected packet on the old snapshot.
    report = read(folder, "before.verify.json")
    report["checks"][0]["regions"][0]["trace"]["steps"][0]["span"]["line"] += 1
    path = folder / "before.verify.json"
    path.write_bytes(json.dumps(report).encode())
    manifest = read(folder, "policy.json")
    manifest["sha256"][path.name] = digest(path)
    (folder / "policy.json").write_bytes(json.dumps(manifest).encode())
    result = subprocess.run(["node", ROOT / "scripts/replay-summary.mjs", "--policy"],
                            cwd=folder, capture_output=True, timeout=90)
    require(result.returncode == 1 and b"Replay:" in result.stderr and b"#1" in result.stderr,
            "editor accepted a stale verifier path for the witness")
    print("PASS stale verifier coordinates rejected after updating hashes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path, help="local Moon-Fwcheck v0.3.0 main.wasm")
    parser.add_argument("--demo", type=Path, default=ROOT / "_build/policy-demo")
    args = parser.parse_args()
    (ROOT / "_build").mkdir(exist_ok=True)
    cli = verified_cli(ROOT, args.cli)
    check_samples(cli)
    command = [sys.executable, ROOT / "scripts/policy.py", "--cli", cli]

    def run(code, *options):
        proc = subprocess.run([*command, *options], cwd=ROOT, capture_output=True, timeout=300)
        if proc.returncode != code:
            sys.stderr.buffer.write(proc.stdout + proc.stderr)
            raise SystemExit(f"Policy: expected exit {code}, got {proc.returncode} for {options[:2]}")

    demo = args.demo.absolute()
    with tempfile.TemporaryDirectory(prefix="fwcheck policy ") as temp:
        tmp = Path(temp)
        first = tmp / "first"
        run(4, "--out", first)
        command.append("--offline")
        check_demo(first)
        if not demo.exists():
            run(4, "--out", demo)
        run(2, "--out", first)
        for name in (*FILES, *EVIDENCE, "policy.json"):
            require((first / name).read_bytes() == (demo / name).read_bytes(),
                    f"{name} differs across paths, existing demo left untouched")
        run(4, "--verify", demo)
        # Change a saved claim and update its hash. Verification must rerun the proof.
        projection = first / "projection.json"
        old = digest(projection)
        projection.write_bytes(projection.read_bytes().replace(b"192.0.2.128/25", b"192.0.2.128/26"))
        require(digest(projection) != old, "expected regression CIDR in projection")
        manifest = first / "policy.json"
        manifest.write_bytes(manifest.read_bytes().replace(old.encode(), digest(projection).encode()))
        run(2, "--verify", first)
        print("PASS reproducibility, overwrite protection and altered projection rejection")
        second = tmp / "second"
        run(4, "--out", second)
        check_trace_binding(second)
        four = tmp / "four"
        run(4, "--out", four, "--before", FOUR / "before.v4", "--after", FOUR / "after.v4",
            "--requirements", FOUR / "requirements.json")
        check_four(four)
        check_custom(run, tmp)
    print("PASS policy demo", demo)


if __name__ == "__main__":
    main()
