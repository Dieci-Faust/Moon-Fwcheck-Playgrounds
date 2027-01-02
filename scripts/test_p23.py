"""Local ZIP and source-selection checks. No Git repositories or Moon needed."""

import hashlib
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import zipfile

import p23


def sha(data):
    return hashlib.sha256(data).hexdigest()


class PackageTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.work = Path(temp.name)
        self.path = self.work / "local fw.zip"
        self.files = {n: n.encode() for n in p23.FW_FILES}
        # Use synthetic manifest bytes without shipping any upstream code.
        pins = {n: sha(self.files[n]) for n in p23.FW_MANIFESTS}
        mock = patch.dict(p23.FW_MANIFESTS, pins)
        mock.start()
        self.addCleanup(mock.stop)
        versions = {"0.5.0": (sha(self.files["moon.mod"]), sha(self.files["moon_fwcheck.mbt"])),
                    "0.4.0": (sha(b"legacy module"), sha(b"legacy version"))}
        mock = patch.dict(p23.FW_VERSIONS, versions, clear=True)
        mock.start()
        self.addCleanup(mock.stop)

    def package(self, extra=()):
        with zipfile.ZipFile(self.path, "w", zipfile.ZIP_DEFLATED) as z:
            for name, data in self.files.items():
                z.writestr(name, data)
            for name in extra:
                z.writestr(name, b"unrelated")
        return sha(self.path.read_bytes())

    def test_only_pinned_files_and_nft_archive(self):
        digest = self.package(["moon.work", "range/query_test.mbt", "cmd/main/main.mbt",
                               "docs/说明 副本.md", "examples/demo/moon.mod", "internal/verify/pkg.generated.mbti"])
        args = SimpleNamespace(fw_package=self.path, fw_sha256=digest, fw_candidate=None,
                               nft=self.work / "nft-repo")
        with patch.object(p23, "archive") as archive:
            app = p23.prepare(self.work, args)
        archive.assert_called_once_with(args.nft, p23.NFT_SHA, self.work / "nft")
        self.assertEqual((app / "moon.mod").read_bytes(), (p23.SOURCE / "moon.mod").read_bytes())
        self.assertIn('"Dieci-Faust/moon_fwcheck@0.5.0"', (app / "moon.mod").read_text())
        self.assertEqual((app / "query.mbt").read_bytes(), (p23.SOURCE / "query.mbt").read_bytes())
        fw = self.work / "fw"
        self.assertEqual({p.relative_to(fw).as_posix(): p.read_bytes()
                          for p in fw.rglob("*") if p.is_file()}, self.files)

    def test_legacy_package_pins_only_the_temporary_consumer(self):
        self.files.update({"moon.mod": b"legacy module", "moon_fwcheck.mbt": b"legacy version"})
        args = SimpleNamespace(fw_package=self.path, fw_sha256=self.package(), fw_candidate=None,
                               nft=self.work / "nft-repo")
        with patch.object(p23, "archive"):
            app = p23.prepare(self.work, args)
        self.assertEqual(p23.fw_version(self.work / "fw"), "0.4.0")
        self.assertIn('"Dieci-Faust/moon_fwcheck@0.4.0"', (app / "moon.mod").read_text())
        self.assertIn('"Dieci-Faust/moon_fwcheck@0.5.0"', (p23.SOURCE / "moon.mod").read_text())
        self.assertEqual((app / "query.mbt").read_bytes(), (p23.SOURCE / "query.mbt").read_bytes())

    def test_repinned_mixed_versions_stop_before_nft_or_moon(self):
        for index, (name, data) in enumerate([("moon.mod", b"legacy module"),
                                              ("moon_fwcheck.mbt", b"legacy version"),
                                              ("moon.mod", b"unknown module")]):
            with self.subTest(name=name, data=data), patch.dict(self.files, {name: data}):
                args = SimpleNamespace(fw_package=self.path, fw_sha256=self.package())
                with patch.object(p23, "archive") as archive, self.assertRaisesRegex(RuntimeError, "manifest"):
                    p23.prepare(self.work / str(index), args)
                archive.assert_not_called()

    def test_pin_before_zip_and_no_fallback(self):
        self.path.write_bytes(b"not a zip")
        args = SimpleNamespace(fw_package=self.path, fw_sha256="0" * 64)
        with patch.object(p23, "archive") as archive, self.assertRaisesRegex(RuntimeError, "SHA-256"):
            p23.prepare(self.work, args)
        archive.assert_not_called()
        with self.assertRaises(zipfile.BadZipFile):
            p23.unpack_fw(self.path, sha(self.path.read_bytes()), self.work / "fw")

    def test_repinned_wrong_or_incomplete_package(self):
        for name in p23.FW_MANIFESTS:
            with self.subTest(name=name), patch.dict(self.files, {name: b"other"}):
                with self.assertRaisesRegex(RuntimeError, "manifest"):
                    p23.unpack_fw(self.path, self.package(), self.work / name / "fw")
        for name in p23.CANDIDATE_FILES:
            with self.subTest(name=name), patch.dict(self.files):
                del self.files[name]
                with self.assertRaisesRegex(RuntimeError, "missing"):
                    p23.unpack_fw(self.path, self.package(), self.work / "fw")
        self.files["analyzer.mbt"] = b"x" * (p23.MAX_MEMBER + 1)
        with self.assertRaisesRegex(RuntimeError, "invalid"):
            p23.unpack_fw(self.path, self.package(), self.work / "fw")

    def test_crlf_manifest_still_requires_the_exact_outer_pin(self):
        self.files["moon.mod"] = b"first\nsecond\n"
        p23.FW_VERSIONS["0.5.0"] = sha(self.files["moon.mod"]), sha(self.files["moon_fwcheck.mbt"])
        previous = self.package()
        self.files["moon.mod"] = b"first\r\nsecond\r\n"
        current = self.package()
        with self.assertRaisesRegex(RuntimeError, "SHA-256"):
            p23.unpack_fw(self.path, previous, self.work / "fw")
        p23.unpack_fw(self.path, current, self.work / "fw")
        self.assertEqual((self.work / "fw/moon.mod").read_bytes(), self.files["moon.mod"])

    def test_unsafe_and_ambiguous_members(self):
        link = zipfile.ZipInfo("link")
        link.external_attr = stat.S_IFLNK << 16
        # ZipInfo's constructor normalizes backslashes on Windows.
        backslash = zipfile.ZipInfo()
        backslash.filename = r"range\other"
        for name in ("../escape", "range/../escape", "/abs", "C:/abs", "file:stream",
                     backslash, "range//other", "Range/QUERY.mbt", "range/extra.mbt", link):
            with self.subTest(name=name), self.assertRaisesRegex(RuntimeError, "unsafe|unexpected"):
                p23.unpack_fw(self.path, self.package([name]), self.work / "fw")
        with self.assertWarns(UserWarning):
            digest = self.package(["moon.mod"])
        with self.assertRaisesRegex(RuntimeError, "duplicate"):
            p23.unpack_fw(self.path, digest, self.work / "fw")
        self.assertFalse((self.work / "escape").exists())
        self.assertFalse((self.work / "fw").exists())

    def test_cli_requires_unambiguous_source_and_pin(self):
        package = ["--fw-package", self.path]
        pin = ["--fw-sha256", "a" * 64]
        for args in (package, pin, [*package, "--fw-sha256", "a" * 63],
                     ["--fw-package", "missing.zip", *package, *pin],
                     ["--fw-sha256", "0" * 64, *package, *pin],
                     [*package, *pin, *package, *pin],
                     [*package, "--fw-sha256", "g" * 64], [*package, *pin, "--fw", self.work],
                     [*package, *pin, "--fw-candidate", self.work], [*pin, "--fw", self.work]):
            with self.subTest(args=args):
                p = subprocess.run([sys.executable, "-IB", p23.__file__, "--check", *args],
                                   capture_output=True, timeout=15)
                self.assertEqual((p.returncode, p.stdout), (2, b""))
                self.assertIn(b"error:", p.stderr)


if __name__ == "__main__":
    unittest.main()
