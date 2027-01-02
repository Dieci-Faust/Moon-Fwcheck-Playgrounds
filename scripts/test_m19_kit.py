"""Exercise the M19 handoff without building a VSIX or running a CLI."""

import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import package_playgrounds as package
from check_artifacts import check_m19_reports
from check_vscode import check_manifest
from fwcheck_cli import SHA256 as REPLAY_CLI_SHA256


M19 = "moon-fwcheck-range/m19/"
INPUTS = M19 + "examples/compare/"


def bundle():
    # kit_files treats the VSIX as opaque bytes. No generated demos are needed.
    with patch.object(package, "DEMOS", {}):
        return package.kit_files(Path(__file__), {})


def receive(files):
    with tempfile.TemporaryDirectory() as temp:
        for name, raw in files.items():
            path = Path(temp) / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(raw)
        check_m19_reports(Path(temp))


class M19KitTest(unittest.TestCase):
    def test_kit_and_extension_instructions(self):
        extension = package.ROOT / "vscode-extension"
        version = check_manifest(extension)["version"]
        readme = (extension / "README.md").read_text(encoding="utf-8")
        self.assertIn(f"Moon-Fwcheck-{version}.vsix", readme)
        files = bundle()
        for name in ("先读我.txt", "moon-fwcheck-range/SOURCE.txt", M19 + "README.md"):
            with self.subTest(file=name):
                self.assertIn(f"v{version}", files[name].decode())
        self.assertIn(REPLAY_CLI_SHA256, files["先读我.txt"].decode())

    def test_round_trip(self):
        files = bundle()
        receive(files)
        self.assertFalse(any(name.endswith(".wasm") for name in files))

    def test_producer_rejects_drift_before_generating_checksums(self):
        read = Path.read_bytes
        for name in ("ufw-before.v4", "ufw-after.v4", "ufw-related.json",
                     "related.json", "related-compact.json", "budget.json", "missing.json"):
            def changed(path, target=name):
                data = read(path)
                return data + b"\n" if path.name == target and "m19" in path.parts else data

            with self.subTest(name=name), patch.object(Path, "read_bytes", changed):
                with self.assertRaises(ValueError) as error:
                    bundle()
                self.assertIn(name, str(error.exception))

    def test_receiver_requires_one_checksum_per_file(self):
        files = bundle()
        manifest = files["SHA256SUMS"]
        row = next(line for line in manifest.splitlines(keepends=True) if line.endswith(b"/ufw-related.json\n"))
        for count in (0, 2):
            files["SHA256SUMS"] = manifest.replace(row, row * count)
            with self.subTest(count=count), self.assertRaises(ValueError):
                receive(files)

    def test_receiver_rejects_changes_even_with_matching_checksums(self):
        original = bundle()
        before, after = INPUTS + "ufw-before.v4", INPUTS + "ufw-after.v4"
        for changes in (
            {before: original[after], after: original[before]},
            {INPUTS + "ufw-related.json": None},
            {M19 + "related.json": original[M19 + "related.json"] + b"\n"},
            {M19 + "verify.py": b"raise AssertionError('Never execute a downloaded verifier')"},
            {M19 + "main.wasm": b"unexpected"},
            {"moon-fwcheck-range/SOURCE.txt": b"unknown revision"},
            {"moon-fwcheck-range/LICENSE": b"wrong license"},
        ):
            files = {name: data for name, data in (original | changes).items()
                     if data is not None and name != "SHA256SUMS"}
            files["SHA256SUMS"] = "".join(
                f"{hashlib.sha256(data).hexdigest()}  {name}\n" for name, data in sorted(files.items())
            ).encode()
            with self.subTest(names=list(changes)), self.assertRaises(ValueError):
                receive(files)


if __name__ == "__main__":
    unittest.main()
