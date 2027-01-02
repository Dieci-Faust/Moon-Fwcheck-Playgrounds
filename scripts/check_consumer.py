"""Verify one standalone Mooncakes experiment on Wasm and JS."""

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path


BRIDGES = Path(__file__).resolve().parents[1] / "bridges"
LIBRARY = "Dieci-Faust/moon_fwcheck"
STABLE = "0.3.0"
MIGRATED = "0.5.0"
IPSET = "tc-adventureking/ipset"
MOONCAP = "usagi-star/mooncap"
NFTCHECK = "Dieci-Faust/moon_nftcheck"
EXPERIMENTS = {
    "minimal-consumer": {LIBRARY: MIGRATED},
    "ipset": {LIBRARY: STABLE, IPSET: "0.3.4"},
    "mooncap": {LIBRARY: STABLE, MOONCAP: "0.1.0"},
    "sarif": {LIBRARY: STABLE, "bobzhang/jsonschema": "0.1.7"},
    "vscode": {LIBRARY: MIGRATED},
    "policy": {LIBRARY: MIGRATED, IPSET: "0.3.4"},
    "nftcheck": {LIBRARY: STABLE, NFTCHECK: "0.1.0"},
}


def run(*command, cwd=None):
    print("+", *command, flush=True)
    result = subprocess.run(command, cwd=cwd, stdout=subprocess.PIPE, timeout=300)
    if result.returncode:
        sys.stderr.buffer.write(result.stdout)
        result.check_returncode()
    return result.stdout


def check_dependencies(module, expected):
    tree = json.loads(run("moon", "tree", "--json", cwd=module))
    root = tree["root"]
    modules = tree["modules"]
    direct = [modules[e["to"]] for e in tree["edges"] if e["from"] == root]
    resolved = {m["name"]: m["version"] for m in direct}
    if modules[root]["workspace_member"]:
        raise SystemExit("Run the consumer outside any moon.work workspace")
    if resolved != expected or len(direct) != len(expected):
        raise SystemExit(f"Expected direct dependencies {expected}, got {resolved}")
    for index, item in enumerate(modules):
        if index != root and item["source"]["kind"] != "registry":
            raise SystemExit(f"Non-registry dependency: {item['name']}")
    print("PASS Mooncakes", *(f"{key}@{value}" for key, value in resolved.items()))


def check_backend(module, target, expected):
    # Only inspect imports made by this consumer. The library has private packages.
    tree = json.loads(run("moon", "tree", "--package", "--json", "--target", target, cwd=module))
    imports = set()
    public = {"", "cmd/web"} if module.name == "vscode" else {""}
    used = set()
    for edge in tree["edges"]:
        node = tree["nodes"][edge["to"]]
        if edge["from"] not in tree["root"] or node["module"] not in expected:
            continue
        if node["module"] == LIBRARY and node["rel"] not in public:
            raise SystemExit(f"Unexpected Moon-Fwcheck package: {node['rel']}")
        if node["module"] == NFTCHECK and node["rel"]:
            raise SystemExit(f"Unexpected Moon-Nftcheck package: {node['rel']}")
        if "source" in edge["kinds"]:
            imports.add(node["module"])
            if node["module"] == LIBRARY:
                used.add(node["rel"])
    if used != public:
        raise SystemExit(f"Expected Moon-Fwcheck packages {public}, got {used}")
    if imports != set(expected):
        raise SystemExit(f"Expected source imports of {set(expected)}, got {imports}")
    flags = ("--target", target, "--frozen", "--deny-warn")
    run("moon", "check", *flags, cwd=module)
    print(run("moon", "test", *flags, cwd=module).decode("utf-8").strip())
    return run("moon", "run", ".", *flags, "--release", cwd=module)


def check_filter(module, name, samples):
    """Each sample specifies stdin and expected stdout, or None for rejection."""
    run("moon", "build", f"cmd/{name}", "--target", "wasm", "--release",
        "--deny-warn", "--frozen", cwd=module)
    wasm = module / "_build/wasm/release/build/cmd" / name / f"{name}.wasm"
    for number, (payload, expected) in enumerate(samples, 1):
        result = subprocess.run(
            ["moonrun", str(wasm), "--"], cwd=module, input=payload,
            capture_output=True, timeout=30,
        )
        if expected is None:
            ok = result.returncode == 2 and not result.stdout and result.stderr.strip()
        else:
            ok = result.returncode == 0 and result.stdout.splitlines() == expected.splitlines()
        if not ok:
            raise SystemExit(f"cmd/{name} stdin case {number} failed: exit {result.returncode}, "
                             f"stderr {result.stderr[:200]!r}")
    print(f"PASS cmd/{name}: {number} stdin cases")


def check_packaging(module):
    # Mooncakes consumers cannot rely on dev_build running after installation.
    if (module / "LICENSE").read_text(encoding="utf-8") != (BRIDGES.parent / "LICENSE").read_text(encoding="utf-8"):
        raise SystemExit("Expected the project MIT license at the module root")
    if module.name != "policy":
        example = "main.mbt" if module.name == "vscode" else "example/report.mbt"
        text = (module / example).read_text(encoding="utf-8")
        lines = text.split("  let rules =\n", 1)[-1].splitlines()
        literal = []
        for line in lines:
            if not line.startswith("    #|"):
                break
            literal.append(line[6:])
        if "\n".join(literal) != (module / "fixtures/https.v4").read_text(encoding="utf-8"):
            raise SystemExit(f"{example} differs from fixtures/https.v4")
    print("PASS module license and sample inputs")


def check_minimal(report):
    (single_run,) = report["runs"]
    issue, trace = single_run["results"]
    observed = (report["version"], issue["ruleId"], trace["ruleId"])
    if observed != ("2.1.0", "FW001", "TRACE001"):
        raise SystemExit(f"Unexpected SARIF output: {observed}")
    print("PASS SARIF 2.1.0 with FW001 and TRACE001")


def check_sarif_tools(executable, reports):
    print(run(executable, "--version").decode("utf-8").strip())
    # Keep the tool's conversion metadata (including local paths) out of artifacts.
    with tempfile.TemporaryDirectory(prefix="fwcheck-sarif-") as directory:
        folder = Path(directory)
        expected = []
        for name, data in reports.items():
            (folder / f"{name}.sarif").write_bytes(data)
            expected.extend(json.loads(data)["runs"])
        filenames = [f"{name}.sarif" for name in reports]
        run(executable, "copy", "-o", "merged.sarif", *filenames, cwd=folder)
        merged = json.loads((folder / "merged.sarif").read_bytes())
        for result in merged["runs"]:
            result.pop("conversion", None)
        if merged["version"] != "2.1.0" or merged["runs"] != expected:
            raise SystemExit("SARIF copy changed the original runs")
        print(f"PASS sarif-tools preserved {len(expected)} runs and all original evidence")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("experiment", nargs="?", choices=EXPERIMENTS, default="minimal-consumer")
    parser.add_argument("--sarif-tools", type=Path, help="optional path to the sarif-tools CLI")
    parser.add_argument("--cli", type=Path, help="local v0.3.0 main.wasm for mooncap, sarif or vscode")
    args = parser.parse_args()
    if args.sarif_tools and args.experiment not in ("minimal-consumer", "sarif"):
        parser.error("--sarif-tools is for minimal-consumer or sarif only")
    if args.cli and args.experiment not in ("mooncap", "sarif", "vscode"):
        parser.error("--cli is for mooncap, sarif or vscode only")
    module = BRIDGES / args.experiment
    expected = EXPERIMENTS[args.experiment]
    print(run("moon", "version", "--all").decode("utf-8").strip())
    print(run("node", "--version").decode("utf-8").strip())
    check_dependencies(module, expected)
    if module.name in ("minimal-consumer", "vscode", "policy"):
        check_packaging(module)
    run("moon", "fmt", "--check", cwd=module)
    reports = {target: check_backend(module, target, expected) for target in ("wasm", "js")}
    if reports["wasm"] != reports["js"]:
        raise SystemExit("Wasm and JS produced different output bytes")
    print("PASS Wasm and JS produced identical output")
    if args.experiment == "ipset":
        from check_ipset import check_compaction, stdin_cases

        check_compaction(json.loads(reports["wasm"]))
        check_filter(module, "compact", stdin_cases())
    elif args.experiment == "mooncap":
        from check_mooncap import check_replay, stdin_cases

        check_filter(module, "queries", stdin_cases())
        check_replay(module, reports["wasm"], args.cli)
    elif args.experiment == "nftcheck":
        from check_nftcheck import check_replay

        capture = BRIDGES / "mooncap"
        check_dependencies(capture, EXPERIMENTS["mooncap"])
        run("moon", "tree", "--package", "--target", "wasm", "--json", cwd=capture)
        queries = run("moon", "run", ".", "--target", "wasm", "--release",
                      "--frozen", "--deny-warn", cwd=capture)
        run("moon", "build", "cmd/compare", "--target", "wasm", "--release",
            "--frozen", "--deny-warn", cwd=module)
        check_replay(module, reports["wasm"], queries)
    elif args.experiment == "sarif":
        from check_sarif import check_merge

        run("moon", "build", "cmd/merge", "--target", "wasm", "--release",
            "--deny-warn", "--frozen", cwd=module)
        originals = check_merge(module, reports["wasm"], args.cli)
        if args.sarif_tools:
            check_sarif_tools(args.sarif_tools.resolve(strict=True), originals)
    elif args.experiment == "vscode":
        from check_vscode import check_extension

        # The extension bundles two independent Mooncakes consumers.
        check_dependencies(BRIDGES / "policy", EXPERIMENTS["policy"])
        # A module-only tree resolves versions without installing sources.
        # Materialize the second engine's dependencies before npm's frozen build.
        run("moon", "tree", "--package", "--target", "js", "--json", cwd=BRIDGES / "policy")
        check_extension(module, reports["wasm"], args.cli)
    elif args.experiment == "policy":
        if json.loads(reports["wasm"]) != {"regressed": ["192.0.2.2/31"]}:
            raise SystemExit("Unexpected regression set in policy demo")
        print("PASS regressed addresses exclude previous violations and unknowns")
    else:
        check_minimal(json.loads(reports["wasm"]))
        if args.sarif_tools:
            check_sarif_tools(args.sarif_tools.resolve(strict=True), reports)


if __name__ == "__main__":
    try:
        main()
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError) as exc:
        raise SystemExit(f"Consumer verification failed: {exc}") from None
