"""Replay frozen P21 originals through R6 and optionally a separately pinned production candidate."""

import argparse
import json
import os
import subprocess
import tempfile
import zipfile
from pathlib import Path

from check_p22 import OUTPUT, RANGE, ROOT, arguments, binding, digest, materialize, originals, require
from package_playgrounds import RANGE_TEMPLATES, STATE_INPUTS


# Fixed Windows R6 pair recorded in r7-kickoff-20270101/joint-r6/summary.json.
R6 = ROOT.parent / "Moon-Fwcheck/_build/r6-accept-20270101/reports-recheck/build"
BASELINE = {
    "native": (R6 / "native/release/build/cmd/main/main.exe",
               "5ddc529235519668fa502bc24a751e2c2d00342abb853e3a3ae2e86d04253c18"),
    "wasm": (R6 / "wasm/release/build/cmd/main/main.wasm",
             "6ef42745e1b7c67625d9e7fe920241bd928ad97b42f3d9f176017342b915091a"),
}


def snapshot(out, label, programs):
    commands = {}
    for backend, (source, pin) in programs.items():
        data = source.read_bytes()
        require(digest(data) == pin.lower(), f"{label} {backend} SHA-256 mismatch")
        name = label + ("-main.exe" if backend == "native" else "-main.wasm")
        materialize(out, {name: data})
        binary = out / name
        if backend == "native":
            if os.name != "nt":
                binary.chmod(0o700)
            commands[label + "-native"] = [str(binary)]
        else:
            commands[label + "-wasm"] = ["moonrun", str(binary), "--"]
    return commands


def m18(kit):
    for name, status in zip(RANGE_TEMPLATES, (4, 3, 4, 4, 4), strict=True):
        family = "ipv6" if name.startswith("05") else "ipv4"
        a, b = (side + "." + family[-2:] for side in ("before", "after"))
        files = {k: kit[f"{RANGE}/{name}/{k}"] for k in (a, b)}
        files["query.json"] = kit[f"{RANGE}/templates/{name}.json"]
        argv = ["compare-range", a, b, "query.json", "--partition", "global", "--family", family]
        report = kit[f"{RANGE}/{name}/report.json"]
        yield name, files, argv, b"", status, report
        if name != "09-ports-41":
            continue
        trusted = binding(report, files[a], files[b])
        # At equal paths the CLI can produce identical output even if both rule hashes differ.
        lf = {k: v.replace(b"\r\n", b"\n") if k in (a, b) else v for k, v in files.items()}
        require(binding(report, lf[a], lf[b]) != trusted, "Line endings did not change binding")
        yield "09-lf", lf, argv, b"", 4, report
        require(binding(report, files[b], files[a]) != trusted, "Swapped binding")
        yield "09-reverse", files, [argv[0], b, a, *argv[3:]], b"", 4, None
        port_error = dict(side="left", sourceUri=a, tableIndex=0, span=dict(line=3, column=33, length=3),
                          code="PARSE006", message="invalid destination port range 'BAD'")
        separator = dict(side="right", sourceUri=b, tableIndex=0, span=dict(line=3, column=18, length=1),
                         code="missingSeparator", message="expected whitespace after '!'")
        for ending, rules in (("crlf", files), ("lf", lf)):
            invalid = rules | {a: rules[a].replace(b"--dport 22", b"--dport BAD")}
            for side, pair in (("left", [a, b]), ("right", [b, a])):
                errors = [port_error | {"side": side}]
                expected = json.dumps(dict(diagnostics=errors), separators=(",", ":")).encode() + b"\n"
                yield f"09-bad-{side}-{ending}", invalid, [argv[0], *pair, *argv[3:]], b"", 2, expected
            # Move one space on the new side without changing the byte count.
            # Both diagnostics must survive a single-scan implementation, in side order.
            both = invalid | {b: rules[b].replace(b"! -s ", b"!-s  ")}
            errors = [port_error, separator]
            expected = json.dumps(dict(diagnostics=errors), separators=(",", ":")).encode() + b"\n"
            yield f"09-both-{ending}", both, argv, b"", 2, expected


def m19(kit):
    # Same relative URIs, query overrides and complete trace envelopes as the trusted M19 verifier.
    a, b, query = STATE_INPUTS
    files = {name: kit[f"{RANGE}/m19/{name}"] for name in STATE_INPUTS}
    model = json.loads(files[query])
    no_state = {k: v for k, v in model.items() if k != "ctstate"}
    for name, options, stdin, status in (
        ("related", [query], b"", 4),
        ("related-compact", [query, "--format", "compact-json"], b"", 4),
        ("missing", ["-"], json.dumps(no_state).encode(), 3),
        ("budget", ["-"], json.dumps(model | {"maxTotalSteps": 5}).encode(), 3),
    ):
        expected = kit[f"{RANGE}/m19/{name}.json"]
        yield name, files, ["compare-range", a, b, *options], stdin, status, expected
    report = json.loads(kit[f"{RANGE}/m19/related.json"])
    cell = report["cells"][0]
    opts = ["--format", "json", "--ctstate", "RELATED", "--max-steps", str(report["budget"]["maxSteps"])]
    for field in ("family", "table", "chain", "proto"):
        opts.extend(["--" + field, report["model"][field]])
    for field in ("src", "dst", "sport", "dport"):
        opts.extend(["--" + field, str(cell["region"][field][0])])
    for side, source in (("left", a), ("right", b)):
        trace = dict(sourceUri=source, parseDiagnostics=[], diagnostics=[], traces=[cell[side]])
        expected = json.dumps(trace, separators=(",", ":")).encode() + b"\n"
        yield "trace-" + side, files, ["trace", source, *opts], b"", 0, expected


def cases(kit):
    # For these small fixtures only, the two partitions reproduce the same report.
    # Keep the packaged M19 command lines (including their default partition) intact.
    for name, inputs, argv, stdin, status, expected in m18(kit):
        for mode in ("global", "local"):
            args = argv.copy()
            args[args.index("--partition") + 1] = mode
            yield name + "-" + mode, inputs, args, stdin, status, expected
    yield from m19(kit)


def check_staged_inputs(folder, staged, label, phase):
    # CRLF and LF can give identical reports. Check the working copies as well
    # as the pinned archive, including the saved copy of the bytes sent to stdin.
    for name, expected in staged.items():
        require((folder / name).read_bytes() == expected,
                f"{label} {folder.name} {phase} execution: staged input mismatch {name}")


def compare(out, commands, kit):
    rows = []
    for name, inputs, argv, stdin, status, expected in cases(kit):
        folder = out / name
        staged = inputs | {"stdin": stdin}
        materialize(folder, staged)
        outputs = {}
        for label, command in commands.items():
            check_staged_inputs(folder, staged, label, "before")
            r = subprocess.run([*command, *argv], cwd=folder, capture_output=True, input=stdin, timeout=30)
            materialize(folder, {label + ".stdout": r.stdout, label + ".stderr": r.stderr,
                                 label + ".exit": str(r.returncode).encode()})
            check_staged_inputs(folder, staged, label, "after")
            outputs[label] = (r.returncode, r.stdout, r.stderr)
        if expected is None:
            # Reverse order has no archived report. Check the R6 result independently before comparing.
            expected = outputs["r6-native"][1]
            report = json.loads(expected)
            check = report["cells"][5]
            require((report["leftUri"], report["rightUri"], report["firstDifference"],
                     check["left"]["outcome"]["verdict"], check["right"]["outcome"]["verdict"]) ==
                    ("after.v4", "before.v4", 3, "DROP", "ACCEPT"), "Reverse 09")
        for label, result in outputs.items():
            require(result == (status, expected, b""), f"{label} {name} stdout/stderr/exit mismatch")
        rows.append(dict(case=name, argv=argv, exit=status, stdout=digest(expected), stderr=digest(b""),
                         inputs={k: digest(v) for k, v in inputs.items()}, stdin=digest(stdin)))
        print("PASS", name, status, flush=True)
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    arguments(parser)
    for kind in ("native", "wasm"):
        parser.add_argument("--" + kind, type=Path, help="trusted candidate binary")
        parser.add_argument("--" + kind + "-sha256", help="independent candidate SHA-256")
    args = parser.parse_args()
    supplied = (args.native, args.native_sha256, args.wasm, args.wasm_sha256)
    if any(x is not None for x in supplied) and not all(supplied):
        parser.error("supply both candidate binaries and their independent SHA-256 digests")
    OUTPUT.mkdir(exist_ok=True, parents=True)
    out = Path(tempfile.mkdtemp(prefix="cli-", dir=OUTPUT)).resolve()
    print(out, flush=True)
    try:
        packages = originals(args.accepted, args.checkpoint)
        programs = {"r6": BASELINE}
        if args.native:
            programs["candidate"] = {"native": supplied[:2], "wasm": supplied[2:]}
        commands = {}
        for label, pair in programs.items():
            commands.update(snapshot(out, label, pair))
        # originals() already requires byte equality of every packaged input across the two builds.
        rows = compare(out, commands, packages["accepted"][0])
        require(packages == originals(args.accepted, args.checkpoint), "P21 originals changed")
        pins = {label: {k: pin for k, (_, pin) in pair.items()} for label, pair in programs.items()}
        (out / "summary.json").write_text(json.dumps(dict(programs=pins, rows=rows), indent=2) + "\n", encoding="utf-8")
        print(f"PASS {len(rows)} cases x {len(commands)} executables")
    except (OSError, ValueError, KeyError, zipfile.BadZipFile, subprocess.SubprocessError) as error:
        (out / "failure.txt").write_text(str(error), encoding="utf-8")
        raise SystemExit(f"FAIL {error}. See {out}") from error


if __name__ == "__main__":
    main()
