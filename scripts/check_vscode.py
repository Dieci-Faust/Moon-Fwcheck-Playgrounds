"""Check the packaged editor against v0.3.0 and Python's UTF-16 encoder."""

import hashlib
import json
import os
import shutil
import subprocess
import xml.etree.ElementTree as ET
import zipfile

from fwcheck_cli import verified_cli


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

    def attach(item, source, key):
        span = item.get(source)
        if span is None:
            return
        row = span["line"] - 1
        start = span["column"] - 1
        end = start + span["length"]
        if not (0 <= row < len(lines) and 0 <= start <= end <= len(lines[row])):
            raise SystemExit(f"CLI returned an invalid position in {name}")
        item[key] = {
            "line": row,
            "start": len(lines[row][:start].encode("utf-16-le")) // 2,
            "end": len(lines[row][:end].encode("utf-16-le")) // 2,
        }

    for item in report["parseDiagnostics"] + report["diagnostics"]:
        attach(item, "span", "range")
        attach(item, "relatedSpan", "relatedRange")
    for trace in report["traces"]:
        attach(trace, "stopSpan", "stopRange")
        for step in trace["steps"]:
            attach(step, "span", "range")
    # The JS bridge sees a buffer. Only VS Code knows its real URI.
    report["sourceUri"] = "rules.iptables"
    return report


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
    with zipfile.ZipFile(vsix) as archive:
        files = {"[Content_Types].xml", "extension.vsixmanifest", "extension/package.json",
                 "extension/readme.md", "extension/LICENSE.txt"}
        license_text = (extension.parent / "LICENSE").read_text(encoding="utf-8")
        manifest = ET.fromstring(archive.read("extension.vsixmanifest"))
        if (json.loads(archive.read("extension/package.json")).get("license") != "MIT"
                or not license_text.startswith("MIT License\n")
                or archive.read("extension/LICENSE.txt") != license_text.encode()
                or manifest.findtext("{*}Metadata/{*}License") != "extension/LICENSE.txt"):
            raise SystemExit("VSIX must reference and include the repository's MIT license")
        for name in ("engine.mjs", "worker.mjs", "extension.js", "bundle.js", "replay.js",
                     "inspector.js", "panel.js", "shield.svg", "https.v4",
                     "policy.mjs", "policy-review.mjs", "NOTICE.txt"):
            files.add("extension/dist/" + name)
            if archive.read("extension/dist/" + name) != (extension / "dist" / name).read_bytes():
                raise SystemExit(f"VSIX did not include the tested {name}")
        if sorted(archive.namelist()) != sorted(files):
            raise SystemExit("Unexpected VSIX file set")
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
    print("PASS VSIX, v4 trace, v6 parse error and UTF-16 ranges", hashlib.sha256(vsix.read_bytes()).hexdigest())
