"""Build P23 from two fixed, local Git archives. No installation or checkout."""

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "bridges" / "migration"
FW = "Dieci-Faust/moon_fwcheck"
NFT = "Dieci-Faust/moon_nftcheck"
FW_SHA = "5467c55c053c13cd432ff738557df199c69763ac"
NFT_SHA = "d1db8146421a8c51d69653f9a03a4aea8e5b61dc"


def command(*args, cwd, env=None):
    p = subprocess.run(args, cwd=cwd, env=env, capture_output=True, timeout=120)
    if p.returncode:
        sys.stderr.buffer.write(p.stdout + p.stderr)
        raise RuntimeError(f"{args[0]} {args[1]} failed ({p.returncode})")
    return p.stdout


def archive(repo, commit, dest):
    # No replacement refs, ambient Git worktree overrides, or lazy fetches.
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_NO_LAZY_FETCH="1", GIT_ALLOW_PROTOCOL="")
    path = dest.with_suffix(".zip")
    command("git", "--no-replace-objects", "archive", "--format=zip",
            f"--output={path}", commit, cwd=repo, env=env)
    with zipfile.ZipFile(path) as z:
        if z.comment != commit.encode():
            raise RuntimeError(f"wrong archive for {dest.name}")
        z.extractall(dest)


def prepare(work, args):
    archive(args.fw, FW_SHA, work / "fw")
    archive(args.nft, NFT_SHA, work / "nft")
    app = work / "p23"
    app.mkdir()
    for name in ("moon.mod", "moon.pkg", "main.mbt", "audit.mbt", "audit_wbtest.mbt"):
        shutil.copyfile(SOURCE / name, app / name)
    (work / "moon.work").write_text(
        'members = [\n  "./p23",\n  "./fw",\n  "./nft",\n]\n', encoding="utf-8")
    return app


def verify_tree(app, target):
    # Check resolved package locations, including nft's transitive fw import.
    tree = json.loads(command("moon", "tree", "--package", "--json",
                              "--target", target, cwd=app))
    expected = {FW: ("0.4.0", "fw"), NFT: ("0.1.0", "nft"), "local/p23": ("0.1.0", "p23")}
    nodes = []
    for n in tree["nodes"]:
        source = n["source"]
        found = n["version"], Path(source.get("path", "")).resolve()
        version, directory = expected[n["module"]]
        if source["kind"] != "local" or found != (version, app.parent / directory):
            raise RuntimeError(f"unexpected package source for {n['module']}")
        nodes.append((n["module"], n["rel"]))
    imports = {(nodes[e["from"]], nodes[e["to"]]) for e in tree["edges"]
               if nodes[e["from"]] in {("local/p23", ""), (NFT, "")}}
    if (tree["status"] != "success" or tree["target"] != target
            or [nodes[i] for i in tree["root"]] != [("local/p23", "")]
            or imports != {(("local/p23", ""), (FW, "range")),
                           (("local/p23", ""), (NFT, "")), ((NFT, ""), (FW, ""))}):
        raise RuntimeError("unexpected P23 dependency graph")


def build(app, target, check):
    flags = ("--target", target, "--release", "--frozen", "--deny-warn")
    command("moon", "check", ".", *flags, cwd=app)
    verify_tree(app, target)
    if check:
        print(f"{target} local sources verified: {FW_SHA} {NFT_SHA}", flush=True)
        output = command("moon", "test", ".", *flags, cwd=app)
        print(output.decode().strip(), flush=True)
        if not re.search(rb"Total tests: (8|9|[1-9][0-9]+), passed: \1, failed: 0\.", output):
            raise RuntimeError(f"{target}: missing P23 tests")
    command("moon", "build", ".", *flags, cwd=app)
    return app.parent / "_build" / target / "release" / "build" / "local" / "p23" / f"p23.{target}"


def rule_path(raw):
    # Path would silently turn "rules/" and "rules/." into "rules".
    # Leave the regular-file and size checks to the reader on each backend.
    if os.path.basename(raw) in ("", os.curdir, os.pardir):
        raise argparse.ArgumentTypeError("expected a file name")
    return Path(raw)


def main():
    cli = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    cli.add_argument("old", nargs="?", type=rule_path, help="iptables-save filter/INPUT")
    cli.add_argument("new", nargs="?", type=rule_path, help="nft single input base chain")
    cli.add_argument("--fw", type=Path, default=ROOT.parent / "Moon-Fwcheck")
    cli.add_argument("--nft", type=Path, default=ROOT.parent / "Moon-Ntwcheck")
    cli.add_argument("--target", choices=["wasm", "js"])
    cli.add_argument("--max-regions", help="0..256 (default 256)")
    cli.add_argument("--max-total-steps", help="0..50000 (default 50000)")
    cli.add_argument("--max-steps", help="1..100000 (default 10000)")
    cli.add_argument("--check", action="store_true", help="run synthetic tests on both targets")
    args = cli.parse_args()
    limits = (args.max_regions, args.max_total_steps, args.max_steps)
    if args.check:
        if args.old or args.new or args.target or any(x is not None for x in limits):
            cli.error("--check takes no rule files, target or budget")
    elif not args.old or not args.new:
        cli.error("supply OLD.v4 NEW.nft or --check")
    base = ROOT / "_build"
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=base, prefix="p23-") as temp:
        app = prepare(Path(temp), args)
        if args.check:
            command("moon", "fmt", ".", "--check", cwd=app)
            wasm, js = [build(app, t, True) for t in ("wasm", "js")]
            return subprocess.run([sys.executable, "-IB", SOURCE / "check.py", wasm, js],
                                  cwd=temp).returncode
        target = args.target or "wasm"
        binary = build(app, target, False)
        run = ["moonrun", binary, "--"] if target == "wasm" else ["node", binary]
        for path in (args.old.absolute(), args.new.absolute()):
            # The runtimes interpret argv as UTF-8 on POSIX. Reject filenames
            # that would otherwise be decoded with replacement characters.
            if os.name == "posix" and os.fsencode(path) != str(path).encode("utf-8"):
                cli.error("file paths must be representable as UTF-8")
            run.append(path)
        run.extend(x if x is not None else default
                   for x, default in zip(limits, ("256", "50000", "10000")))
        p = subprocess.run(run, capture_output=True, timeout=120)
    # A cleanup error must not turn an already published report into exit 2.
    if p.returncode not in (0, 3) or p.stderr or not p.stdout:
        sys.stderr.buffer.write(p.stderr or b"p23: execution failed\n")
        return 2
    sys.stdout.buffer.write(p.stdout)
    return p.returncode


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError,
            zipfile.BadZipFile) as exc:
        print(f"p23: {exc}", file=sys.stderr)
        sys.exit(2)
