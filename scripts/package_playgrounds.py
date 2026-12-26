"""Bundle the tested VSIX and only the three public synthetic demos."""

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
