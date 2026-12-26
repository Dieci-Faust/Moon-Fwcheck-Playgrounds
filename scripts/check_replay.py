"""Check a portable replay against independent packet and SARIF fixtures."""

import argparse
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from check_mooncap import stdin_cases
from check_sarif import check_evidence


ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "bridges/sarif/fixtures"
FILES = ("before.v4", "after.v4", "packets.json", "compare.sarif", "analysis.sarif", "merged.sarif")
SUMMARY = {"verdictChanged": 2, "pathChanged": 1, "same": 1, "undecided": 0}


def require(ok, message):
    if not ok:
        raise SystemExit(f"Replay: {message}")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_bundle(folder, queries, summary):
    manifest = json.loads((folder / "replay.json").read_bytes())
    require(manifest["format"] == "moon-fwcheck-replay/v1", "unknown format")
    require(manifest["summary"] == summary, "unexpected comparison summary")
    require(manifest["sha256"] == {name: digest(folder / name) for name in FILES}, "hash mismatch")
    require(json.loads((folder / "packets.json").read_bytes()) == queries, "packet order or fields")
    pair, single, merged = [json.loads((folder / name).read_bytes()) for name in FILES[3:]]
    require(merged == {**pair, "runs": pair["runs"] + single["runs"]}, "merge changed evidence")
    return pair, single, merged


def check_demo(folder):
    for name in FILES[:2]:
        require((folder / name).read_bytes() == (FIXTURES / name).read_bytes(), f"changed {name}")
    queries = json.loads((FIXTURES / "packets.json").read_bytes())
    pair, single, merged = check_bundle(folder, queries, SUMMARY)
    # The published CLI fixture refers to files in fixtures/. Replay keeps them beside the report.
    reference = (FIXTURES / "compare.json").read_text(encoding="utf-8")
    for name in FILES[:2]:
        reference = reference.replace(f'"fixtures/{name}"', f'"{name}"')
    require(pair == json.loads(reference), "comparison differs from the pinned P4 fixture")
    check_evidence(merged, {"compare": json.dumps(pair), "analysis": json.dumps(single)})


def check_custom(run, tmp):
    before, after, pcap = (tmp / name for name in ("original.v4", "new.v4", "traffic.pcap"))
    rules = b"*filter\n:INPUT DROP [0:0]\n-A INPUT -p tcp --dport 6379 -j ACCEPT\nCOMMIT\n"
    before.write_bytes(rules)
    after.write_bytes(b"\xef\xbb\xbf" + rules.replace(b"-p tcp", b"-i lan0 -p tcp").replace(b"\n", b"\r\n"))
    cases = stdin_cases()
    data, expected = next(cases)
    pcap.write_bytes(data)
    inputs = ("--before", before, "--after", after, "--pcap", pcap)
    custom = tmp / "custom"
    run("--out", custom, *inputs)
    summary = {"verdictChanged": 0, "pathChanged": 0, "same": 0, "undecided": 2}
    pair, _, _ = check_bundle(custom, json.loads(expected), summary)
    left, right = pair["runs"]
    for side, report in (("left", left), ("right", right)):
        rows = [r for r in report["results"] if r["ruleId"] == "TRACE001"]
        require(len(rows) == 2, "lost repeated packet")
        for index, row in enumerate(rows):
            props = row["properties"]
            require((props["side"], props["packetIndex"], props["classification"]) ==
                    (side, index, "undecided"), "duplicate packet pairing")
            require(props["stopSpan"]["line"] == 3, "unexpected stop line")
            outcome = props["outcome"]
            if side == "left":
                require(outcome["verdict"] == "ACCEPT", "original verdict")
            else:
                require(outcome["kind"] == "uncertainMatch" and "verdict" not in outcome,
                        "uncertainty became a verdict")
                steps = row["codeFlows"][0]["threadFlows"][0]["locations"]
                event = steps[0]["properties"]["event"]
                require(event["reasons"] == [{"kind": "missingInputInterface"}], "lost reason")
    # A classic capture has a 24-byte global header. Never silently cap a batch.
    record = data[24:24 + (len(data) - 24) // 2]
    pcap.write_bytes(data[:24] + record * 64)
    run("--out", tmp / "limit", *inputs)
    check_bundle(tmp / "limit", json.loads(expected) * 32, {**summary, "undecided": 64})
    pcap.write_bytes(data[:24] + record * 65)
    split = tmp / "split"
    run("--out", split, *inputs)
    parts = json.loads((split / "capture.json").read_bytes())
    require(parts["batches"] == [{"family": "ipv4", "records": list(range(1, 65))},
                                 {"family": "ipv4", "records": [65]}] and
            parts["summary"] == {**summary, "undecided": 65}, "lost undecided record at batch boundary")
    for name, payload in [("truncated", next(cases)[0]), ("oversize", data[:24] + record * 257)]:
        pcap.write_bytes(payload)
        bad = tmp / name
        run("--out", bad, *inputs, reject=True)
        require(not bad.exists(), f"{name} capture left a partial bundle")
    print("PASS repeated packets, BOM/CRLF, missing interface, 64/65 split, truncated and 257 rejected")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path, help="local Moon-Fwcheck v0.3.0 main.wasm")
    parser.add_argument("--demo", type=Path, default=ROOT / "_build/replay-demo")
    args = parser.parse_args()
    cli = ["--cli", args.cli.resolve(strict=True)] if args.cli else []

    def run(*options, reject=False):
        result = subprocess.run(
            [sys.executable, ROOT / "scripts/replay.py", *options, *cli],
            cwd=ROOT, capture_output=True, timeout=300,
        )
        if (result.returncode != 0) != reject:
            sys.stderr.buffer.write(result.stdout + result.stderr)
            raise SystemExit(f"Replay: unexpected exit {result.returncode} for {options[0]}")

    demo = args.demo.absolute()
    with tempfile.TemporaryDirectory(prefix="fwcheck replay ") as temp:
        tmp = Path(temp)
        first = tmp / "first"
        run("--out", first)
        cli.append("--offline")
        check_demo(first)
        if not demo.exists():
            demo.parent.mkdir(parents=True, exist_ok=True)
            run("--out", demo)
        run("--out", first, reject=True)
        for name in (*FILES, "replay.json", "LICENSE"):
            require((demo / name).read_bytes() == (first / name).read_bytes(),
                    f"{name} differs across paths, existing demo left untouched")
        run("--verify", demo)
        # Updating the digest cannot make a stale analysis match changed policy input.
        before = first / "before.v4"
        old_digest = digest(before)
        before.write_bytes(before.read_bytes().replace(b"22,443,6379", b"22,443,6378"))
        require(old_digest != digest(before), "expected the original multiport rule")
        manifest = first / "replay.json"
        manifest.write_bytes(manifest.read_bytes().replace(old_digest.encode(), digest(before).encode()))
        run("--verify", first, reject=True)
        print("PASS reproducible files, saved replay verification, overwrite and stale-report rejection")
        check_custom(run, tmp)
    print("PASS replay demo", demo)


if __name__ == "__main__":
    main()
