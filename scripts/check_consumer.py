"""Verify an independent Mooncakes consumer and compare its Wasm and JS output."""

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path


MODULE = Path(__file__).resolve().parents[1] / "bridges" / "minimal-consumer"
LIBRARY = "Dieci-Faust/moon_fwcheck"
VERSION = "0.3.0"


def run(*command, cwd=MODULE):
    print("+", *command, flush=True)
    result = subprocess.run(command, cwd=cwd, stdout=subprocess.PIPE, timeout=300)
    if result.returncode:
        sys.stderr.buffer.write(result.stdout)
        result.check_returncode()
    return result.stdout


def check_dependency():
    tree = json.loads(run("moon", "tree", "--json"))
    root = tree["root"]
    modules = tree["modules"]
    direct = [modules[e["to"]] for e in tree["edges"] if e["from"] == root]
    resolved = [(m["name"], m["version"], m["source"]["kind"]) for m in direct]
    if modules[root]["workspace_member"]:
        raise SystemExit("Run the consumer outside any moon.work workspace")
    if resolved != [(LIBRARY, VERSION, "registry")]:
        raise SystemExit(f"Expected a standalone consumer of {LIBRARY}@{VERSION}, got {resolved}")
    print(f"PASS Mooncakes {LIBRARY}@{VERSION}")


def check_backend(target):
    # Only inspect imports made by this consumer. The library has private packages.
    tree = json.loads(run("moon", "tree", "--package", "--json", "--target", target))
    imports = set()
    for edge in tree["edges"]:
        node = tree["nodes"][edge["to"]]
        if edge["from"] in tree["root"] and node["module"] == LIBRARY:
            imports.add(node["rel"])
    if imports != {""}:
        raise SystemExit(f"Expected only the published root package, got {imports}")
    flags = ("--target", target, "--frozen", "--deny-warn")
    run("moon", "check", *flags)
    print(run("moon", "test", *flags).decode("utf-8").strip())
    data = run("moon", "run", ".", *flags, "--release")
    report = json.loads(data)
    (single_run,) = report["runs"]
    issue, trace = single_run["results"]
    observed = (report["version"], issue["ruleId"], trace["ruleId"])
    if observed != ("2.1.0", "FW001", "TRACE001"):
        raise SystemExit(f"Unexpected {target} executable output")
    return data


def check_sarif_tools(executable, reports):
    print(run(executable, "--version").decode("utf-8").strip())
    # Keep the tool's conversion metadata (including local paths) out of artifacts.
    with tempfile.TemporaryDirectory(prefix="fwcheck-sarif-") as directory:
        folder = Path(directory)
        expected = []
        for name, data in reports.items():
            (folder / f"{name}.sarif").write_bytes(data)
            expected.extend(json.loads(data)["runs"])
        run(executable, "copy", "-o", "merged.sarif", "wasm.sarif", "js.sarif", cwd=folder)
        merged = json.loads((folder / "merged.sarif").read_bytes())
        for result in merged["runs"]:
            result.pop("conversion", None)
        if merged["version"] != "2.1.0" or merged["runs"] != expected:
            raise SystemExit("SARIF copy changed the original runs")
        print("PASS sarif-tools preserved both runs and all original evidence")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sarif-tools", type=Path, help="optional path to the sarif-tools CLI")
    args = parser.parse_args()
    print(run("moon", "version", "--all").decode("utf-8").strip())
    print(run("node", "--version").decode("utf-8").strip())
    check_dependency()
    run("moon", "fmt", "--check")
    reports = {target: check_backend(target) for target in ("wasm", "js")}
    if reports["wasm"] != reports["js"]:
        raise SystemExit("Wasm and JS produced different SARIF bytes")
    print("PASS Wasm and JS produced identical SARIF 2.1.0 with FW001 and TRACE001")
    if args.sarif_tools:
        check_sarif_tools(args.sarif_tools.resolve(strict=True), reports)


if __name__ == "__main__":
    try:
        main()
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError) as exc:
        raise SystemExit(f"Consumer verification failed: {exc}") from None
