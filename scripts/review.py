"""Reproduce a policy change using a trusted checker, original rules and requirements.

Run from the trusted checkout. With no inputs, review the four-address demo.
For a file or Git candidate, supply --baseline on both generation and verification.
Print aggregate JSON only. Exit 0/3/4 as in P9, or 2 for incomplete evidence.
"""

import argparse
import contextlib
import hashlib
import io
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import fwcheck_cli
import policy
import regressions
import replay
import review_environment
from replay import LimitExceeded


FOUR = policy.FIXTURES / "four"
LIMIT = 256 * 1024
BUILDS = [(replay.SARIF, "wasm", "cmd/merge"), (replay.EDITOR, "js", "engine"),
          (policy.MODULE, "js", "engine")]


def checker_hash():
    """Identify the trusted implementation independently of checkout location and build cache."""
    scripts = ("review.py", "review_environment.py", "fwcheck_cli.py", "regressions.py",
               "policy.py", "replay.py", "check_consumer.py", "policy-project.mjs",
               "policy-review.mjs", "replay-summary.mjs")
    sources = [policy.ROOT / "scripts" / name for name in scripts]
    sources.append(replay.SARIF / "schema/sarif-schema-2.1.0.json")
    sources.extend(module / "moon.mod" for module, _, _ in BUILDS)
    packages = [module / package for module, _, package in BUILDS]
    for folder in [*packages, replay.SARIF / "merge", replay.EDITOR / "coordinates"]:
        sources.append(folder / "moon.pkg")
        sources.extend(p for p in folder.glob("*.mbt")
                       if not p.name.endswith(("_test.mbt", "_wbtest.mbt", ".generated.mbt")))
    digest = hashlib.sha256()
    for path in sorted(sources, key=lambda p: p.relative_to(policy.ROOT).as_posix()):
        digest.update(path.relative_to(policy.ROOT).as_posix().encode() + b"\0")
        digest.update(hashlib.sha256(path.read_bytes()).digest())
    return digest.hexdigest()


def prepare(args):
    tools = review_environment.environment()
    if not args.offline:
        review_environment.validate_modules()
        for module, target, _ in BUILDS:
            subprocess.run(["moon", "tree", "--package", "--target", target, "--json"],
                           cwd=module, check=True, capture_output=True, timeout=180)
    dependencies = review_environment.validate_dependencies()
    for module, target, package in BUILDS:
        subprocess.run(["moon", "build", package, "--target", target, "--release", "--frozen", "--deny-warn"],
                       cwd=module, check=True, capture_output=True, timeout=180)

    cache = policy.ROOT / "_build"
    cache.mkdir(exist_ok=True)
    path = args.cli or (cache / "fwcheck-v0.3.0.wasm" if args.offline else None)
    with contextlib.redirect_stdout(io.StringIO()):
        cli = fwcheck_cli.verified_cli(policy.ROOT, path)
    return cli, dict(tools=tools, dependencies=dependencies, cliSha256=fwcheck_cli.SHA256,
                     checkerSha256=checker_hash())


def candidate_blob(commit, rule):
    """Read a regular blob in the trusted local Git repository. Never check out the candidate."""
    if (not re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", commit) or "\\" in rule or
            any(part in ("", ".", "..") for part in rule.split("/"))):
        raise ValueError("Expected a full commit ID and a repository-relative path")

    def git(*options):
        return subprocess.check_output(
            ["git", "--no-replace-objects", "--literal-pathspecs", *options],
            stderr=subprocess.PIPE, timeout=30, env={**os.environ, "GIT_NO_LAZY_FETCH": "1"},
        )

    if git("cat-file", "-t", commit).strip() != b"commit":
        raise ValueError("Expected a commit")
    entry = git("ls-tree", "-z", "--full-tree", commit, "--", rule)
    header, _, name = entry.partition(b"\t")
    mode, kind, oid = header.split()
    if mode not in (b"100644", b"100755") or kind != b"blob" or name != rule.encode() + b"\0":
        raise ValueError("Expected one regular file")
    if int(git("cat-file", "-s", oid.decode())) > LIMIT:
        raise LimitExceeded()
    return git("cat-file", "blob", oid.decode())


def stage_inputs(work, args):
    baseline = Path(args.baseline) if args.baseline is not None else FOUR

    def local(path):
        if path.lstat().st_size > LIMIT:
            raise LimitExceeded()
        return replay.read(path, LIMIT)

    before = local(baseline / "before.v4")
    requests = local(baseline / "requirements.json")
    items = json.loads(requests.decode("utf-8-sig"))
    if isinstance(items, list) and len(items) > 16:
        raise LimitExceeded()
    if args.candidate_commit:
        after = candidate_blob(args.candidate_commit, args.rule)
        origin = {"kind": "git", "commit": args.candidate_commit, "rule": args.rule}
    else:
        after = local(args.candidate or FOUR / "after.v4")
        origin = {"kind": "file" if args.candidate else "fixture"}
    for name, data in zip(policy.INPUTS, (before, after, requests), strict=True):
        if name in replay.RULES:
            # The editor counts original UTF-8 bytes, including a leading BOM.
            lines = data.split(b"\n")
            if len(lines) - int(not lines[-1]) > 2000 or any(
                    len(line.removesuffix(b"\r")) > 10238 for line in lines):
                raise LimitExceeded()
        (work / name).write_bytes(data)
    return origin


def prove(work, cli):
    try:
        status, projection, _ = policy.prove(work, cli)
    except ValueError:
        # A missing trace due to verifier budgets must not look like an
        # ordinary unknown verdict with an otherwise complete report.
        for path in work.glob("*.verify.json"):
            report = json.loads(path.read_bytes())
            if any(r.get("trace") is None for c in report["checks"] for r in c["regions"]):
                raise LimitExceeded() from None
        raise
    witnesses = regressions.build(work, cli, projection)
    counts = json.loads(subprocess.check_output(
        ["node", policy.ROOT / "scripts/policy-project.mjs", "--review"],
        cwd=work, stderr=subprocess.PIPE, timeout=90,
    ))
    if counts["summary"] != projection["summary"] or counts["regressedChecks"] != len(witnesses):
        raise ValueError("Inconsistent review totals")
    return status, {"complete": True, "exit": status, **counts}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--out", type=Path, help="new directory (default: _build/review)")
    mode.add_argument("--verify", type=Path, help="compare a review against the same independent inputs")
    parser.add_argument("--baseline", metavar="DIR",
                        help="trusted before.v4 and requirements.json, required with either candidate option")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--candidate", type=Path, help="one updated rules file")
    source.add_argument("--candidate-commit", help="full candidate commit ID in the local repository")
    parser.add_argument("--rule", help="repository-relative file to read from --candidate-commit")
    parser.add_argument("--expect-sha256", help="trusted review.json digest for an independent rebuild")
    parser.add_argument("--offline", action="store_true", help="use installed packages and cached CLI only")
    parser.add_argument("--cli", type=Path, help="checksum-pinned v0.3.0 main.wasm")
    args = parser.parse_args()
    target = args.verify or args.out or policy.ROOT / "_build/review"
    phase = "input"
    try:
        # Never pair an external rule with the demo's requirements by default.
        has_candidate = args.candidate is not None or args.candidate_commit is not None
        if args.baseline == "" or (args.baseline is not None) != has_candidate:
            raise ValueError("Provide a trusted baseline and candidate together")
        if ((args.candidate_commit is None) != (args.rule is None) or
                args.candidate_commit == "" or args.rule == "" or
                (args.expect_sha256 is not None and not re.fullmatch("[0-9a-f]{64}", args.expect_sha256))):
            raise ValueError("Incomplete inputs")
        if target.is_symlink() or (args.verify and not target.is_dir()) or (args.out and target.exists()):
            raise ValueError("Invalid target")
        verify = bool(args.verify or (not args.out and target.exists()))
        with replay.bundle_directory(target, verify) as work:
            origin = stage_inputs(work, args)
            phase = "environment"
            cli, identity = prepare(args)
            phase = "input"
            status, summary = prove(work, cli)
            phase = "verification"
            replay.write_manifest(work, "review", (*policy.INPUTS, "regressions.json"),
                                  candidate=origin, result=summary, **identity)
            record = replay.read(work / "review.json", 16384)
            if args.expect_sha256 and hashlib.sha256(record).hexdigest() != args.expect_sha256:
                raise ValueError("Unexpected review digest")
            if verify:
                if replay.read(target / "review.json", 16384) != record:
                    raise ValueError("Review inputs, tools or results changed")
                policy.verify_existing(target, work)
                regressions.verify_existing(target, work)
    except (OSError, ValueError, RecursionError, subprocess.SubprocessError, SystemExit) as error:
        if isinstance(error, (LimitExceeded, subprocess.TimeoutExpired)):
            phase = "limit"
        print(json.dumps({"complete": False, "exit": 2, "error": phase}))
        return 2
    print(json.dumps(summary))
    return status


if __name__ == "__main__":
    sys.exit(main())
