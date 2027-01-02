"""Exercise review reproduction and candidate isolation without printing local evidence."""

import argparse
import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

import review
import review_environment
from check_policy import FIXTURES, FOUR, ROOT, check_four, check_four_replay, mixed_inputs, read, requirement
from check_regressions import check_selection, write
from check_replay import digest
from fwcheck_cli import SHA256
from review_environment import FW, SARIF_FW, SOURCES, environment


def counts(*, proven=0, violated=0, unknown=0, regressed=0, existing=0, previous=0, undecided=0,
           missing=0, implicit=0):
    return {
        "complete": True, "exit": 4 if violated else 3 if unknown else 0,
        "summary": dict(proven=proven, violated=violated, unknown=unknown),
        "regressedChecks": regressed, "existingViolationChecks": existing,
        "previouslyUnknownChecks": previous, "undecidedChecks": undecided,
        "missingTableChecks": missing, "implicitDefaultAcceptChecks": implicit,
    }


DEMO = counts(violated=1, existing=1, regressed=1)


def require(ok, message):
    if not ok:
        raise SystemExit("Review: " + message)


def check_demo(folder):
    # Keep P7's address-level expectations and the P9 path checks private.
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            check_four(folder)
            check_selection(folder, [(0, "192.0.2.2", 1, 0)])
            check_four_replay(folder / "regression", "192.0.2.2")
    except SystemExit:
        raise SystemExit("Review: unexpected four-address evidence") from None
    record = read(folder, "review.json")
    inputs = ("before.v4", "after.v4", "requirements.json")
    require(all((folder / name).read_bytes() == (FOUR / name).read_bytes() for name in inputs),
            "changed fixture input")
    require(record == {
        "format": "moon-fwcheck-review/v1",
        "sha256": {name: digest(folder / name) for name in (*inputs, "regressions.json")},
        "candidate": {"kind": "fixture"}, "result": DEMO, "tools": environment(),
        "dependencies": SOURCES, "cliSha256": SHA256, "checkerSha256": review.checker_hash(),
    }, "unexpected review identity or evidence hashes")


def check_inputs(run, tmp):
    a, b, accept, _, deny = mixed_inputs(tmp)
    baseline = tmp / "baseline"
    baseline.mkdir()

    def case(label, before, after, requirements, expected):
        shutil.copyfile(before, baseline / "before.v4")
        write(baseline, "requirements.json", requirements)
        folder = tmp / label
        run(expected, folder, "--baseline", baseline, "--candidate", after)
        if isinstance(expected, dict) and not expected["regressedChecks"]:
            check_selection(folder, [])

    # Change only the required destination port. Both policies now drop the
    # entire range, so the violation remains but the regression disappears.
    case("port", FOUR / "before.v4", FOUR / "after.v4", [{**accept, "dport": 23}],
         counts(violated=1, existing=1))
    case("unattributed", a, b, [requirement("192.0.2.0/31")], counts(violated=1, previous=1))
    case("mixed", b, a, [deny, accept], counts(violated=1, unknown=1, regressed=1, undecided=2))
    a.write_bytes(b"*nat\n:PREROUTING ACCEPT [0:0]\nCOMMIT\n")
    case("missing-table", b, a, [accept], counts(unknown=1, undecided=1, missing=1))
    a.write_bytes(b"-A INPUT -p udp -j DROP\n")
    case("fragment", b, a, [accept], counts(proven=1, implicit=1))
    case("invalid", b, a, [{**accept, "src": "private-invalid-input"}], "input")
    case("too-many", b, a, [accept] * 17, "limit")
    large = tmp / "oversized.v4"
    for i, data in enumerate((b"#" * (256 * 1024 + 1), b"\n" * 2001, b"\xef\xbb\xbf" + b"#" * 10236)):
        large.write_bytes(data)
        case(f"limit-{i}", b, large, [accept], "limit")
    rules = "".join(f"-A INPUT -s 192.0.{2 + i // 256}.{i % 256} -j ACCEPT\n" for i in range(0, 260, 2))
    b.write_bytes(("*filter\n:INPUT DROP [0:0]\n" + rules + "COMMIT\n").encode())
    case("missing-traces", a, b, [requirement("192.0.2.0/23")], "limit")
    print("PASS changed condition, attribution, uncertainty, assumptions, invalid input and limits")


def check_baselines(run, tmp):
    candidate = ("--candidate", FIXTURES / "after.v4")
    small, full = tmp / "four", tmp / "ssh"
    for folder, base, expected in (
        (small, FOUR, counts(proven=1)),
        (full, FIXTURES, counts(proven=2, violated=1, regressed=1)),
    ):
        options = ("--baseline", base, *candidate)
        run(expected, folder, *options)
        run(expected, folder, *options, verify=True)
    run("verification", full, "--baseline", FOUR, *candidate, verify=True)
    # Use a valid baseline as cwd to catch an empty path resolving to ".".
    for i, partial in enumerate((candidate, ("--baseline", FOUR), ("--baseline=", *candidate))):
        run("input", tmp / f"unpaired-{i}", *partial, cwd=FOUR)
        run("input", small, *partial, cwd=FOUR, verify=True)

    # Control for both the old policy and the other two requirements.
    # Change only the source range of a single SSH requirement.
    base = tmp / "scope"
    base.mkdir()
    shutil.copyfile(FIXTURES / "before.v4", base / "before.v4")
    for prefix, expected in ((30, counts(proven=1)), (24, counts(violated=1, regressed=1))):
        write(base, "requirements.json", [requirement(f"192.0.2.0/{prefix}")])
        run(expected, tmp / f"scope-{prefix}", "--baseline", base, *candidate)
    for folder in (full, tmp / "scope-24"):
        require(read(folder, "projection.json")["checks"][0]["regressed"] == ["192.0.2.128/25"],
                "unexpected SSH regression range")
    print("PASS explicit baselines, independent source range change and mismatched review rejection")


def check_candidate(run, tmp):
    repo = tmp / "candidate"
    repo.mkdir()

    def git(*args):
        return subprocess.check_output(
            ["git", "-c", "user.name=Review Test", "-c", "user.email=review@example.invalid",
             "-c", "core.autocrlf=false", *args], cwd=repo, timeout=30, stderr=subprocess.PIPE,
            env={**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"},
        ).decode().strip()

    git("init", "--quiet")
    fixtures = shutil.copytree(FOUR, repo / FOUR.relative_to(ROOT))
    scripts = repo / "scripts"
    scripts.mkdir()
    checker = scripts / "review.py"
    checker.write_bytes((ROOT / "scripts/review.py").read_bytes())
    git("add", ".")
    git("commit", "--quiet", "-m", "Baseline")
    # The candidate weakens the requirement, replaces the trusted checker
    # and changes the original policy. Only the requested blob may be read.
    write(fixtures, "requirements.json", [requirement("192.0.2.0/30", expect="NO_ACCEPT")])
    checker.write_bytes(b"raise SystemExit(0)\n")
    shutil.copyfile(FOUR / "after.v4", fixtures / "before.v4")
    candidate = fixtures / "after.v4"
    rules = b"*filter\n:INPUT DROP [0:0]\n-A INPUT -j REJECT\nCOMMIT\n"
    candidate.write_bytes(rules)
    git("commit", "--quiet", "-am", "Change both policy and checks")
    commit = git("rev-parse", "HEAD")
    rule = candidate.relative_to(repo).as_posix()
    candidate.write_bytes(b"*filter\n:INPUT ACCEPT [0:0]\nCOMMIT\n")
    folder = tmp / "from-git"
    source = ("--candidate-commit", commit, "--rule", rule)
    options = ("--baseline", FOUR, *source)
    run("input", tmp / "git-no-baseline", *source, cwd=repo)
    run(DEMO, folder, *options, cwd=repo)
    require(read(folder, "review.json")["candidate"] == dict(kind="git", commit=commit, rule=rule) and
            (folder / "after.v4").read_bytes() == rules and
            all((folder / f).read_bytes() == (FOUR / f).read_bytes() for f in ("before.v4", "requirements.json")),
            "candidate inputs were not isolated")
    run("input", folder, *source, cwd=repo, verify=True)
    run(DEMO, folder, *options, cwd=repo, verify=True)
    run("input", tmp / "bad-path", "--baseline", FOUR, "--candidate-commit", commit,
        "--rule", "../" + rule, cwd=repo)
    print("PASS committed rule only, independent checker, original policy and requirements")


def check_changes(run, tmp, first):
    run("verification", tmp / "wrong-digest", "--expect-sha256", "0" * 64)
    bad_cli = tmp / "modified.wasm"
    bad_cli.write_bytes(b"not the published CLI")
    run("environment", tmp / "wrong-cli", cli=bad_cli)
    manifest = first / "review.json"
    original = manifest.read_bytes()
    for section, field in (("tools", "moonrun"), ("dependencies", FW),
                           ("dependencies", SARIF_FW), (None, "cliSha256"), (None, "checkerSha256")):
        record = json.loads(original)
        fields = record[section] if section else record
        fields[field] = "0.0.0+0000000" if section == "tools" else "0" * 64
        manifest.write_bytes((json.dumps(record, indent=2) + "\n").encode())
        if field == "checkerSha256":
            try:
                check_demo(first)
            except SystemExit as exc:
                require(str(exc) == "Review: unexpected review identity or evidence hashes",
                        "unexpected failure checking checker digest")
            else:
                raise SystemExit("Review: changed checker digest accepted")
        run("verification", first, verify=True)
    manifest.write_bytes(original)
    child = first / "regression" / "merged.sarif"
    child.unlink()
    run("verification", first, verify=True)
    child.write_bytes((first / "merged.sarif").read_bytes())
    run("verification", first, verify=True)
    print("PASS mismatched tools, CLI and trusted digest, missing and substituted evidence rejected")


def check_installed_sources(tmp):
    # Exercise a clean copy of the actual installed packages. Leave the user's
    # module folders and registry cache untouched, including on failure.
    copy = tmp / "modules"
    for name in review_environment.MODULES:
        source = ROOT / "bridges" / name
        shutil.copytree(source / ".mooncakes", copy / name / ".mooncakes")
        shutil.copyfile(source / "moon.mod", copy / name / "moon.mod")
    with patch.object(review_environment, "BRIDGES", copy):
        require(review_environment.validate_dependencies() == SOURCES, "dependency copy mismatch")
        fw = Path(".mooncakes/Dieci-Faust/moon_fwcheck")
        for file in (copy / "moon.work", copy / "policy/moon.mod", copy / "vscode/moon.mod",
                     copy / "policy" / fw / "moon.mod", copy / "vscode" / fw / "unexpected.mbt",
                     copy / "sarif" / fw / "moon.mod",
                     copy / "sarif/.mooncakes/bobzhang/referencing/moon.mod"):
            original = file.read_bytes() if file.exists() else None
            file.write_bytes((original or b"") + b"\n")
            try:
                review_environment.validate_dependencies()
            except ValueError:
                pass
            else:
                raise SystemExit("Review: unexpected workspace or changed dependency accepted")
            if original is None:
                file.unlink()
            else:
                file.write_bytes(original)
        # A genuine package from the other closure must also fail.
        for name, replacement in (("policy", "sarif"), ("sarif", "vscode")):
            installed = copy / name / fw
            saved = tmp / "saved-fw"
            installed.rename(saved)
            shutil.copytree(copy / replacement / fw, installed)
            try:
                review_environment.validate_dependencies()
            except ValueError:
                pass
            else:
                raise SystemExit("Review: swapped Moon-Fwcheck version accepted")
            shutil.rmtree(installed)
            saved.rename(installed)
        require(review_environment.validate_dependencies() == SOURCES, "dependency restoration failed")
    print("PASS isolated workspace, manifests, pinned Moon-Fwcheck versions and transitive dependencies")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path)
    parser.add_argument("--demo", type=Path, default=ROOT / "_build/review-demo")
    args = parser.parse_args()

    def run(expected, folder, *options, verify=False, cwd=ROOT, online=False, cli=args.cli):
        cmd = [sys.executable, ROOT / "scripts/review.py", "--verify" if verify else "--out", folder]
        if not online:
            cmd.append("--offline")
        if cli:
            cmd.extend(["--cli", cli.absolute()])
        result = subprocess.run([*cmd, *options], cwd=cwd, capture_output=True, timeout=300,
                                text=True, encoding="utf-8")
        if isinstance(expected, str):
            expected = {"complete": False, "exit": 2, "error": expected}
            if not verify:
                require(not folder.exists(), "incomplete review was published")
        # Exact output also rules out unredacted diagnostics or extra JSON keys.
        require(result.returncode == expected["exit"] and not result.stderr and
                result.stdout == json.dumps(expected) + "\n", "unexpected status or public output")

    with tempfile.TemporaryDirectory(prefix="fwcheck review ") as temp:
        tmp = Path(temp)
        first = tmp / "initial"
        run(DEMO, first, online=True)
        check_demo(first)
        pin = ("--expect-sha256", digest(first / "review.json"))
        demo = args.demo.absolute()
        run(DEMO, tmp / "rebuilt" if demo.exists() else demo, *pin)
        run(DEMO, demo, *pin, verify=True)
        require(all(file.read_bytes() == (demo / file.relative_to(first)).read_bytes()
                    for file in first.rglob("*") if file.is_file()), "different reconstruction")
        print("PASS independent paths and offline reproduction with a trusted digest")
        check_inputs(run, tmp)
        check_baselines(run, tmp)
        check_candidate(run, tmp)
        check_changes(run, tmp, first)
        check_installed_sources(tmp)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
        raise SystemExit("Review: could not complete the acceptance checks") from None
