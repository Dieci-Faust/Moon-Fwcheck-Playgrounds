"""Exercise both output modes without touching the checkout's build or VSIX."""

import contextlib
import hashlib
import io
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import check_artifacts as receiver
import package_playgrounds as package


class PackageTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.extension = self.root / "vscode-extension"
        self.vsix = self.extension / "_build/moon-fwcheck.vsix"
        self.vsix.parent.mkdir(parents=True)
        (self.root / "_build").mkdir()
        (self.extension / "dist").mkdir()
        (self.extension / "src").mkdir()
        (self.extension / "src/worker.mjs").write_bytes(b"current worker")
        (self.extension / "test/fixtures").mkdir(parents=True)
        # Minimal trusted tests in the same layout as the checkout. Each can
        # distinguish a matched but outdated 0.12.0 build from the candidate.
        header = b'const {test} = require("node:test"), assert = require("node:assert/strict");\n'
        (self.extension / "test/state.test.cjs").write_bytes(header + b"""
            const host = require("../dist/range.js");
            test("P17 locate", () => assert.equal(typeof host.locateRangePoint, "function"));
            test("P18 return", () => assert.equal(host.lastPoint(), 13));
            test("P20 host copy", () => assert.equal(host.copyCheck(), 13));
            test("P21 receipt", () => assert.equal(host.receive(), 13));
        """)
        (self.extension / "test/range.test.cjs").write_bytes(header + b"""
            test("P18 restore", () => assert.match(require("../dist/rangeView.js").rangeHtml(), /result/));
            test("P19 filter", () => assert.match(require("../dist/rangeView.js").rangeHtml(), /filters/));
            test("P20 copy button", () => assert.match(require("../dist/rangeView.js").rangeHtml(), /copy-check/));
            test("P21 handoff", () => assert.match(require("../dist/rangeView.js").rangeHtml(), /handoff/));
        """)
        (self.extension / "test/point.test.cjs").write_bytes(header + b"""
            test("P18 explain", async () => {
                const engine = await import("../dist/engine.mjs");
                assert.match(engine.rangePointReplay("alias"), /IPv6/);
            });
            test("P21 preview", async () => assert.equal((await import("../dist/engine.mjs")).rangePointPreview(), 13));
        """)
        self.outputs = [(self.root / "_build/Moon-Fwcheck-Playgrounds-0.12.0.zip", []),
                        (self.root / "new/kit", ["--directory", str(self.root / "new/kit")])]

    def stage(self, *, stale=None, same_build=False, matrix_only=False, p17=False, p18=False, p19=None, p20=None):
        # Keep the version and package metadata identical for all variants.
        files = {
            "dist/worker.mjs": b"current worker",
            "dist/range.js": b"exports.locateRangePoint = () => true;",
            "dist/engine.mjs": b"""export function rangeReport() {
                return JSON.stringify({firstGained:{index:3,steps:13},firstLost:{index:5,steps:20},
                    matrix:{indices:[[0,1,2,3],[0,1,2,3],[4,5,6,7]]}});
            }""",
            "dist/rangeView.js": b'exports.rangeHtml = () => \'<table class="matrix"></table>\';',
        }
        if not matrix_only:
            files["dist/engine.mjs"] += b"""
                export function rangePointReplay(raw, index, row, column) {
                    const src = "192.0.2." + row, packet = {sourceIp:src};
                    return JSON.stringify({query:{src,dport:21+column},left:{line:2},right:{line:1},
                        traces:{left:{packet},right:{packet}}});
                }
            """
            files["dist/rangeView.js"] = files["dist/rangeView.js"].replace(
                b'</table>', b'</table><button data-action="point">point</button>')
        p17_files = files.copy()
        if not matrix_only:
            files["dist/range.js"] += b'exports.lastPoint = () => 13;'
            files["dist/rangeView.js"] = files["dist/rangeView.js"].replace(
                b'</button>', b'</button><span>result</span>')
            files["dist/engine.mjs"] = files["dist/engine.mjs"].replace(
                b'const src =', b'if (raw === "alias") return "IPv6"; const src =')
            if not p18:
                files["dist/rangeView.js"] = files["dist/rangeView.js"].replace(b'result', b'result filters')
            if p19 != "state":
                files["dist/range.js"] += b'exports.copyCheck = () => 13;'
            if p19 != "range" and not p18:
                files["dist/rangeView.js"] = files["dist/rangeView.js"].replace(b'filters', b'filters copy-check')
            if p20 != "state":
                files["dist/range.js"] += b'exports.receive = () => 13;'
            if p20 != "range":
                files["dist/rangeView.js"] = files["dist/rangeView.js"].replace(b'copy-check', b'copy-check handoff')
            if p20 != "point":
                files["dist/engine.mjs"] += b'export function rangePointPreview() {return 13;}'
        manifest = json.dumps({"name": "moon-fwcheck", "publisher": "dieci-faust",
                               "version": "0.12.0", "files": list(files)}).encode()
        files.update({"package.json": manifest, "README.md": b"P16"})
        previous = p17_files if p17 else {
            "README.md": b"P15",
            "dist/range.js": b"exports.locateRangePacket = () => true;",
            "dist/worker.mjs": b"old worker",
            "dist/engine.mjs": b'export function rangeReport() { return "{}" }',
            "dist/rangeView.js": b'exports.rangeHtml = () => "no matrix";',
        }
        with zipfile.ZipFile(self.vsix, "w") as archive:
            archive.writestr("[Content_Types].xml", b"<Types/>")
            archive.writestr("extension.vsixmanifest", (
                b'<PackageManifest xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011"><Metadata>'
                b'<Identity Id="moon-fwcheck" Publisher="dieci-faust" Version="0.12.0"/>'
                b'</Metadata></PackageManifest>'))
            for name, data in files.items():
                raw = data if name != stale else previous[name]
                (self.extension / name).write_bytes(raw if same_build else data)
                archive.writestr("extension/" + ("readme.md" if name == "README.md" else name), raw)

    def run_package(self, args):
        files = {"moon-fwcheck.vsix": self.vsix.read_bytes(), "moon-fwcheck-range/09-ports-41/report.json": b"{}",
                 "moon-fwcheck-range/09-ports-41/before.v4": b"old", "moon-fwcheck-range/09-ports-41/after.v4": b"new"}
        with (patch.object(package, "ROOT", self.root), patch.object(package, "kit_files", return_value=files),
              patch.object(sys, "argv", ["test", *args]), contextlib.redirect_stdout(io.StringIO())):
            package.main()

    def assert_rejected(self, members, reason):
        with zipfile.ZipFile(self.vsix, "w") as archive:
            for name, data in members.items():
                archive.writestr(name, data)
        for output, args in self.outputs:
            with self.subTest(output=output.name):
                with self.assertRaisesRegex(ValueError, reason):
                    self.run_package(args)
                self.assertFalse(output.exists())
                self.assertFalse((self.root / "new").exists())
        digest = hashlib.sha256(self.vsix.read_bytes()).hexdigest()
        with patch.object(receiver, "ROOT", self.root), tempfile.TemporaryDirectory() as work:
            with self.assertRaisesRegex(ValueError, reason):
                receiver.unpack(self.vsix, digest, Path(work))
            self.assertFalse(list(Path(work).iterdir()))

    def test_candidate_rejects_stale_local_range_binding(self):
        self.stage()
        with zipfile.ZipFile(self.vsix) as archive:
            files = {name: archive.read(name) for name in archive.namelist()}
        manifest = json.loads(files["extension/package.json"])
        manifest["version"] = "0.13.0"
        self.outputs[0] = (self.root / "_build/Moon-Fwcheck-Playgrounds-0.13.0.zip", [])
        manifest["files"].append("dist/localRange.js")
        files["extension/package.json"] = json.dumps(manifest).encode()
        files["extension.vsixmanifest"] = files["extension.vsixmanifest"].replace(b"0.12.0", b"0.13.0")
        (self.extension / "package.json").write_bytes(files["extension/package.json"])
        script = (package.ROOT / "vscode-extension/src/localRange.ts").read_bytes()
        package.check_range_binding(script)
        for old in (b"2ab842e0", b"5bac4179", b"749631", b"33360384"):
            stale = script.replace(old, b"0" * len(old))
            (self.extension / "dist/localRange.js").write_bytes(stale)
            files["extension/dist/localRange.js"] = stale
            self.assert_rejected(files, "Unexpected local range engine binding")

    def test_vsix_file_set_and_nonempty_members_are_required_before_writing(self):
        self.stage()
        with zipfile.ZipFile(self.vsix) as archive:
            files = {name: archive.read(name) for name in archive.namelist()}
        self.assert_rejected(files | {"extension/extra-note.txt": b"extra"}, "Unexpected VSIX file set")
        for name in ("[Content_Types].xml", "extension.vsixmanifest", "extension/dist/range.js"):
            with self.subTest(name=name):
                missing = files.copy()
                del missing[name]
                self.assert_rejected(missing, "Unexpected VSIX file set")
                self.assert_rejected(files | {name: b""}, "Empty VSIX entry")

    def test_vsix_identity_must_be_unique_and_match_the_checkout(self):
        self.stage()
        with zipfile.ZipFile(self.vsix) as archive:
            files = {name: archive.read(name) for name in archive.namelist()}
        name = "extension.vsixmanifest"
        manifest = files[name]
        for old, new in ((b"moon-fwcheck", b"other"), (b"dieci-faust", b"other"), (b"0.12.0", b"0.11.0"),
                         (b"<Identity ", b"<Other "), (b"</Metadata>", b"<Identity/></Metadata>")):
            with self.subTest(old=old):
                self.assert_rejected(files | {name: manifest.replace(old, new)}, "VSIX identity")
        self.assert_rejected(files | {name: b"<"}, "Invalid VSIX manifest")

    def test_same_version_stale_vsix_leaves_no_output(self):
        for name, same_build in [("README.md", False), ("dist/rangeView.js", False), ("dist/engine.mjs", False),
                                 ("dist/engine.mjs", True), ("dist/rangeView.js", True)]:
            self.stage(stale=name, same_build=same_build)
            for output, args in self.outputs:
                with self.subTest(name=name, same_build=same_build, output=output.name):
                    with self.assertRaisesRegex(ValueError, "Rebuild the VSIX"):
                        self.run_package(args)
                    self.assertFalse(output.exists())
                    self.assertFalse((self.root / "new").exists())

    def test_matching_p16_dist_and_vsix_cannot_ship_as_p17(self):
        self.stage(matrix_only=True)
        for output, args in self.outputs:
            with self.subTest(output=output.name):
                with self.assertRaisesRegex(ValueError, "Rebuild the VSIX"):
                    self.run_package(args)
                self.assertFalse(output.exists())

    def test_matching_dist_and_vsix_cannot_hide_a_stale_controller_or_worker(self):
        for name in ("dist/range.js", "dist/worker.mjs"):
            self.stage(stale=name, same_build=True)
            for output, args in self.outputs:
                with self.subTest(name=name, output=output.name):
                    with self.assertRaisesRegex(ValueError, "Rebuild the VSIX"):
                        self.run_package(args)
                    self.assertFalse(output.exists())
                    self.assertFalse((self.root / "new").exists())

    def test_p17_matched_dist_and_vsix_cannot_hide_one_old_component(self):
        for name, label in [("dist/range.js", "host state"), ("dist/rangeView.js", "view"),
                            ("dist/engine.mjs", "engine")]:
            self.stage(stale=name, same_build=True, p17=True)
            for output, args in self.outputs:
                with self.subTest(name=name, output=output.name):
                    with self.assertRaisesRegex(ValueError, label + " checks failed"):
                        self.run_package(args)
                    self.assertFalse(output.exists())
                    self.assertFalse((self.root / "new").exists())

    def test_p18_view_with_matching_dist_cannot_ship_or_pass_receipt(self):
        self.stage(p18=True)
        for output, args in self.outputs:
            with self.assertRaisesRegex(ValueError, r"not ok \d+ - P19 filter"):
                self.run_package(args)
            self.assertFalse(output.exists())
        with tempfile.TemporaryDirectory() as temp:
            build = Path(temp)
            digest = hashlib.sha256(self.vsix.read_bytes()).hexdigest()
            (build / "dist").mkdir()
            with patch.object(receiver, "ROOT", self.root):
                receiver.unpack(self.vsix, digest, build / "dist")
            with self.assertRaisesRegex(ValueError, r"not ok \d+ - P19 filter"):
                package.check_range_host(self.extension, build)

    def test_p19_controller_or_view_cannot_ship_or_pass_receipt(self):
        for suite in ("state", "range"):
            self.stage(p19=suite)
            self.assert_old_component_rejected("P20")

    def test_p20_controller_view_or_engine_cannot_ship_or_pass_receipt(self):
        for suite in ("state", "range", "point"):
            self.stage(p20=suite)
            self.assert_old_component_rejected("P21")

    def assert_old_component_rejected(self, milestone):
        for output, args in self.outputs:
            with self.assertRaisesRegex(ValueError, r"not ok \d+ - " + milestone):
                self.run_package(args)
            self.assertFalse(output.exists())
        with tempfile.TemporaryDirectory() as temp:
            build = Path(temp)
            digest = hashlib.sha256(self.vsix.read_bytes()).hexdigest()
            (build / "dist").mkdir()
            with patch.object(receiver, "ROOT", self.root):
                receiver.unpack(self.vsix, digest, build / "dist")
            with self.assertRaisesRegex(ValueError, r"not ok \d+ - " + milestone):
                package.check_range_host(self.extension, build)

    def test_p20_and_p21_checks_must_run_in_each_suite(self):
        for suite in ("state", "range", "point"):
            test = self.extension / f"test/{suite}.test.cjs"
            original = test.read_bytes()
            try:
                self.stage()
                for milestone in (["P21"] if suite == "point" else ["P20", "P21"]):
                    prefix = milestone.encode()
                    test.write_bytes(original.replace(b'test("' + prefix, b'test.skip("' + prefix))
                    with self.assertRaisesRegex(ValueError, f"No {milestone} checks ran"):
                        package.check_range_host(self.extension, self.extension)
            finally:
                test.write_bytes(original)

    def test_p18_alone_does_not_count_as_a_p19_check(self):
        self.stage()
        test = self.extension / "test/range.test.cjs"
        for probe in ("", 'test.skip("P19 skipped")', 'test.todo("P19 todo")'):
            with self.subTest(probe=probe):
                test.write_text('const {test} = require("node:test"); test("P18 ok", () => {});' + probe)
                with self.assertRaisesRegex(ValueError, "No P19 checks ran"):
                    package.check_range_host(self.extension, self.extension)

    def test_passing_p21_check_cannot_mask_a_skipped_or_todo_check(self):
        self.stage()
        test = self.extension / "test/range.test.cjs"
        original = test.read_bytes()
        test.write_bytes(original + b'test("P21 focus", () => {});')
        package.check_range_host(self.extension, self.extension)
        for probe in (b'test.skip("P21 focus", () => {});',
                      b'test.todo("P21 focus", () => {});',
                      b'test.todo("P21 focus", () => assert.fail("focus"));'):
            with self.subTest(probe=probe):
                test.write_bytes(original + probe)
                with self.assertRaisesRegex(ValueError, "Skipped or TODO.*P21 focus"):
                    package.check_range_host(self.extension, self.extension)

    def test_missing_or_skipped_checkout_probes_do_not_count(self):
        self.stage()
        for suite, case in [("state", 'test("P17 only", () => {})'), ("range", 'test.skip("P18 skipped")'),
                            ("point", 'test.todo("P18 todo")'), ("range", 'test("other", () => {})')]:
            with self.subTest(suite=suite, case=case):
                test = self.extension / f"test/{suite}.test.cjs"
                original = test.read_bytes()
                try:
                    test.write_bytes(b'const {test} = require("node:test");' + case.encode())
                    with self.assertRaisesRegex(ValueError, "No P18 checks ran"):
                        package.check_range_host(self.extension, self.extension)
                finally:
                    test.write_bytes(original)

    def test_older_host_regressions_are_still_required(self):
        self.stage()
        with (self.extension / "test/state.test.cjs").open("ab") as tests:
            tests.write(b'test("P17 stale button", () => assert.fail("P17 regression"));')
        with self.assertRaisesRegex(ValueError, "host state checks failed"):
            package.check_range_host(self.extension, self.extension)

    def test_receiver_checks_the_unpacked_build_instead_of_local_dist(self):
        for name, p17 in [("dist/range.js", False), ("dist/worker.mjs", False), ("dist/range.js", True),
                          ("dist/rangeView.js", True), ("dist/engine.mjs", True), (None, False)]:
            with self.subTest(name=name, p17=p17), tempfile.TemporaryDirectory() as temp:
                self.stage(stale=name, p17=p17)
                build = Path(temp)
                (build / "dist").mkdir()
                with zipfile.ZipFile(self.vsix) as archive:
                    for member in ("dist/worker.mjs", "dist/range.js", "dist/rangeView.js", "dist/engine.mjs"):
                        (build / member).write_bytes(archive.read("extension/" + member))
                if name:
                    with self.assertRaisesRegex(ValueError, "P17|P18"):
                        package.check_range_host(self.extension, build)
                else:
                    package.check_range_host(self.extension, build)

    def test_current_build_preserves_vsix_bytes(self):
        self.stage()
        for output, args in self.outputs:
            self.run_package(args)
            if args:
                result = (output / "moon-fwcheck.vsix").read_bytes()
            else:
                with zipfile.ZipFile(output) as archive:
                    result = archive.read("moon-fwcheck.vsix")
            self.assertEqual(result, self.vsix.read_bytes())


if __name__ == "__main__":
    unittest.main()
