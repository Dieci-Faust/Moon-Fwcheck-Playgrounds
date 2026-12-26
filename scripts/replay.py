"""Build or verify an offline Moon-Fwcheck replay bundle from local snapshots."""

import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from contextlib import contextmanager
from pathlib import Path

from check_consumer import BRIDGES, EXPERIMENTS, check_dependencies
from fwcheck_cli import verified_cli


ROOT = BRIDGES.parent
CAPTURE = BRIDGES / "mooncap"
SARIF = BRIDGES / "sarif"
EDITOR = BRIDGES / "vscode"
FIXTURES = CAPTURE / "fixtures"
RULES = ("before.v4", "after.v4")
INPUTS = (*RULES, "packets.json")
ORIGINALS = ("compare.sarif", "analysis.sarif")
REPORTS = (*ORIGINALS, "merged.sarif")
MIB = 1024 * 1024


def read(path, limit, *, binary=False):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f"Expected a regular file: {path.name}")
    with path.open("rb") as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"{path.name} exceeds {limit} bytes")
    if not binary:
        data.decode("utf-8")
    return data


def prepare(args, *additional_builds):
    # Only sync the pinned registry packages during online preparation.
    builds = [(SARIF, "wasm", "cmd/merge"), (EDITOR, "js", "engine"), *additional_builds]
    for module, target, *packages in builds:
        if not args.offline:
            check_dependencies(module, EXPERIMENTS[module.name])
        cmd = ["moon", "build", *packages, "--target", target, "--release", "--deny-warn"]
        if args.offline:
            cmd.append("--frozen")
        subprocess.run(cmd, cwd=module, check=True, stdout=subprocess.DEVNULL, timeout=180)
    cache = ROOT / "_build"
    cache.mkdir(exist_ok=True)
    cli = args.cli
    if cli is None and args.offline:
        cli = cache / "fwcheck-v0.3.0.wasm"
        if not cli.is_file():
            raise ValueError("Offline mode needs a cached CLI or --cli PATH")
    return verified_cli(ROOT, cli)


def wasm(tool, work, *args, data=b"", statuses=(0,)):
    proc = subprocess.run(
        ["moonrun", str(tool), "--", *args], cwd=work, input=data,
        capture_output=True, timeout=120,
    )
    if proc.returncode not in statuses:
        # Only the P3/P4 tools emit fixed, non-sensitive error codes.
        if tool.stem in ("queries", "merge"):
            raise ValueError(proc.stderr.decode("utf-8", "replace").strip() or "Bridge failed")
        raise ValueError(f"Moon-Fwcheck {args[0]} failed (exit {proc.returncode}). Check input rules.")
    return proc.stdout.rstrip(b"\r\n") + b"\n"


def seed(args, work):
    if args.verify:
        for name in INPUTS:
            (work / name).write_bytes(read(args.verify / name, 256 * 1024))
        return

    for name, path in zip(RULES, (args.before, args.after), strict=True):
        (work / name).write_bytes(read(path or FIXTURES / name, 256 * 1024))
    binaries = CAPTURE / "_build/wasm/release/build"
    if args.pcap:
        data = read(args.pcap, MIB, binary=True)
        packets = wasm(binaries / "cmd/queries/queries.wasm", work, data=data)
    else:
        # P3 builds a real four-record PCAP in memory and decodes it with MoonCap.
        packets = wasm(binaries / "fwcheck_mooncap.wasm", work)
        (work / "LICENSE").write_bytes((FIXTURES / "LICENSE").read_bytes().replace(b"\r\n", b"\n"))
    (work / "packets.json").write_bytes(packets)


def build_replay(work, cli, *, policy=False):
    """Compare a prepared pair of snapshots and ordered queries, without changing the inputs."""
    packets = json.loads((work / "packets.json").read_bytes())
    if not isinstance(packets, list) or not 1 <= len(packets) <= 64:
        raise ValueError("Expected 1-64 packets for a single editor replay. No packets were dropped.")

    # Exit 3 is an undecided comparison with a complete report. Preserve it.
    comparison = wasm(cli, work, "compare", *INPUTS, "--format", "sarif", statuses=(0, 3))
    analysis = wasm(cli, work, "analyze", RULES[0], "--format", "sarif")
    (work / ORIGINALS[0]).write_bytes(comparison)
    (work / ORIGINALS[1]).write_bytes(analysis)
    merge = SARIF / "_build/wasm/release/build/cmd/merge/merge.wasm"
    merged = wasm(merge, work, *ORIGINALS)
    if len(merged) > 16 * MIB:
        raise ValueError("Merged report exceeds the editor's 16 MiB limit")
    (work / "merged.sarif").write_bytes(merged)
    if wasm(merge, work, "--verify", "merged.sarif", *ORIGINALS).strip() != b"OK":
        raise ValueError("SARIF evidence verification failed")

    # The same compiled MoonBit entry point used by VS Code must independently
    # reproduce all three runs before we publish a bundle.
    cmd = ["node", str(ROOT / "scripts/replay-summary.mjs")]
    if policy:
        cmd.append("--policy")
    result = subprocess.run(cmd, cwd=work, capture_output=True, timeout=90)
    if result.returncode:
        detail = result.stderr.decode("utf-8", "replace").strip()
        raise ValueError(detail if detail.startswith("Replay: ") else "Editor replay failed")
    projection = json.loads(result.stdout)
    summary = projection["summary"]
    if sum(summary.values()) != len(packets):
        raise ValueError("Unexpected number of classified packets")
    write_manifest(work, "replay", (*INPUTS, *REPORTS), summary=summary)
    return projection


def write_manifest(work, kind, names, **extra):
    manifest = {
        "format": f"moon-fwcheck-{kind}/v1",
        "sha256": {name: hashlib.sha256((work / name).read_bytes()).hexdigest() for name in names},
        **extra,
    }
    (work / f"{kind}.json").write_bytes((json.dumps(manifest, indent=2) + "\n").encode())


def verify_existing(folder, work):
    for name in (*INPUTS, *REPORTS, "replay.json"):
        limit = 256 * 1024 if name in INPUTS else 16 * MIB
        data = read(folder / name, 16384 if name == "replay.json" else limit)
        if data != (work / name).read_bytes():
            raise ValueError(f"{name} differs from the reproduced bundle")


@contextmanager
def bundle_directory(target, verify):
    # Never run tools in a supplied directory. Publish a complete bundle by
    # renaming it on the target volume only after all checks have succeeded.
    parent = None if verify else target.parent
    if parent is not None:
        parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".fwcheck-", dir=parent) as tmp:
        work = Path(tmp) / "bundle"
        work.mkdir(mode=0o700)
        yield work
        if not verify:
            if os.path.lexists(target):
                raise ValueError("Output directory already exists")
            work.rename(target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--out", type=Path, help="new output directory (default: _build/replay)")
    mode.add_argument("--verify", type=Path, help="reproduce an existing directory from its snapshots")
    parser.add_argument("--cli", type=Path, help="local checksum-pinned v0.3.0 main.wasm")
    parser.add_argument("--offline", action="store_true", help="use cached dependencies and CLI only")
    parser.add_argument("--before", type=Path, help="original IPv4 rules")
    parser.add_argument("--after", type=Path, help="updated IPv4 rules")
    parser.add_argument("--pcap", type=Path, help="classic raw IPv4/TCP PCAP")
    args = parser.parse_args()
    sources = (args.before, args.after, args.pcap)
    if any(sources) and (not all(sources) or args.verify):
        parser.error("supply --before, --after and --pcap together, without --verify")
    target = args.verify or args.out or ROOT / "_build/replay"
    if target.is_symlink() or (args.verify and not target.is_dir()):
        parser.error("expected a local directory")
    if (args.out or args.pcap) and target.exists():
        parser.error("--out must name a new directory")
    capture = [] if args.verify else [(CAPTURE, "wasm", ".", "cmd/queries")]
    cli = prepare(args, *capture)
    verify = bool(args.verify or (not args.out and target.exists()))
    with bundle_directory(target, verify) as work:
        seed(args, work)
        projection = build_replay(work, cli)
        if verify:
            verify_existing(target, work)
    print("Verified" if verify else "Created", target.resolve(strict=True) / "replay.json")
    print("  ".join(f"{key}={value}" for key, value in projection["summary"].items()))
    for line in projection["rows"]:
        print(line)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RecursionError, subprocess.SubprocessError) as exc:
        sys.exit(f"Replay failed: {exc}")
