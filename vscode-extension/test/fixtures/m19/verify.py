"""Reproduce the four M19 reports and both RELATED traces offline (Python 3.10+, moonrun)."""

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path


SOURCE = "22f268a1a9c86242fde2bf9df34ba166f8835980"
BEFORE = "examples/compare/ufw-before.v4"
AFTER = "examples/compare/ufw-after.v4"
QUERY = "examples/compare/ufw-related.json"
# Git blobs at SOURCE and the four original Playgrounds v0.12.0 outputs.
# Never derive these pins from the files under test or a regenerated kit manifest.
SHA256 = {
    BEFORE: "1bd28d7253c6e27a7b13af355f15c882fc8090c08f5a09966a603fb00effbb2d",
    AFTER: "30e63ae07992b0f53efca684b807c66b219403b467613503120843af08a93509",
    QUERY: "b274da79e3fa818d206210b4d9649a495c054caf80d3990dc0fe4a6b3093247f",
    "related.json": "9d9e725ab759d5d13e63da5d6c4d2b81730dfff464abce8dce646517c3e932b9",
    "related-compact.json": "90fbde7f22321ba744c74d40957de03f592c2b1c28b1d2c5840b20ec2eca4133",
    "missing.json": "e0dfdc396a63c29bba59bf7c25a6fd511e4d5862a719511c186406914aa962df",
    "budget.json": "f5e7b25904db54999dee00b68d142e68686e55e7cabe95c2b674dca2adf42459",
}


def checked_bytes(path, expected):
    if not path.is_file():
        raise ValueError(f"Expected a regular file: {path}")
    data = path.read_bytes()
    actual = hashlib.sha256(data).hexdigest()
    if actual != expected:
        raise ValueError(f"SHA-256 mismatch for {path}: expected {expected}, got {actual}")
    return data


def check(work, label, args, code, expected, stdin=b""):
    try:
        result = subprocess.run(
            ["moonrun", "main.wasm", "--", *args], cwd=work, input=stdin,
            capture_output=True, timeout=30,
        )
    except FileNotFoundError as error:
        raise ValueError("Cannot start moonrun. Check the MoonBit installation and PATH.") from error
    if result.returncode != code or result.stderr:
        detail = result.stderr.decode("utf-8", errors="replace").strip()
        raise ValueError(
            f"{label}: expected exit {code} and empty stderr, got {result.returncode}. "
            f"Use a CLI supporting M19 ctstate (the v0.3.7 tag lacks it). {detail}"
        )
    if result.stdout != expected:
        raise ValueError(f"{label}: CLI output differs from the original evidence (byte comparison)")
    print(f"PASS {label} (exit {code})", flush=True)


def reproduce(work, files):
    query = json.loads(files[QUERY])
    missing = {key: value for key, value in query.items() if key != "ctstate"}
    compare = ["compare-range", BEFORE, AFTER]
    for name, args, code, stdin in (
        ("related.json", [QUERY], 4, b""),
        ("related-compact.json", [QUERY, "--format", "compact-json"], 4, b""),
        ("missing.json", ["-"], 3, json.dumps(missing).encode()),
        ("budget.json", ["-"], 3, json.dumps(query | {"maxTotalSteps": 5}).encode()),
    ):
        check(work, name, compare + args, code, files[name], stdin)

    report = json.loads(files["related.json"])
    model = report["model"]
    cell = report["cells"][0]
    # Start from the entry chain and the four lower bounds, never the stop chain.
    options = ["--format", "json", "--family", model["family"], "--table", model["table"],
               "--chain", model["chain"], "--proto", model["proto"], "--ctstate", model["ctstate"],
               "--max-steps", str(report["budget"]["maxSteps"])]
    for key in ("src", "dst", "sport", "dport"):
        options.extend(["--" + key, str(cell["region"][key][0])])
    for side, rule in (("left", BEFORE), ("right", AFTER)):
        # Compare the complete trace envelope, including the source and diagnostics.
        trace = dict(sourceUri=rule, parseDiagnostics=[], diagnostics=[], traces=[cell[side]])
        expected = json.dumps(trace, separators=(",", ":")).encode() + b"\n"
        check(work, f"{side} trace --ctstate RELATED", ["trace", rule, *options], 0, expected)


def verify(folder, cli, sha256):
    if not re.fullmatch(r"[0-9a-fA-F]{64}", sha256):
        raise ValueError("--sha256 requires the trusted CLI digest (64 hexadecimal digits)")
    wasm = checked_bytes(cli, sha256.lower())
    files = {}
    for name, digest in SHA256.items():
        path = folder / name
        if path.resolve(strict=True) != path:
            raise ValueError(f"Expected an original M19 file, found a link: {name}")
        files[name] = checked_bytes(path, digest)
    print(f"PASS CLI SHA-256 {sha256.lower()}, Moon-Fwcheck {SOURCE} inputs and v0.12.0 reports", flush=True)
    # Only the verified snapshots enter the run. Keep report URIs independent of the caller's cwd.
    with tempfile.TemporaryDirectory(prefix="fwcheck-m19-") as temp:
        work = Path(temp)
        (work / "main.wasm").write_bytes(wasm)
        (work / "examples/compare").mkdir(parents=True)
        for name in (BEFORE, AFTER, QUERY):
            (work / name).write_bytes(files[name])
        reproduce(work, files)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--cli", required=True, type=Path, help="trusted local M19 main.wasm")
    parser.add_argument("--sha256", required=True, help="independently trusted SHA-256 of that CLI")
    args = parser.parse_args()
    try:
        verify(Path(__file__).resolve().parent, args.cli, args.sha256)
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
