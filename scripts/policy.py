"""Verify both policies against explicit requirements and replay a witness for each.

Exit 0 when all new requirements are proven, 4 for any violation, 3 for
unknowns only, 2 for an input, generation, or bundle verification error.
"""

import argparse
import json
import subprocess
import sys
from pathlib import Path

import replay


MODULE = replay.BRIDGES / "policy"
FIXTURES = MODULE / "fixtures"
ROOT = replay.ROOT
INPUTS = (*replay.RULES, "requirements.json")
LIMITS = {
    "requirements.json": 256 * 1024,
    "before.verify.json": 16 * replay.MIB,
    "after.verify.json": 16 * replay.MIB,
    "projection.json": replay.MIB,
}


def verify_ranges(cli, work, side):
    # Use the same independently declared requirements on both snapshots.
    result = subprocess.run(
        ["moonrun", str(cli), "--", "verify", f"{side}.v4", "requirements.json", "--mode", "ranges"],
        cwd=work, capture_output=True, timeout=120,
    )
    if result.returncode not in (0, 3, 4):
        raise ValueError(f"Cannot verify {side}.v4 (exit {result.returncode}). Check the rules "
                         "and the 1-16 IPv4/TCP requirements, including the expected verdicts.")
    name = f"{side}.verify.json"
    if not 0 < len(result.stdout) <= LIMITS[name]:
        raise ValueError(f"Missing or oversized {name}")
    (work / name).write_bytes(result.stdout.rstrip(b"\r\n") + b"\n")
    return result.returncode


def generate(args, work, cli):
    supplied = (args.before, args.after, args.requirements)
    for name, source in zip(INPUTS, supplied, strict=True):
        path = source or (args.verify or FIXTURES) / name
        (work / name).write_bytes(replay.read(path, 256 * 1024))
    if not args.before and not args.verify:
        (work / "LICENSE").write_bytes((FIXTURES / "LICENSE").read_bytes().replace(b"\r\n", b"\n"))

    verify_ranges(cli, work, "before")
    status = verify_ranges(cli, work, "after")
    result = subprocess.run(
        ["node", str(ROOT / "scripts/policy-project.mjs")],
        cwd=work, capture_output=True, timeout=90,
    )
    if result.returncode:
        detail = result.stderr.decode("utf-8", "replace").strip()
        raise ValueError(detail if detail.startswith("Policy: ") else "Cannot project policy ranges")
    projection = json.loads(replay.read(work / "projection.json", LIMITS["projection.json"]))
    summary = projection["summary"]
    if status != (4 if summary["violated"] else 3 if summary["unknown"] else 0):
        raise ValueError("New policy verdict disagrees with the verifier exit status")

    # Run the normal P6 pipeline on verifier representatives, never captured traffic.
    comparison = replay.build_replay(work, cli, policy=True)
    replay.write_manifest(work, "policy", ("replay.json", *LIMITS))
    return status, projection, comparison


def verify_existing(folder, work):
    replay.verify_existing(folder, work)
    for name, limit in {**LIMITS, "policy.json": 16384}.items():
        if replay.read(folder / name, limit) != (work / name).read_bytes():
            raise ValueError(f"{name} differs from the reproduced policy bundle")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--out", type=Path, help="new output directory (default: _build/policy)")
    mode.add_argument("--verify", type=Path, help="rerun both range proofs and compare all saved evidence")
    parser.add_argument("--before", type=Path, help="original IPv4 rules")
    parser.add_argument("--after", type=Path, help="updated IPv4 rules")
    parser.add_argument("--requirements", type=Path, help="ordered JSON array of explicit requirements")
    parser.add_argument("--cli", type=Path, help="local checksum-pinned v0.3.0 main.wasm")
    parser.add_argument("--offline", action="store_true", help="use cached dependencies and CLI only")
    args = parser.parse_args()
    sources = (args.before, args.after, args.requirements)
    if any(sources) and (not all(sources) or args.verify):
        parser.error("supply --before, --after and --requirements together, without --verify")
    target = args.verify or args.out or ROOT / "_build/policy"
    if target.is_symlink() or (args.verify and not target.is_dir()):
        parser.error("expected a local directory")
    if (args.out or args.before) and target.exists():
        parser.error("--out must name a new directory")

    cli = replay.prepare(args, (MODULE, "js", "engine"))
    verify = bool(args.verify or (not args.out and target.exists()))
    with replay.bundle_directory(target, verify) as work:
        status, projection, comparison = generate(args, work, cli)
        if verify:
            verify_existing(target, work)

    print("Verified" if verify else "Created", target.resolve(strict=True) / "policy.json")
    print("New policy:", "  ".join(f"{k}={v}" for k, v in projection["summary"].items()))
    for check, row in zip(projection["checks"], comparison["rows"], strict=True):
        print(f"{check['expect']} {check['before']['status']} -> {check['after']['status']}"
              f"  regressedCIDRs={len(check['regressed'])}  witness {row}")
        for side in ("before", "after"):
            details = check[side]
            if details.get("assumptions"):
                print(f"  {side}: implicitDefaultAccept (rule fragment assumes default ACCEPT)")
            if details.get("reasons"):
                print(f"  {side} undecided: {', '.join(details['reasons'])}")
    return status


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, RecursionError, subprocess.SubprocessError) as exc:
        print(f"Policy failed: {exc}", file=sys.stderr)
        sys.exit(2)
