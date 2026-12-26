"""Check the P4 merge against independent v0.3.0 CLI outputs."""

import hashlib
import json
import subprocess
import tempfile
from pathlib import Path

from fwcheck_cli import verified_cli


SCHEMA_SHA256 = "ad6db49878699b091f3eeb765b6e29e92a34bad4da88664d000c923b549c3a25"


def require(condition, message):
    if not condition:
        raise SystemExit(f"SARIF: {message}")


def originals(module, cli):
    def generate(*args):
        return subprocess.run(
            ["moonrun", str(cli), "--", *args, "--format", "sarif"],
            cwd=module, stdout=subprocess.PIPE, check=True, timeout=60,
        ).stdout

    compare = generate("compare", "fixtures/before.v4", "fixtures/after.v4", "fixtures/packets.json")
    analysis = generate("analyze", "fixtures/before.v4")
    fixture = (module / "fixtures/compare.json").read_bytes()
    require(compare.strip() == fixture.strip(), "embedded comparison differs from v0.3.0")
    return {"compare": compare, "analysis": analysis}


def check_evidence(merged, sources):
    pair, single = map(json.loads, sources.values())
    expected = {**pair, "runs": pair["runs"] + single["runs"]}
    require(merged == expected, "ordered runs or original root metadata changed")
    left, right, analysis = merged["runs"]
    require([len(r["results"]) for r in merged["runs"]] == [7, 4, 3], "wrong result counts")
    require(analysis["results"] == left["results"][:3], "repeated diagnostics lost")
    related = 0
    for run in merged["runs"]:
        rules = run["tool"]["driver"]["rules"]
        for result in run["results"]:
            index = result["ruleIndex"]
            require(0 <= index < len(rules) and rules[index]["id"] == result["ruleId"],
                    "invalid rule index")
            related += len(result.get("relatedLocations", []))
    require(related == 4, "expected four related locations")
    classes = ["verdictChanged", "same", "verdictChanged", "pathChanged"]
    for side, run, lines in [("left", left, [6, 6, 6, 6]), ("right", right, [7, 6, 3, 8])]:
        rows = [item for item in run["results"] if item["ruleId"] == "TRACE001"]
        require(run["properties"]["side"] == side, "side mismatch")
        for index, (result, line) in enumerate(zip(rows, lines, strict=True)):
            props = result["properties"]
            require(props["side"] == side and props["packetIndex"] == index, "packet order")
            require(props["classification"] == classes[index], "comparison class")
            require(props["stopSpan"]["line"] == line, "stop line")
            require(props["sourceUri"] == run["properties"]["sourceUri"], "source URI")
            require(result["kind"] == "informational" and result["codeFlows"], "trace flow")
        difference = rows[3]["properties"]["firstDifference"]
        require(difference[side]["span"]["line"] == 6, "packet 4 diverges on line 6")
        steps = rows[3]["codeFlows"][0]["threadFlows"][0]["locations"]
        path = [s["location"]["physicalLocation"]["region"]["startLine"] for s in steps]
        require(path == ([6] if side == "left" else [6, 7, 8]), "packet 4 path changed")
    print("PASS 3 runs, 14 results, 8 traces, 4 related locations; packet 4: L6 vs L6/7/8")


def check_cli(module, folder, sources, demo):
    tool = module / "_build/wasm/release/build/cmd/merge/merge.wasm"

    def execute(*args, data=b"", code=0, error=None):
        proc = subprocess.run(
            ["moonrun", str(tool), "--", *args], cwd=folder, input=data,
            capture_output=True, timeout=90,
        )
        require(proc.returncode == code, f"expected exit {code}, got {proc.returncode} for {args}")
        if error is not None:
            require(not proc.stdout and proc.stderr.strip() == error, f"unexpected error for {args}")
        return proc.stdout

    for name, data in sources.items():
        (folder / f"{name}.sarif").write_bytes(data)
    args = ("compare.sarif", "analysis.sarif")
    actual = execute(*args)
    require(actual == demo, "file CLI and Wasm/JS demo output differ")
    bom_input = b"\xef\xbb\xbf" + sources["analysis"]
    require(execute(args[0], "-", data=bom_input) == demo, "stdin with BOM")
    require(execute("--verify", "-", *args, data=actual).strip() == b"OK", "verify saved report")

    damaged = json.loads(actual)
    del damaged["runs"][0]["results"][3]["codeFlows"]
    changed = json.dumps(damaged).encode()
    execute("-", data=changed)  # Valid SARIF alone cannot guarantee trace retention.
    execute("--verify", "-", *args, data=changed, code=1, error=b"report 0: evidence_mismatch")
    execute("--verify", "-", *reversed(args), data=actual, code=1, error=b"report 0: evidence_mismatch")
    execute("--verify", "-", *args, data=b"{}", code=2, error=b"report 0: invalid_sarif")
    execute("--verify", "-", "-", code=2, error=b"report 1: duplicate_stdin")
    execute("-", "-", code=2, error=b"report 2: duplicate_stdin")
    execute(*args, "absent.sarif", code=2, error=b"report 3: read_error")
    execute(args[0], "-", data=b"\xff", code=2, error=b"report 2: invalid_utf8")
    execute(args[0], "-", data=b"\xef\xbb\xbf" + bom_input, code=2, error=b"report 2: duplicate_bom")
    execute(args[0], "-", data=b"{}", code=2, error=b"report 2: invalid_version")
    print("PASS file/stdin, evidence loss, reordered inputs and invalid batches")
    return actual


def check_merge(module, demo, path):
    schema = module / "schema/sarif-schema-2.1.0.json"
    require(hashlib.sha256(schema.read_bytes()).hexdigest() == SCHEMA_SHA256, "schema digest mismatch")
    sources = originals(module, verified_cli(module, path))
    check_evidence(json.loads(demo), sources)
    with tempfile.TemporaryDirectory(prefix="sarif-check-") as directory:
        merged = check_cli(module, Path(directory), sources, demo)
    output = module / "_build/reports"
    # Keep the demo's relative URIs usable when the report directory is moved.
    (output / "fixtures").mkdir(parents=True, exist_ok=True)
    for name in ("before.v4", "after.v4", "LICENSE"):
        (output / "fixtures" / name).write_bytes((module / "fixtures" / name).read_bytes())
    for name, data in {**sources, "merged": merged}.items():
        (output / f"{name}.sarif").write_bytes(data)
    print("PASS reports saved under bridges/sarif/_build/reports/")
    return sources
