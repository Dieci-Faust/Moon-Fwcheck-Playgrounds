"""Check regression selection and both replays against independent policy examples."""

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from check_policy import (EVIDENCE, FIXTURES, FOUR, ROOT, check_four, check_four_replay, mixed_inputs,
                          read, require, requirement)
from check_replay import FILES, check_bundle, digest
from fwcheck_cli import verified_cli


def query(src):
    packet = requirement(src)
    del packet["expect"]
    return packet


def check_selection(folder, expected):
    packets = [query(src) for _, src, _, _ in expected]
    choices = [dict(index=i, beforeRegionIndex=a, regionIndex=b) for i, _, a, b in expected]
    require(read(folder, "selection.json") == {"packets": packets, "selections": choices},
            f"{folder.name} selected the wrong address, requirement or region")
    names = ["policy.json", "selection.json"]
    child = folder / "regression"
    if expected:
        names.append("regression/replay.json")
        for name in ("before.v4", "after.v4"):
            require((folder / name).read_bytes() == (child / name).read_bytes(), "regression switched snapshots")
        check_bundle(child, packets, dict(verdictChanged=len(expected), same=0, pathChanged=0, undecided=0))
    else:
        require(not child.exists(), "empty selection has a replay directory")
    require(read(folder, "regressions.json") == {
        "format": "moon-fwcheck-regressions/v1",
        "sha256": {name: digest(folder / name) for name in names},
    }, "regression manifest or hashes")


def write(folder, name, value):
    (folder / name).write_bytes((json.dumps(value, separators=(",", ":")) + "\n").encode())


def rehash(folder, name):
    data = read(folder, name)
    for file in data["sha256"]:
        data["sha256"][file] = digest(folder / file)
    (folder / name).write_bytes((json.dumps(data, indent=2) + "\n").encode())


def reject_changed(run, folder):
    rehash(folder, "regressions.json")
    run(2, "--verify", folder)
    # Exercise the same path binding that the extension uses, without npm.
    result = subprocess.run(["node", ROOT / "scripts/replay-summary.mjs", "--regressions"],
                            cwd=folder / "regression", capture_output=True, timeout=90)
    require(result.returncode == 1 and b"Replay:" in result.stderr,
            f"editor accepted changed evidence in {folder.name}")


def check_changes(run, tmp, first, mixed):
    for case in ("missing", "reversed", "index", "region", "address"):
        folder = shutil.copytree(mixed, tmp / case)
        data = read(folder, "selection.json")
        choices = data["selections"]
        if case == "missing":
            choices.pop()
            data["packets"].pop()
        elif case == "reversed":
            # The queries are identical, only the requirement order differs.
            choices.reverse()
        elif case == "index":
            choices[1]["index"] = 0
        elif case == "region":
            choices[0]["beforeRegionIndex"] = 0
        else:
            data["packets"][0]["src"] = "192.0.2.3"
        write(folder, "selection.json", data)
        reject_changed(run, folder)

    folder = shutil.copytree(first, tmp / "wrong-replay")
    # Substitute a complete valid replay for .0, even updating the outer hash.
    for name in (*FILES, "replay.json"):
        shutil.copyfile(first / name, folder / "regression" / name)
    reject_changed(run, folder)

    folder = shutil.copytree(first, tmp / "wrong-path")
    # P7 only follows .0. Forge the old stop and matched step for .2 together.
    report = read(folder, "before.verify.json")
    trace = report["checks"][0]["regions"][1]["trace"]
    trace["stopSpan"]["line"] = trace["steps"][0]["span"]["line"] = 2
    write(folder, "before.verify.json", report)
    rehash(folder, "policy.json")
    reject_changed(run, folder)
    run(2, "--policy", folder, "--out", tmp / "invalid-copy")
    require(not (tmp / "invalid-copy").exists(), "failed policy verification published a copy")

    folder = shutil.copytree(first, tmp / "wrong-sarif")
    child = folder / "regression"
    for name in ("compare.sarif", "merged.sarif"):
        sarif = read(child, name)
        row = next(r for r in sarif["runs"][0]["results"] if r["ruleId"] == "TRACE001")
        row["properties"]["stopSpan"]["line"] = 2
        write(child, name, sarif)
    rehash(child, "replay.json")
    reject_changed(run, folder)
    print("PASS rehashed omissions, order, indices, source, replay and forged range/SARIF coordinates rejected")


def check_custom(run, tmp, vsix=None):
    a, b, accept, drop, deny = mixed_inputs(tmp)

    def generate(name, before, after, requests, code):
        folder = tmp / name
        write(tmp, "requests.json", requests)
        result = run(code, "--out", folder, "--before", before, "--after", after,
                     "--requirements", tmp / "requests.json")
        if code == 2:
            require(b"evidence incomplete" in result.stderr and not folder.exists(),
                    "a missing path must be reported without publishing a partial bundle")
        return folder

    mixed = generate("mixed", a, b, [accept, drop, deny, accept], 4)
    check_selection(mixed, [(0, "192.0.2.2", 1, 0), (3, "192.0.2.2", 1, 0)])
    run(4, "--verify", mixed)
    partial = generate("partial", b, a, [deny, accept], 4)
    check_selection(partial, [(0, "192.0.2.2", 0, 1)])
    report = read(partial, "projection.json")
    require(report["summary"] == dict(violated=1, unknown=1, proven=0) and
            all(c["after"]["reasons"] == ["missingInputInterface"] and
                c["after"]["undecided"] == ["192.0.2.0/31"] for c in report["checks"]),
            "lost uncertainty when a violation takes precedence")
    run(4, "--verify", partial)
    for name, before, after, req, status in (
        ("existing", b, b, accept, 4), ("unknown", b, a, accept, 3), ("proven", a, b, deny, 0),
        ("old-unknown", a, b, requirement("192.0.2.0/31"), 4),
    ):
        folder = generate(name, before, after, [req], status)
        check_selection(folder, [])
        run(status, "--verify", folder)

    # The two requirements have identical actual transitions. Exact DROP
    # regresses at both sources, NO_ACCEPT only at .1 where access is granted.
    fixture = FIXTURES / "access"
    access = tmp / "access"
    run(4, "--out", access, "--before", fixture / "before.v4", "--after", fixture / "after.v4",
        "--requirements", fixture / "requirements.json")
    check_selection(access, [(0, "192.0.2.0", 0, 0), (1, "192.0.2.1", 0, 1)])
    projection = read(access, "projection.json")
    require([(c["expect"], c["regressed"]) for c in projection["checks"]] ==
            [("DROP", ["192.0.2.0/31"]), ("NO_ACCEPT", ["192.0.2.1/32"])] and
            all("access" not in c and "origins" not in c for c in projection["checks"]),
            "denial changes and access changes must remain separate from the v1 projection")
    run(4, "--verify", access)
    print("PASS DROP regressed for /31, NO_ACCEPT only for .1/32, both replay selections verified")

    if vsix:
        # Three origins inside one new violation: .0 was denied, .1 needed
        # an interface, .2 and .3 were allowed. The new policy drops all.
        generate("origins", FOUR / "before-unknown.v4", FOUR / "after.v4", [accept], 4)
        # The selected packet (.0) uses an explicit rule and a declared default DROP. The
        # second address is the only one to rely on a synthesized policy.
        a.write_bytes(b"-A INPUT -s 192.0.2.0/32 -j DROP\n")
        implicit = generate("implicit", a, FOUR / "after.v4", [requirement("192.0.2.0/31", expect="DROP")], 0)
        check_selection(implicit, [])
        run(0, "--verify", implicit)

    a.write_bytes(b"-A INPUT -p udp -j DROP\n")
    b.write_bytes(b"*filter\n:INPUT ACCEPT [0:0]\n-A INPUT -s 192.0.2.10 -j DROP\n"
                  b"-A INPUT -s 192.0.2.2 -j DROP\nCOMMIT\n")
    numeric = generate("numeric", a, b, [requirement("192.0.2.0/28")], 4)
    check_selection(numeric, [(0, "192.0.2.2", 0, 1)])
    row, = read(numeric, "projection.json")["checks"]
    require(row["before"]["assumptions"] == ["implicitDefaultAccept"] and
            row["regressed"] == ["192.0.2.2/32", "192.0.2.10/32"], "numeric order or implicit default")
    # The pinned CLI leaves untraced regions when more than 256 are needed.
    rules = "".join(f"-A INPUT -s 192.0.{2 + i // 256}.{i % 256} -j ACCEPT\n" for i in range(0, 260, 2))
    b.write_bytes(("*filter\n:INPUT DROP [0:0]\n" + rules + "COMMIT\n").encode())
    generate("budget", a, b, [requirement("192.0.2.0/23")], 2)
    print("PASS #1 and #4 select .2, both interval interiors, .2 before .10, unknowns, assumptions and budget")
    if vsix:
        check_worker(vsix, tmp)
    return mixed


def check_worker(vsix, tmp):
    # Opt in only for a trusted local build. Standalone P9 needs no VSIX or npm.
    from check_artifacts import WORKER, unpack

    work = tmp / "worker"
    work.mkdir()
    unpack(vsix, digest(vsix), work)
    for field, value in (
        ("origins", dict(index=0, existing=["192.0.2.0/30"], regressed=[], previouslyUnknown=[])),
        ("access", dict(index=0, granted=["192.0.2.0/30"], revoked=[], changedDenial=[],
                        beforeImplicit=[], afterImplicit=[])),
    ):
        forged = shutil.copytree(tmp / "first", tmp / ("forged-" + field))
        projection = read(forged, "projection.json")
        projection["checks"][0][field] = value
        write(forged, "projection.json", projection)
        rehash(forged, "policy.json")
        rehash(forged, "regressions.json")
    forged = shutil.copytree(tmp / "implicit", tmp / "missing-assumption")
    for name in ("before.verify.json", "projection.json"):
        document = read(forged, name)
        check = document["checks"][0]
        bounds = check["before"] if name == "projection.json" else check
        require(bounds.pop("assumptions") == ["implicitDefaultAccept"], "expected implicit default")
        write(forged, name, document)
    rehash(forged, "policy.json")
    rehash(forged, "regressions.json")
    script = WORKER + r"""
const lower = ["192.0.2.0/31"], upper = ["192.0.2.2/31"];
const revoked = { revoked: upper }, granted = { granted: upper };
const lost = { regressed: upper, previouslyUnknown: lower, access: revoked };
const changed = { changedDenial: ["192.0.2.0/32"], granted: ["192.0.2.1/32"] };
const cases = {
  first: fourAddresses,
  mixed: [lost, { existing: upper, previouslyUnknown: lower, access: revoked }, { access: revoked }, lost],
  partial: [{ regressed: upper, access: granted }, { access: granted }],
  existing: [{ existing: ["192.0.2.0/30"] }],
  unknown: [{ access: granted }], proven: [{ access: revoked }],
  "old-unknown": [{ previouslyUnknown: lower }],
  origins: [{ existing: ["192.0.2.0/32"], regressed: upper, previouslyUnknown: ["192.0.2.1/32"], access: revoked }],
  numeric: [{ regressed: ["192.0.2.2/32", "192.0.2.10/32"], access: { beforeImplicit: ["192.0.2.0/28"] } }],
  access: [{ regressed: lower, access: changed }, { regressed: ["192.0.2.1/32"], access: changed }],
  implicit: [{ access: { beforeImplicit: ["192.0.2.1/32"] } }],
};
for (const [name, expected] of Object.entries(cases)) {
  const report = await checkOrigins(join(dir, name), expected);
  if (name === "numeric") {
    assert.equal(report.packets[0].left.implicitDefaultAccept, true);
    assert.equal(report.policy.regressions[0].left.implicitDefaultAccept, true);
  }
  if (name === "access") {
    assert.deepEqual(report.policy.regressions.map(({ left, right }) =>
      [left.outcome.verdict, left.stopRange.line + 1, right.outcome.verdict, right.stopRange.line + 1]),
      [["DROP", 2, "REJECT", 3], ["DROP", 2, "ACCEPT", 4]]);
  }
  console.log("PASS VSIX policy and regression origins and access changes", name);
}
for (const field of ["origins", "access"]) {
  for (const name of ["policy", "regressions"]) {
    await assert.rejects(open(name, join(dir, "forged-" + field)), /策略报告与复算的地址集合或代表包不一致/);
  }
}
for (const name of ["policy", "regressions"]) {
  await assert.rejects(open(name, join(dir, "missing-assumption")), /范围报告的默认策略或推定放行与规则快照不一致/);
}
console.log("PASS both VSIX entry points reject forged fields and suppressed assumptions");
"""
    subprocess.run(["node", "--input-type=module", "-", str(tmp.resolve(strict=True))],
                   input=script.encode(), cwd=work, check=True, timeout=180)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path, help="local Moon-Fwcheck v0.3.0 main.wasm")
    parser.add_argument("--demo", type=Path, default=ROOT / "_build/regressions-demo")
    parser.add_argument("--vsix", type=Path, help="also open the generated reports with a trusted local VSIX")
    args = parser.parse_args()
    cli = verified_cli(ROOT, args.cli)
    command = [sys.executable, ROOT / "scripts/regressions.py", "--cli", cli]

    def run(code, *options):
        result = subprocess.run([*command, *options], cwd=ROOT, capture_output=True, timeout=300)
        if result.returncode != code:
            sys.stderr.buffer.write(result.stdout + result.stderr)
            raise SystemExit(f"Regressions: expected {code}, got {result.returncode} for {options[:2]}")
        return result

    demo = args.demo.absolute()
    with tempfile.TemporaryDirectory(prefix="fwcheck regressions ") as temp:
        tmp = Path(temp)
        first = tmp / "first"
        run(4, "--out", first)
        command.append("--offline")
        check_four(first)
        check_selection(first, [(0, "192.0.2.2", 1, 0)])
        check_four_replay(first / "regression", "192.0.2.2")
        run(2, "--out", first)
        original = tmp / "policy"
        proof = subprocess.run([sys.executable, ROOT / "scripts/policy.py", "--offline", "--cli", cli,
                                "--out", original, "--before", FOUR / "before.v4", "--after", FOUR / "after.v4",
                                "--requirements", FOUR / "requirements.json"], cwd=ROOT, timeout=300)
        require(proof.returncode == 4, "P7 four-address proof")
        run(2, "--verify", original)
        run(2, "--policy", original, "--out", original / "nested")
        copy = tmp / "copy"
        run(4, "--policy", original, "--out", copy)
        require(set(p.name for p in original.iterdir()) == {*FILES, *EVIDENCE, "policy.json"},
                "extending the policy changed the original directory")
        if not demo.exists():
            run(4, "--out", demo)
        for file in first.rglob("*"):
            if file.is_file():
                name = file.relative_to(first)
                require(file.read_bytes() == (demo / name).read_bytes() == (copy / name).read_bytes(),
                        f"{name} changed across directories or policy import")
        run(4, "--verify", demo)
        print("PASS independent policy import and reproducible first regression .2 ACCEPT L3 -> DROP L2")
        mixed = check_custom(run, tmp, args.vsix)
        check_changes(run, tmp, first, mixed)
    print("PASS regression demo", demo)


if __name__ == "__main__":
    main()
