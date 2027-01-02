"""Verify the VSIX and retain CLI v0.3.0 as the UTF-16 and replay reference."""

import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from fwcheck_cli import verified_cli


def check_manifest(extension):
    package = json.loads((extension / "package.json").read_bytes())
    lock = json.loads((extension / "package-lock.json").read_bytes())
    root = lock["packages"][""]
    if (package["version"] != "0.13.0" or lock.get("lockfileVersion") != 3
            or any(item.get(key) != package[key] for item in (lock, root) for key in ("name", "version"))
            or any(root.get(key) != package[key] for key in ("devDependencies", "engines", "license"))):
        raise SystemExit("VS Code package and lock must agree on version 0.13.0")
    return package


def attach(lines, item, source="span", key="range"):
    span = item.get(source)
    if span is None:
        return
    row = span["line"] - 1
    start = span["column"] - 1
    if row == 0 and lines and lines[0].startswith("\ufeff") and start >= 0:
        start += 1  # The CLI consumes one BOM, but the buffer still has it.
    end = start + span["length"]
    if not (0 <= row < len(lines) and 0 <= start <= end <= len(lines[row])):
        raise SystemExit("CLI returned an invalid position")
    item[key] = {
        "line": row,
        "start": len(lines[row][:start].encode("utf-16-le")) // 2,
        "end": len(lines[row][:end].encode("utf-16-le")) // 2,
    }


def attach_trace(lines, trace):
    attach(lines, trace, "stopSpan", "stopRange")
    for step in trace["steps"]:
        attach(lines, step)


def reference(module, cli, name, args, expected_exit):
    path = "fixtures/" + name
    proc = subprocess.run(
        ["moonrun", str(cli), "--", *args, path, "--format", "json"],
        cwd=module, stdout=subprocess.PIPE, timeout=60,
    )
    if proc.returncode != expected_exit:
        raise SystemExit(f"Unexpected CLI exit {proc.returncode} on {name}")
    report = json.loads(proc.stdout)
    lines = (module / path).read_text(encoding="utf-8").splitlines()

    for item in report["parseDiagnostics"] + report["diagnostics"]:
        attach(lines, item)
        attach(lines, item, "relatedSpan", "relatedRange")
    for trace in report["traces"]:
        attach_trace(lines, trace)
    # The JS bridge sees a buffer. Only VS Code knows its real URI.
    report["sourceUri"] = "rules.iptables"
    return report


def preview_cases(bridges):
    def pair(module, ext):
        folder = bridges / module / "fixtures"
        return tuple((folder / f"{side}.{ext}").read_bytes().decode() for side in ("before", "after"))

    four = json.loads((bridges / "mooncap/fixtures/packets.json").read_bytes())
    five = [*four, dict(four[3], src="192.0.2.128")]
    ssh = pair("policy", "v4")
    yield "P6", "ipv4", pair("mooncap", "v4"), four, ["lost", None, "lost", None], 0
    yield "P7 samples", "ipv4", ssh, four, [None] * 4, 0
    yield "P7 witness", "ipv4", ssh, five, [None] * 4 + ["lost"], 0
    yield "P7 reversed", "ipv4", ssh[::-1], five, [None] * 4 + ["gained"], 0
    dns = dict(src="2001:db8::1", dst="2001:db8::2", proto="udp", sport=42000, dport=53)
    yield "IPv6 UDP", "ipv6", pair("mooncap", "v6"), [dns], ["lost"], 0
    # DROP to REJECT changes a verdict. Neither that nor unknown to ACCEPT
    # proves a change in access. Retain the first packet again at index 2.
    rules = ("\ufeff-A INPUT -p tcp --dport 443 -j DROP\r\n\t-A INPUT -i lan0 -j ACCEPT\r\n",
             "  -A INPUT -p tcp --dport 443 -j REJECT\n-A INPUT -j ACCEPT\n")
    yield "interface", "ipv4", rules, [four[1], four[2], four[1]], [None] * 3, 3
    missing = ("*nat\n:PREROUTING ACCEPT [0:0]\nCOMMIT", "*filter\n:INPUT DROP [0:0]\nCOMMIT")
    yield "no stop span", "ipv4", missing, [four[3]], [None], 3
    drop = missing[1]
    fragment = "-A INPUT -p tcp --dport 22 -j ACCEPT"
    yield "implicit allow", "ipv4", (drop, fragment), four, ["implicitRight"] * 2 + ["gained"] * 2, 0
    yield "implicit reversed", "ipv4", (fragment, drop), four, ["implicitLeft"] * 2 + ["lost"] * 2, 0
    explicit = drop.replace("DROP", "ACCEPT")
    yield "declared default", "ipv4", (drop, explicit), four, ["gained"] * 4, 0
    broken = drop + "\n*nat\n:PREROUTING ACCEPT\n-A PREROUTING -p tcp --dport BAD🌙 -j DROP\nCOMMIT"
    yield "other table error", "ipv4", (drop, broken), four, [None] * 4, 2
    yield "missing COMMIT", "ipv4", (drop.removesuffix("COMMIT"), explicit), four, [None] * 4, 2


def check_previews(module, cli, extension):
    script = """
        import { preview } from './dist/engine.mjs';
        import { readFileSync } from 'node:fs';
        console.log(preview(...JSON.parse(readFileSync(0, 'utf8'))));
    """
    results = []
    with tempfile.TemporaryDirectory(prefix="fwcheck-preview-") as directory:
        for name, family, rules, queries, access, status in preview_cases(module.parent):
            ext = "v6" if family == "ipv6" else "v4"
            files = [f"{side}.{ext}" for side in ("before", "after")]
            for filename, text in zip(files, rules, strict=True):
                Path(directory, filename).write_bytes(text.encode())
            packets = json.dumps(queries)
            proc = subprocess.run(
                ["moonrun", str(cli), "--", "compare", *files, "-", "--family", family, "--format", "json"],
                cwd=directory, input=packets.encode(), stdout=subprocess.PIPE, timeout=60,
            )
            if proc.returncode != status:
                raise SystemExit(f"{name}: unexpected CLI exit {proc.returncode}")
            report = json.loads(proc.stdout)
            pairs = report["packets"]
            sources = {"left": rules[0].splitlines(), "right": rules[1].splitlines()}
            expected = {"summary": report["summary"], "packets": pairs}
            diagnostics = {side: report[side]["parseDiagnostics"] for side in sources}
            if any(diagnostics.values()):
                expected["diagnostics"] = diagnostics
                for side, issues in diagnostics.items():
                    for issue in issues:
                        attach(sources[side], issue)
            for pair, change in zip(pairs, access, strict=True):
                if change in ("implicitLeft", "implicitRight"):
                    side = "left" if change == "implicitLeft" else "right"
                    pair[side]["implicitDefaultAccept"] = True
                elif change:
                    pair["access"] = change
                for side, lines in sources.items():
                    attach_trace(lines, pair[side])
                    if pair["firstDifference"]:
                        attach(lines, pair["firstDifference"][side])
            raw = subprocess.check_output(
                ["node", "--input-type=module", "-e", script], cwd=extension,
                input=json.dumps([*rules, packets, family]).encode(), timeout=30,
            )
            actual = json.loads(raw)
            if actual != expected:
                raise SystemExit(f"{name}: preview differs from CLI, expected access or UTF-16 positions")
            results.append([name, family, proc.returncode, actual])
    # Every OS must also match the same reviewed results, even if the CLI
    # and extension both drift on one platform. No local paths or timestamps.
    canonical = json.dumps(results, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    digest = hashlib.sha256(canonical).hexdigest()
    if digest != "b7bcfc8b960510923e3ab045fb96f2fd32ac287757b876ee95143f70c38bef02":
        raise SystemExit(f"Cross-platform preview baseline mismatch ({len(results)} cases): {digest}")
    print(f"PASS {len(results)} previews match CLI traces, access and UTF-16 ranges. SHA-256 {digest}")


def check_port_matrix(cli, folder, report, projection, rules, results):
    # Only the 41-step report is complete. Re-run every combination, including
    # points that are not a cell's lower bound. Never fill in a partial report.
    sources = [f"192.0.2.{i}" for i in range(8)]
    ports = [21, 22, 23, 24]
    matrix = projection["matrix"]
    if matrix["sources"] != sources or matrix["ports"] != ports:
        raise SystemExit("Unexpected P16 matrix axes")
    queries = [dict(src=src, dst="198.51.100.20", proto="tcp", sport=42000, dport=port, inIface="eth1")
               for src in sources for port in ports]
    output = subprocess.check_output(
        ["moonrun", str(cli), "--", "compare", "before.v4", "after.v4", "-", "--family", "ipv4", "--format", "json"],
        cwd=folder, input=json.dumps(queries).encode(), timeout=60,
    )
    nonrepresentative = 0
    for i, (query, pair, actual) in enumerate(zip(queries, json.loads(output)["packets"], results, strict=True)):
        row, col = divmod(i, len(ports))
        index = matrix["indices"][row][col]
        cell = report["cells"][index]
        nonrepresentative += query["src"] != cell["region"]["src"][0]
        label = f"P17 {query['src']}:{query['dport']} (cell {index})"
        if actual.get("query") != dict(query, chain="INPUT", maxSteps=10000):
            raise SystemExit(f"{label} selected a different packet: {actual.get('error')}")
        for side, text in zip(("left", "right"), rules, strict=True):
            trace = cell[side]
            packet = dict(trace["packet"], sourceIp=query["src"], destinationPort=query["dport"])
            if pair[side] != dict(trace, packet=packet):
                raise SystemExit(f"P16 {query['src']}:{query['dport']} differs from cell {index} on {side}")
            if actual["traces"][side] != pair[side]:
                raise SystemExit(f"{label} differs from the actual {side} CLI trace")
            attach(text.splitlines(), pair[side], "stopSpan", "stopRange")
            if actual[side] != pair[side]["stopRange"]:
                raise SystemExit(f"{label} differs from the {side} CLI stop")
    if nonrepresentative != 20:
        raise SystemExit("Unexpected P17 representative coverage")
    print("PASS P16/P17 matrix: 32 actual packets including 20 non-representatives, 64 CLI traces and UTF-16 stops")


def check_range_actions(cli, extension):
    # The pinned CLI supports compare, not compare-range. Feed it the actual
    # copied packets, then compare every step with the archived M18 traces.
    script = """
        import { rangePacket, rangeReplay, rangeReport, rangePointReplay } from './dist/engine.mjs';
        import { readFileSync } from 'node:fs';
        const [raw, before, after, full] = JSON.parse(readFileSync(0, 'utf8'));
        const projection = JSON.parse(rangeReport(raw));
        const actions = projection.cells.map((_, i) => [
            JSON.parse(rangePacket(raw, i)), JSON.parse(rangeReplay(raw, i, before, after)),
        ]);
        const points = full ? projection.matrix.indices.flatMap((indices, row) => indices.map((index, column) =>
            JSON.parse(rangePointReplay(raw, index, row, column, before, after)))) : [];
        console.log(JSON.stringify([projection, actions, points]));
    """
    samples = extension / "test/fixtures/m18"
    cases = json.loads((samples / "expected.json").read_bytes())["cases"]
    complete = unknown = 0
    for case in cases:
        folder = samples / case["folder"]
        raw = (folder / "report.json").read_bytes().decode()
        report = json.loads(raw)
        model = report["model"]
        family = model["family"]
        ext = "v6" if family == "ipv6" else "v4"
        files = [f"{name}.{ext}" for name in ("before", "after")]
        rules = [(folder / name).read_bytes().decode() for name in files]
        full = folder.name == "09-ports-41"
        projection, actions, points = json.loads(subprocess.check_output(
            ["node", "--input-type=module", "-e", script], cwd=extension,
            input=json.dumps([raw, *rules, full]).encode(), timeout=30,
        ))
        if full:
            check_port_matrix(cli, folder, report, projection, rules, points)
        for i, (cell, (copied, positions)) in enumerate(zip(report["cells"], actions, strict=True)):
            label = f"{folder.name} cell {i}"
            if cell["reason"] is not None:
                if not all(isinstance(result, dict) and set(result) == {"error"}
                           and isinstance(result["error"], str) and result["error"].strip()
                           for result in (copied, positions)):
                    raise SystemExit(f"{label}: unknown cell allowed copy or replay")
                unknown += 1
                continue
            query = {key: bounds[0] for key, bounds in cell["region"].items()}
            query.update({k: model[k] for k in ("proto", "chain", "inIface", "outIface") if k in model})
            query["maxSteps"] = report["budget"]["maxSteps"]
            if copied != {"family": family, "packets": [query]}:
                raise SystemExit(f"{label}: copied packet differs from model, lower bounds or budget")
            output = subprocess.check_output(
                ["moonrun", str(cli), "--", "compare", *files, "-", "--family", family, "--format", "json"],
                cwd=folder, input=json.dumps(copied["packets"]).encode(), timeout=60,
            )
            pair, = json.loads(output)["packets"]
            expected = {}
            for side, text in zip(("left", "right"), rules, strict=True):
                trace = pair[side]
                if trace != cell[side]:
                    raise SystemExit(f"{label}: copied packet CLI trace differs on {side}")
                attach(text.splitlines(), trace, "stopSpan", "stopRange")
                expected[side] = trace["stopRange"]
            if positions != expected:
                raise SystemExit(f"{label}: replay positions differ from CLI UTF-16 stop ranges")
            complete += 1
    if (len(cases), complete, unknown) != (11, 32, 22):
        raise SystemExit(f"Unexpected M18 coverage: {len(cases)} reports, {complete} complete, {unknown} unknown")
    print(f"PASS {len(cases)} M18 reports: {complete} copied packets match both CLI traces and "
          f"UTF-16 stops, {unknown} unknown cells reject both actions")


def check_extension(module, demo, path):
    cli = verified_cli(module, path)
    packet = dict(src="192.0.2.10", dst="198.51.100.20", proto="tcp", sport=49152, dport=443)
    args = ["trace"]
    for key, value in packet.items():
        args.extend(["--" + key, str(value)])
    v4 = reference(module, cli, "https.v4", args, 0)
    v6 = reference(module, cli, "unicode.v6", ["analyze", "--family", "ipv6"], 2)
    if json.loads(demo) != v4:
        raise SystemExit("VS Code demo changed the original trace or locations")

    extension = module.parents[1] / "vscode-extension"
    package = check_manifest(extension)
    npm = shutil.which("npm")
    if not npm:
        raise SystemExit("VS Code packaging requires npm")
    env = {**os.environ, "SOURCE_DATE_EPOCH": "1767225600", "TZ": "UTC"}
    for command in [
        ["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline"],
        ["run", "package"],
        ["test"],
    ]:
        subprocess.run([npm, *command], cwd=extension, env=env, check=True, timeout=300)

    vsix = extension / "_build/moon-fwcheck.vsix"
    check_vsix(extension, package, vsix)
    check_editor(module, extension, cli, packet, v4, v6)
    print("PASS VSIX, v4 trace, v6 parse error and UTF-16 ranges", hashlib.sha256(vsix.read_bytes()).hexdigest())


def check_vsix(extension, package, vsix):
    with zipfile.ZipFile(vsix) as archive:
        files = {"[Content_Types].xml", "extension.vsixmanifest", "extension/package.json",
                 "extension/readme.md", "extension/LICENSE.txt"}
        license_text = (extension.parent / "LICENSE").read_text(encoding="utf-8")
        manifest = ET.fromstring(archive.read("extension.vsixmanifest"))
        identities = manifest.findall("{*}Metadata/{*}Identity")
        if (len(identities) != 1 or json.loads(archive.read("extension/package.json")) != package
                or any(identities[0].get(key) != package[field] for key, field in (
                    ("Id", "name"), ("Publisher", "publisher"), ("Version", "version")))):
            raise SystemExit("VSIX identity or package.json differs from the checkout")
        if archive.read("extension/readme.md") != (extension / "README.md").read_bytes():
            raise SystemExit("VSIX README differs from the checkout")
        if (package.get("license") != "MIT"
                or not license_text.startswith("MIT License\n")
                or archive.read("extension/LICENSE.txt") != license_text.encode()
                or not archive.read("extension/dist/NOTICE.txt").startswith(b"Moon-Fwcheck 0.5.0 (Apache-2.0) ")
                or manifest.findtext("{*}Metadata/{*}License") != "extension/LICENSE.txt"):
            raise SystemExit("VSIX must include the repository's MIT license and Moon-Fwcheck 0.5.0 notice")
        for name in ("engine.mjs", "worker.mjs", "extension.js", "bundle.js", "replay.js",
                     "inspector.js", "input.js", "panel.js", "preview.js", "shield.svg", "https.v4",
                     "range.js", "localRange.js", "rangeView.js", "rangeTrust.js",
                     "policy.mjs", "policy-review.mjs", "NOTICE.txt"):
            files.add("extension/dist/" + name)
            if archive.read("extension/dist/" + name) != (extension / "dist" / name).read_bytes():
                raise SystemExit(f"VSIX did not include the tested {name}")
        if sorted(archive.namelist()) != sorted(files):
            raise SystemExit("Unexpected VSIX file set")
        print(f"PASS VSIX {package['version']} identity, lock, README, licenses and {len(files)} members")


def check_editor(module, extension, cli, packet, v4, v6):
    script = """
        import { review } from './dist/engine.mjs';
        import { readFileSync } from 'node:fs';
        for (const [name, family, packet] of JSON.parse(readFileSync(0, 'utf8'))) {
          console.log(review(readFileSync(name, 'utf8'), family, packet));
        }
    """
    inputs = [[str(module / "fixtures/https.v4"), "ipv4", json.dumps(packet)],
              [str(module / "fixtures/unicode.v6"), "ipv6", ""]]
    raw = subprocess.check_output(
        ["node", "--input-type=module", "-e", script], cwd=extension,
        input=json.dumps(inputs).encode(), timeout=30,
    )
    if [json.loads(line) for line in raw.splitlines()] != [v4, v6]:
        raise SystemExit("Packaged editor differs from CLI reports with reference UTF-16 positions")
    check_previews(module, cli, extension)
    check_range_actions(cli, extension)
