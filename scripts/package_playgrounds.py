"""Bundle the tested VSIX, three replay demos and two public range examples."""

import argparse
import hashlib
import json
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
RANGE_FILES = (
    "LICENSE",
    "05-budget-7/report.json", "05-budget-7/before.v6", "05-budget-7/after.v6",
    "10-ssh/report.json", "10-ssh/before.v4", "10-ssh/after.v4", "10-ssh/packets.json",
)
RANGE_TEMPLATES = ("05-budget-7", "10-ssh")
RANGE_SOURCE = """Moon-Fwcheck M18 · Apache-2.0，许可全文见同目录 LICENSE
https://github.com/Dieci-Faust/Moon-Fwcheck/tree/386e411c9cdebaacb054f087d2387673b885abc1/examples/compare

05-budget-7 使用 forward-before.v6 与 forward-after.v6，总步数上限为 7。
10-ssh 以 after.v4 为旧版，新版将第 8 行 SSH 来源从 192.0.2.0/24 缩为 192.0.2.10/32。
两个 report.json 均为 compare-range 的原始输出，采用 global 分区。
templates 中的范围查询保留各例 query.json 的原始字节，文件名改为对应样例名。
复现说明见 https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/main/vscode-extension/test/fixtures/m18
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
    samples = ROOT / "vscode-extension/test/fixtures/m18"
    selected = {name: name for name in RANGE_FILES}
    for case in RANGE_TEMPLATES:
        selected[f"templates/{case}.json"] = f"{case}/query.json"
    for destination, name in selected.items():
        source = samples / name
        if source.resolve(strict=True) != source or not source.is_file():
            raise ValueError(f"Expected a regular range fixture: {name}")
        files[f"moon-fwcheck-range/{destination}"] = source.read_bytes()
    files["moon-fwcheck-range/SOURCE.txt"] = RANGE_SOURCE.encode()
    files["SHA256SUMS"] = "".join(
        f"{hashlib.sha256(data).hexdigest()}  {name}\n" for name, data in sorted(files.items())
    ).encode()
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, help="stage files in a new directory for Actions")
    args = parser.parse_args()
    build = ROOT / "_build"
    extension = ROOT / "vscode-extension"
    vsix = extension / "_build/moon-fwcheck.vsix"
    package = json.loads((extension / "package.json").read_bytes())
    with zipfile.ZipFile(vsix) as archive:
        if json.loads(archive.read("extension/package.json")) != package:
            raise SystemExit("Rebuild the VSIX with python scripts/check_consumer.py vscode")
    files = kit_files(vsix, {demo: build / f"{demo}-demo" for demo in DEMOS})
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
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        raise SystemExit(f"Packaging failed: {error}") from error
