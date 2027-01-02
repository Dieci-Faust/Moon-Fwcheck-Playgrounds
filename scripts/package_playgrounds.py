"""Bundle the tested VSIX, three replay demos and selected M18 and M19 examples."""

import argparse
import hashlib
import io
import json
import re
import runpy
import shutil
import subprocess
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from check_policy import EVIDENCE
from check_replay import FILES


ROOT = Path(__file__).resolve().parents[1]
REPLAY = (*FILES, "replay.json")
DEMOS = {
    "replay": REPLAY,
    "policy": (*FILES, *EVIDENCE, "policy.json"),
    "capture": ("capture.json", "packets.json", *(
        f"batch-{batch:02d}/" + (name.replace(".v4", ".v6") if batch == 3 else name)
        for batch in (1, 2, 3) for name in REPLAY
    )),
}
PORT_REPORTS = ("07-ports-12", "08-ports-13", "09-ports-41")
RANGE_FILES = (
    "LICENSE",
    "05-budget-7/report.json", "05-budget-7/before.v6", "05-budget-7/after.v6",
    *(f"{case}/{name}" for case in PORT_REPORTS for name in ("report.json", "before.v4", "after.v4")),
    "10-ssh/report.json", "10-ssh/before.v4", "10-ssh/after.v4", "10-ssh/packets.json",
)
RANGE_TEMPLATES = ("05-budget-7", *PORT_REPORTS, "10-ssh")
STATE_REPORTS = ("related.json", "related-compact.json", "missing.json", "budget.json")
STATE_INPUTS = (
    "examples/compare/ufw-before.v4", "examples/compare/ufw-after.v4", "examples/compare/ufw-related.json",
)
RANGE_SOURCE = """Moon-Fwcheck M18 · Apache-2.0，许可全文见同目录 LICENSE
https://github.com/Dieci-Faust/Moon-Fwcheck/tree/386e411c9cdebaacb054f087d2387673b885abc1/examples/compare

05-budget-7 使用 forward-before.v6 与 forward-after.v6，总步数上限为 7。
07-ports-12、08-ports-13 和 09-ports-41 使用 eth-prefix.v4 与 exclusions.v4，
各目录中的 before.v4 是旧版，after.v4 是新版。三次查询的总步数上限分别为 12、13、41。
10-ssh 以 after.v4 为旧版，新版将第 8 行 SSH 来源从 192.0.2.0/24 缩为 192.0.2.10/32。
五份 report.json 均为 compare-range 的原始输出，采用 global 分区。
templates 中的范围查询保留各例 query.json 的原始字节，文件名改为对应样例名。
复现说明见 https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/main/vscode-extension/test/fixtures/m18

Moon-Fwcheck M19 · Apache-2.0，许可全文见同目录 LICENSE
https://github.com/Dieci-Faust/Moon-Fwcheck/tree/22f268a1a9c86242fde2bf9df34ba166f8835980/examples/compare

m19/examples/compare/ 保留上述提交的三份原件。旧版 ufw-before.v4 在左，新版 ufw-after.v4 在右，
查询为 ufw-related.json。共用的 LICENSE 沿用 M18 的 CRLF 换行，转为 LF 后与该提交的许可原件相同。
m19 目录保留该提交的 CLI 生成、随 Playgrounds v0.12.0 发布的四份原始报告。
related.json 和 related-compact.json 固定 RELATED，missing.json 省略状态，budget.json 限制总步数为 5。
v0.13.0 试用包另附 Playgrounds 的 m19/README.md 与 m19/verify.py，适用整包根目录的 MIT 许可。
离线核对见 m19/README.md。请自备支持固定状态的可信 CLI 和独立取得的 SHA-256。
上游说明见 https://github.com/Dieci-Faust/Moon-Fwcheck/blob/22f268a1a9c86242fde2bf9df34ba166f8835980/docs/m19.md
"""


def check_files(folder, names):
    actual = set()
    for path in folder.rglob("*"):
        if path.is_symlink():
            raise ValueError(f"Unexpected link in {folder.name}")
        if path.is_file():
            actual.add(path.relative_to(folder).as_posix())
    if actual != set(names):
        raise ValueError(f"Unexpected file set in {folder.name}")


def kit_files(vsix, demos):
    files = {
        "moon-fwcheck.vsix": vsix.read_bytes(),
        "先读我.txt": (ROOT / "docs/quickstart.txt").read_text(encoding="utf-8").encode(),
        "LICENSE": (ROOT / "LICENSE").read_text(encoding="utf-8").encode(),
    }
    for demo, names in DEMOS.items():
        check_files(demos[demo], (*names, "LICENSE"))
        for name in (*names, "LICENSE"):
            files[f"moon-fwcheck-{demo}/{name}"] = (demos[demo] / name).read_bytes()
    # Copy only explicitly selected M18 handoff bytes, including the original
    # CRLF rules. The installed extension binds each report to the exact pair.
    samples = ROOT / "vscode-extension/test/fixtures"
    selected = {name: f"m18/{name}" for name in RANGE_FILES}
    for case in RANGE_TEMPLATES:
        selected[f"templates/{case}.json"] = f"m18/{case}/query.json"
    for name in (*STATE_REPORTS, *STATE_INPUTS, "README.md", "verify.py"):
        selected[f"m19/{name}"] = f"m19/{name}"
    for destination, name in selected.items():
        source = samples / name
        if source.resolve(strict=True) != source or not source.is_file():
            raise ValueError(f"Expected a regular range fixture: {name}")
        files[f"moon-fwcheck-range/{destination}"] = source.read_bytes()
    # Pin the selected bytes before generating the kit's own checksums. Load
    # only the verifier in the trusted checkout, never the received copy.
    pins = runpy.run_path(str(samples / "m19/verify.py"))["SHA256"]
    for name in (*STATE_REPORTS, *STATE_INPUTS):
        data = files[f"moon-fwcheck-range/m19/{name}"]
        if hashlib.sha256(data).hexdigest() != pins.get(name):
            raise ValueError(f"M19 SHA-256 differs from the original: {name}")
    files["moon-fwcheck-range/SOURCE.txt"] = RANGE_SOURCE.encode()
    files["SHA256SUMS"] = "".join(
        f"{hashlib.sha256(data).hexdigest()}  {name}\n" for name, data in sorted(files.items())
    ).encode()
    return files


def check_range_host(extension, build):
    # stage.cjs copies the worker verbatim. The compiled controller, however,
    # needs to handle the point action, even when the engine and view are new.
    if (build / "dist/worker.mjs").read_bytes() != (extension / "src/worker.mjs").read_bytes():
        raise ValueError("P17 worker.mjs differs from the checkout")
    if build != extension:
        # On receipt use the authenticated dist, but only checkout tests and fixtures.
        shutil.copytree(extension / "test/fixtures", build / "test/fixtures")
    for suite, label, required in (
        ("state", "P17/P18/P20/P21 host state", ("P18", "P20", "P21")),
        ("range", "P18/P19/P20/P21 view", ("P18", "P19", "P20", "P21")),
        ("point", "P18/P21 engine", ("P18", "P21")),
    ):
        test = f"test/{suite}.test.cjs"
        if build != extension:
            shutil.copyfile(extension / test, build / test)
        # Preserve the entire host suite. Run the targeted lifecycle and IPv6
        # regressions against the actual view and engine via the worker.
        args = [] if suite == "state" else [f"--test-name-pattern=^({'|'.join(required)}) "]
        result = subprocess.run(["node", "--test", "--test-reporter=tap", *args, test], cwd=build,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60)
        if result.returncode:
            raise ValueError(f"{label} checks failed\n" + result.stdout.decode(errors="replace"))
        # Node also reports success for an unmatched pattern (the file itself
        # appears as a passing test) and for skipped or TODO tests. A failing
        # TODO emits "not ok" even when another test for the same milestone passes.
        for milestone in required:
            prefix = rb"(?:not )?ok \d+ - " + milestone.encode() + b" "
            checks = [line for line in result.stdout.splitlines() if re.match(prefix, line)]
            skipped = [line for line in checks if b" # SKIP" in line or b" # TODO" in line]
            if len(skipped) == len(checks):
                raise ValueError(f"No {milestone} checks ran in {test}")
            if skipped:
                raise ValueError(f"Skipped or TODO check in {test}: " + skipped[0].decode(errors="replace"))


def check_range_binding(script):
    # A stale dist and the VSIX made from it can agree with one another.
    # Check the pinned Windows files even on runners that cannot execute them.
    for binding in (
        b'const wasmSHA = "2ab842e0712f045805927c9129b8fb9da73081287a8098f71e5373243986f689";',
        b'const runtimeSHA = "5bac4179d426c9dcd276317d231be818efc635e7198eff7a58dbde7c3bd61971";',
        b", wasmSHA, 749631)", b", runtimeSHA, 33360384)",
    ):
        if script.count(binding) != 1:
            raise ValueError("Unexpected local range engine binding")


def vsix_members(raw, package):
    # The producer and receiver must agree on the entire file set and a single identity.
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        expected = {"[Content_Types].xml", "extension.vsixmanifest", "extension/package.json",
                    "extension/readme.md", *("extension/" + name for name in package["files"])}
        if sorted(archive.namelist()) != sorted(expected):
            raise ValueError("Unexpected VSIX file set")
        members = {name: archive.read(name) for name in expected}
        if not all(members.values()) or json.loads(members["extension/package.json"]) != package:
            raise ValueError("Empty VSIX entry or mismatched package.json")
        try:
            manifest = ET.fromstring(members["extension.vsixmanifest"])
        except ET.ParseError as error:
            raise ValueError("Invalid VSIX manifest") from error
        identities = manifest.findall("{*}Metadata/{*}Identity")
        if len(identities) != 1 or any(identities[0].get(key) != package[field] for key, field in (
            ("Id", "name"), ("Publisher", "publisher"), ("Version", "version"),
        )):
            raise ValueError("VSIX identity differs from the checkout")
        if package["version"] == "0.13.0":
            check_range_binding(members.get("extension/dist/localRange.js", b""))
        return members


def check_built_vsix(extension, package, files):
    # Inspect precisely the bytes going into the kit. Never execute the archive.
    rebuild = "Rebuild the VSIX with python scripts/check_consumer.py vscode"
    try:
        members = vsix_members(files["moon-fwcheck.vsix"], package)
    except ValueError as error:
        raise ValueError(f"{error}. {rebuild}") from error
    for name in ("README.md", *package["files"]):
        member = "extension/" + ("readme.md" if name == "README.md" else name)
        if members[member] != (extension / name).read_bytes():
            raise ValueError(f"VSIX differs from {name}. {rebuild}")
    # Both the VSIX and dist can still be from the same earlier 0.12.0 build.
    # Probe the trusted local engine and renderer with the kit's complete example.
    probe = """
        import { readFileSync } from "node:fs";
        import * as engine from "./dist/engine.mjs";
        import { rangeHtml } from "./dist/rangeView.js";
        const [raw, before, after] = JSON.parse(readFileSync(0, "utf8"));
        const p = JSON.parse(engine.rangeReport(raw));
        const html = rangeHtml("report.json", JSON.parse(raw), p);
        if (p.firstGained?.index !== 3 || p.firstGained.steps !== 13 ||
            p.firstLost?.index !== 5 || p.firstLost.steps !== 20 ||
            p.matrix?.indices[2][1] !== 5 ||
            !html.includes('<table class="matrix"') || !html.includes('<button data-action="point"') ||
            typeof engine.rangePointReplay !== "function") process.exit(1);
        const result = JSON.parse(engine.rangePointReplay(raw, 5, 3, 1, before, after));
        if (result.query?.src !== "192.0.2.3" || result.query.dport !== 22 ||
            result.left?.line !== 2 || result.right?.line !== 1 ||
            ["left", "right"].some(side => result.traces?.[side]?.packet.sourceIp !== "192.0.2.3")) process.exit(1);
    """
    sample = [files["moon-fwcheck-range/09-ports-41/" + name].decode()
              for name in ("report.json", "before.v4", "after.v4")]
    result = subprocess.run(["node", "--input-type=module", "-e", probe], cwd=extension,
                            input=json.dumps(sample).encode(), timeout=30)
    if result.returncode:
        raise ValueError(f"Local build failed the P16/P17 matrix check. {rebuild}")
    try:
        check_range_host(extension, extension)
    except ValueError as error:
        raise ValueError(f"{error}\n{rebuild}") from error


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, help="stage files in a new directory for Actions")
    args = parser.parse_args()
    build = ROOT / "_build"
    extension = ROOT / "vscode-extension"
    vsix = extension / "_build/moon-fwcheck.vsix"
    package = json.loads((extension / "package.json").read_bytes())
    files = kit_files(vsix, {demo: build / f"{demo}-demo" for demo in DEMOS})
    check_built_vsix(extension, package, files)
    if args.directory:
        args.directory.mkdir(parents=True)
        for name, data in files.items():
            path = args.directory / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        print(args.directory)
    else:
        output = build / f"Moon-Fwcheck-Playgrounds-{package['version']}.zip"
        with zipfile.ZipFile(output, "x") as archive:
            for name, data in files.items():
                archive.writestr(zipfile.ZipInfo(name), data, compress_type=zipfile.ZIP_DEFLATED)
        print(output)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, zipfile.BadZipFile, subprocess.SubprocessError) as error:
        raise SystemExit(f"Packaging failed: {error}") from error
