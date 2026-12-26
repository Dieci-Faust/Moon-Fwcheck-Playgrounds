"""Replay the first confirmed regression per requirement alongside the original policy proof.

Defaults to the four-address example. Exit 4 for a new policy with violations,
3 for unknowns only, 0 if proven, 2 for incomplete or inconsistent evidence.
"""

import os
import subprocess
import sys
from pathlib import Path

import policy
import replay


def build(work, cli, projection):
    selection = policy.project(work, regressions=True)
    expected = [c["index"] for c in projection["checks"] if c["regressed"]]
    chosen = selection["selections"]
    if [s["index"] for s in chosen] != expected or len(selection["packets"]) != len(expected):
        raise ValueError("Selection does not cover the confirmed regressions in requirement order")

    names = ["policy.json", "selection.json"]
    rows = []
    if chosen:
        folder = work / "regression"
        folder.mkdir()
        for name in replay.RULES:
            (folder / name).write_bytes((work / name).read_bytes())
        (folder / "packets.json").write_bytes(replay.encode_queries(selection["packets"]))
        comparison = replay.build_replay(folder, cli, review="regressions")
        rows = comparison["rows"]
        names.append("regression/replay.json")
    replay.write_manifest(work, "regressions", names)
    return list(zip(chosen, rows, strict=True))


def verify_existing(folder, work):
    # Follow the regenerated plan only. An empty result has no P6 child.
    child = folder / "regression"
    if (work / "regression").is_dir():
        if child.is_symlink() or child.resolve(strict=True) != folder.resolve() / "regression":
            raise ValueError("Expected a local regression directory")
        replay.verify_existing(child, work / "regression")
    elif os.path.lexists(child):
        raise ValueError("Unexpected replay for an empty regression set")
    for name, limit in (("selection.json", replay.MIB), ("regressions.json", 16384)):
        if replay.read(folder / name, limit) != (work / name).read_bytes():
            raise ValueError(f"{name} differs from the reproduced regression bundle")


def main():
    parser = policy.arguments(__doc__, "regressions")
    parser.add_argument("--policy", type=Path, help="verify an existing policy/v1 directory and extend a copy")
    args = parser.parse_args()
    sources = (args.before, args.after, args.requirements)
    if any(sources) and (not all(sources) or args.verify or args.policy):
        parser.error("supply --before, --after and --requirements together, without --verify or --policy")
    if args.policy and args.verify:
        parser.error("--policy and --verify are alternative inputs")
    target = args.verify or args.out or policy.ROOT / "_build/regressions"
    saved = args.verify or args.policy
    if target.is_symlink() or (saved and (saved.is_symlink() or not saved.is_dir())):
        parser.error("expected a local directory")
    if (args.out or args.before or args.policy) and target.exists():
        parser.error("--out must name a new directory")
    if args.policy and target.resolve().is_relative_to(args.policy.resolve()):
        parser.error("choose an output directory outside the original policy bundle")
    if not args.before:
        sources = [(saved or policy.FIXTURES / "four") / name for name in policy.INPUTS]

    cli = replay.prepare(args, (policy.MODULE, "js", "engine"))
    verify = bool(args.verify or (not args.out and target.exists()))
    with replay.bundle_directory(target, verify) as work:
        status, projection, comparison = policy.generate(work, cli, sources)
        if verify or args.policy:
            policy.verify_existing(args.policy or target, work)
        if args.policy and (args.policy / "LICENSE").is_file():
            (work / "LICENSE").write_bytes(replay.read(args.policy / "LICENSE", 256 * 1024))
        witnesses = build(work, cli, projection)
        if verify:
            verify_existing(target, work)

    print("Verified" if verify else "Created", target.resolve(strict=True) / "regressions.json")
    policy.show(projection, comparison)
    print("Requirements with confirmed regressions:", len(witnesses))
    for item, row in witnesses:
        print(f"  Requirement #{item['index'] + 1}  regression {row}")
    return status


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, RecursionError, subprocess.SubprocessError) as exc:
        print(f"Regression evidence incomplete: {exc}", file=sys.stderr)
        sys.exit(2)
