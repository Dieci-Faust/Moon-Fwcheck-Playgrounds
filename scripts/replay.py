"""Build or verify an offline Moon-Fwcheck replay bundle from local snapshots."""

import argparse
import hashlib
import ipaddress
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
RULES_BY_FAMILY = {"ipv4": RULES, "ipv6": ("before.v6", "after.v6")}
ORIGINALS = ("compare.sarif", "analysis.sarif")
REPORTS = (*ORIGINALS, "merged.sarif")
MIB = 1024 * 1024


class LimitExceeded(ValueError):
    """Evidence cannot be delivered within the supported input or report budgets."""


def read(path, limit, *, binary=False):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f"Expected a regular file: {path.name}")
    with path.open("rb") as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise LimitExceeded(f"{path.name} exceeds {limit} bytes")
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


def decode_capture(args, work):
    binaries = CAPTURE / "_build/wasm/release/build"
    if not args.pcap:
        (work / "LICENSE").write_bytes((FIXTURES / "LICENSE").read_bytes().replace(b"\r\n", b"\n"))
        if not args.demo_capture:
            return wasm(binaries / "fwcheck_mooncap.wasm", work)
        from capture_samples import demo_capture

        data = demo_capture()
    else:
        data = read(args.pcap, MIB, binary=True)
    return wasm(binaries / "cmd/queries/queries.wasm", work, data=data)


def build_replay(work, cli, *, review=None, family=None):
    """Compare a prepared pair of snapshots and ordered queries, without changing the inputs."""
    inputs = (*RULES_BY_FAMILY[family or "ipv4"], "packets.json")
    options = ["--format", "sarif"]
    if family:
        options.extend(["--family", family])
    packets = json.loads((work / "packets.json").read_bytes())
    if not isinstance(packets, list) or not 1 <= len(packets) <= 64:
        raise ValueError("Expected 1-64 packets for a single editor replay. No packets were dropped.")

    # Exit 3 is an undecided comparison with a complete report. Preserve it.
    comparison = wasm(cli, work, "compare", *inputs, *options, statuses=(0, 3))
    analysis = wasm(cli, work, "analyze", inputs[0], *options)
    (work / ORIGINALS[0]).write_bytes(comparison)
    (work / ORIGINALS[1]).write_bytes(analysis)
    merge = SARIF / "_build/wasm/release/build/cmd/merge/merge.wasm"
    merged = wasm(merge, work, *ORIGINALS)
    if len(merged) > 16 * MIB:
        raise LimitExceeded("Merged report exceeds the editor's 16 MiB limit")
    (work / "merged.sarif").write_bytes(merged)
    if wasm(merge, work, "--verify", "merged.sarif", *ORIGINALS).strip() != b"OK":
        raise ValueError("SARIF evidence verification failed")

    # The same compiled MoonBit entry point used by VS Code must independently
    # reproduce all three runs before we publish a bundle.
    cmd = ["node", str(ROOT / "scripts/replay-summary.mjs")]
    if review:
        cmd.append("--" + review)
    if family:
        cmd.extend(["--batch", family])
    result = subprocess.run(cmd, cwd=work, capture_output=True, timeout=90)
    if result.returncode:
        detail = result.stderr.decode("utf-8", "replace").strip()
        raise ValueError(detail if detail.startswith("Replay: ") else "Editor replay failed")
    projection = json.loads(result.stdout)
    summary = projection["summary"]
    if sum(summary.values()) != len(packets):
        raise ValueError("Unexpected number of classified packets")
    metadata = {"version": 2, "family": family} if family else {}
    write_manifest(work, "replay", (*inputs, *REPORTS), summary=summary, **metadata)
    return projection


def write_manifest(work, kind, names, *, version=1, **extra):
    manifest = {
        "format": f"moon-fwcheck-{kind}/v{version}",
        "sha256": {name: hashlib.sha256((work / name).read_bytes()).hexdigest() for name in names},
        **extra,
    }
    (work / f"{kind}.json").write_bytes((json.dumps(manifest, indent=2) + "\n").encode())


def verify_existing(folder, work, family=None):
    inputs = (*RULES_BY_FAMILY[family or "ipv4"], "packets.json")
    for name in (*inputs, *REPORTS, "replay.json"):
        limit = 256 * 1024 if name in inputs else 16 * MIB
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


def ordered_queries(data):
    """Validate the transport envelope before routing queries to the two CLI families."""
    items = json.loads(data)
    if not isinstance(items, list) or not 1 <= len(items) <= 256:
        raise ValueError("Expected 1-256 ordered queries")
    for number, item in enumerate(items, 1):
        if not (isinstance(item, dict) and set(item) == {"src", "dst", "proto", "sport", "dport"}
                and item["proto"] in ("tcp", "udp")
                and all(type(item[k]) is int and 0 <= item[k] <= 65535 for k in ("sport", "dport"))
                and all(isinstance(item[k], str) and "%" not in item[k] for k in ("src", "dst"))):
            raise ValueError(f"record {number}: invalid query")
        try:
            same_family = ipaddress.ip_address(item["src"]).version == ipaddress.ip_address(item["dst"]).version
        except ValueError:
            same_family = False
        if not same_family:
            raise ValueError(f"record {number}: invalid addresses or address family mismatch")
    return items


def match_capture(saved, decoded):
    # Only the ordered five-tuples survive decoding. Two distinct captures
    # can be equivalent for replay even with different link layers or times.
    for number, (expected, actual) in enumerate(zip(saved, decoded), 1):
        if expected != actual:
            raise ValueError(f"record {number}: capture and saved query differ")
    if len(saved) != len(decoded):
        raise ValueError(f"record {min(len(saved), len(decoded)) + 1}: record count differs")


def partition(items):
    groups = {family: [] for family in RULES_BY_FAMILY}
    for number, query in enumerate(items, 1):
        groups["ipv6" if ":" in query["src"] else "ipv4"].append(number)
    return [{"family": family, "records": records[i:i + 64]}
            for family, records in groups.items() for i in range(0, len(records), 64)]


def snapshots(family, paths):
    return {name: read(path, 256 * 1024)
            for name, path in zip(RULES_BY_FAMILY[family], paths, strict=True)}


def encode_queries(items):
    return (json.dumps(items, separators=(",", ":")) + "\n").encode()


def build_capture(work, cli, items, plan, sources, check):
    # Reconstruct batches from the ordered queries even during verification.
    # No path, index or count from a supplied manifest determines what we read.
    rows = [None] * len(items)
    summary = dict(verdictChanged=0, pathChanged=0, same=0, undecided=0)
    names = ["packets.json"]
    rules = {}
    for index, batch in enumerate(plan, 1):
        family, records = batch["family"], batch["records"]
        name = f"batch-{index:02d}"
        folder = work / name
        folder.mkdir()
        if check:
            existing = check / name
            if existing.is_symlink() or existing.resolve(strict=True) != check.resolve() / name:
                raise ValueError(f"Expected a local directory for {name}")
        if family not in rules:
            paths = sources[family] if sources else [existing / file for file in RULES_BY_FAMILY[family]]
            rules[family] = snapshots(family, paths)
        # Reuse one immutable pair per family, including when verifying that a
        # later batch hasn't silently switched to a different set of rules.
        for filename, contents in rules[family].items():
            (folder / filename).write_bytes(contents)
        (folder / "packets.json").write_bytes(encode_queries([items[n - 1] for n in records]))
        try:
            result = build_replay(folder, cli, family=family)
            if check:
                verify_existing(existing, folder, family)
        except ValueError as exc:
            raise ValueError(f"{name} ({family}): {exc}") from exc
        for key in summary:
            summary[key] += result["summary"][key]
        for number, row in zip(records, result["rows"], strict=True):
            rows[number - 1] = f"#{number} {name} {row.partition(' ')[2]}"
        names.append(name + "/replay.json")
    if None in rows or sum(summary.values()) != len(items):
        raise ValueError("Incomplete capture replay")
    write_manifest(work, "capture", names, summary=summary, batches=plan)
    if check:
        for filename in ("capture.json", "packets.json"):
            if read(check / filename, 256 * 1024) != (work / filename).read_bytes():
                raise ValueError(f"{filename} differs from the reproduced capture")
    return "capture.json", {"summary": summary, "rows": rows}


def generate(args, work, cli, sources, check):
    saved = args.verify
    data = read(saved / "packets.json", 256 * 1024) if saved else decode_capture(args, work)
    items = ordered_queries(data)
    if saved and args.pcap:
        match_capture(items, ordered_queries(decode_capture(args, work)))
    (work / "packets.json").write_bytes(data)
    plan = partition(items)
    families = {batch["family"] for batch in plan}
    if not saved and set(sources) != families:
        required = " ".join("--before/--after" if f == "ipv4" else "--before-v6/--after-v6"
                            for f in sorted(families))
        raise ValueError(f"Supply exactly the rule pairs used in this capture: {required}")

    # Keep existing P6 demos and small IPv4/TCP captures byte-compatible.
    legacy = len(items) <= 64 and families == {"ipv4"} and all(q["proto"] == "tcp" for q in items)
    standalone = False
    if saved and not (saved / "capture.json").exists():
        manifest = json.loads(read(saved / "replay.json", 16384))
        standalone = isinstance(manifest, dict) and manifest.get("format") == "moon-fwcheck-replay/v2"
    if standalone:
        if len(plan) != 1:
            raise ValueError("A standalone v2 replay must have one batch")
    elif not legacy:
        if data != encode_queries(items):
            raise ValueError("Non-canonical ordered queries")
        return build_capture(work, cli, items, plan, sources, check)
    elif saved and (saved / "capture.json").exists():
        raise ValueError("Unexpected collection for a legacy replay")

    family = plan[0]["family"]
    paths = [saved / file for file in RULES_BY_FAMILY[family]] if saved else sources[family]
    for filename, contents in snapshots(family, paths).items():
        (work / filename).write_bytes(contents)
    version_family = family if standalone else None
    result = build_replay(work, cli, family=version_family)
    if check:
        verify_existing(check, work, version_family)
    return "replay.json", result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--out", type=Path, help="new output directory (default: _build/replay)")
    mode.add_argument("--verify", type=Path, help="reproduce an existing directory from its snapshots")
    parser.add_argument("--cli", type=Path, help="local checksum-pinned v0.3.0 main.wasm")
    parser.add_argument("--offline", action="store_true", help="use cached dependencies and CLI only")
    parser.add_argument("--before", type=Path, help="original IPv4 rules")
    parser.add_argument("--after", type=Path, help="updated IPv4 rules")
    parser.add_argument("--before-v6", type=Path, help="original IPv6 rules")
    parser.add_argument("--after-v6", type=Path, help="updated IPv6 rules")
    parser.add_argument("--pcap", type=Path, help="offline PCAP or PCAPNG, also accepted with --verify")
    parser.add_argument("--demo-capture", action="store_true", help="replay 66 synthetic Ethernet records")
    args = parser.parse_args()
    sources = {"ipv4": (args.before, args.after), "ipv6": (args.before_v6, args.after_v6)}
    sources = {family: pair for family, pair in sources.items() if any(pair)}
    if any(not all(pair) for pair in sources.values()):
        parser.error("both before and after rules are required for each family")
    if args.demo_capture and (sources or args.verify or args.pcap):
        parser.error("--demo-capture cannot be combined with input files or --verify")
    if args.verify and sources:
        parser.error("--verify reads rules from the saved bundle")
    if not args.verify and bool(args.pcap) != bool(sources):
        parser.error("provide --pcap and matching before/after rule pairs together")
    if not args.verify and not args.pcap:
        sources = {family: [FIXTURES / file for file in names]
                   for family, names in RULES_BY_FAMILY.items() if args.demo_capture or family == "ipv4"}
    default = "capture" if args.demo_capture else "replay"
    target = args.verify or args.out or ROOT / "_build" / default
    if target.is_symlink() or (args.verify and not target.is_dir()):
        parser.error("expected a local directory")
    if not args.verify and (args.out or args.pcap) and target.exists():
        parser.error("--out must name a new directory")
    capture = [] if args.verify and not args.pcap else [(CAPTURE, "wasm", ".", "cmd/queries")]
    cli = prepare(args, *capture)
    verify = bool(args.verify or (not args.out and target.exists()))
    with bundle_directory(target, verify) as work:
        manifest, projection = generate(args, work, cli, sources, target if verify else None)
    print("Verified" if verify else "Created", target.resolve(strict=True) / manifest)
    if args.verify and args.pcap:
        print("Verified ordered five-tuples against the supplied capture")
    print("  ".join(f"{key}={value}" for key, value in projection["summary"].items()))
    for line in projection["rows"]:
        print(line)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RecursionError, subprocess.SubprocessError) as exc:
        sys.exit(f"Replay failed: {exc}")
