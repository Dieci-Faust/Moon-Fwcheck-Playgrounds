"""Offline inventory checks. Add --fwcheck PATH to run the pinned MoonBit integration."""

import argparse
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

if __package__:
    from . import screen_holdout as holdout
else:
    import screen_holdout as holdout


FWCHECK = None
BRIDGES = holdout.ROOT / "bridges"
PUBLIC = {"openstack-neutron", "flannel", "moby", "kubernetes", "go-iptables"}


def candidate(label, family, digest):
    return {"id": label, "family": family, "sha256LF": digest}


def invoke(fwcheck, metadata):
    return subprocess.run(
        [sys.executable, holdout.__file__, "--fwcheck", fwcheck, metadata],
        capture_output=True, timeout=100,
    )


class InventoryTests(unittest.TestCase):
    def test_public_inventory_and_catalog(self):
        families, digests = holdout.inventory(BRIDGES)
        self.assertEqual((len(holdout.public_files(BRIDGES)), len(families), len(digests)), (24, 10, 21))
        self.assertTrue(PUBLIC <= families)
        catalog = json.loads((BRIDGES / holdout.CASES.parent / "catalog.json").read_bytes())
        self.assertEqual(set(catalog), PUBLIC)
        for family, record in catalog.items():
            self.assertEqual(len(record["cases"]), 2)
            for name, info in record["cases"].items():
                rule = BRIDGES / holdout.CASES / family / name
                self.assertEqual(holdout.sha256(holdout.normalized(rule)), info["rulesSha256LF"])
                self.assertIn(info["rulesSha256LF"], digests)

    def test_missing_edited_and_uncatalogued_even_with_duplicate_content(self):
        files = holdout.public_files(BRIDGES)
        duplicate = "sarif/fixtures/before.v4"
        self.assertEqual(files[duplicate], files["mooncap/fixtures/before.v4"])
        missing = files.copy()
        del missing[duplicate]
        for changed in (missing, files | {duplicate: "a" * 64},
                        files | {"sarif/fixtures/extra.v4": files[duplicate]}):
            with patch.object(holdout, "public_files", return_value=changed):
                with self.assertRaises(holdout.ScreenError):
                    holdout.inventory(BRIDGES)
        with patch.object(holdout, "HISTORY", {"retired": {"b" * 64}}):
            with self.assertRaises(holdout.ScreenError):
                holdout.inventory(BRIDGES)

    def test_retired_versions_keep_family_and_all_previous_content(self):
        files = {"minimal-consumer/cases/fixtures/moby/current.v4": "c" * 64}
        history = {"moby": {"a" * 64, "b" * 64}, "removed": {"d" * 64}}
        self.assertEqual(holdout.exclusions(files, history),
                         ({"moby", "removed"}, {label * 64 for label in "abcd"}))

    def test_public_families_caches_and_line_endings(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            sources = {
                "policy/fixtures/four/before.v4": b"first\r\n",
                "vscode/fixtures/second.v6": b"first\n",
                "minimal-consumer/cases/fixtures/moby/first.v4": b"first\n",
                "minimal-consumer/cases/fixtures/flannel/second.v6": b"second\r",
                "policy/.mooncakes/other/ignored.v4": b"ignored",
                "policy/_build/demo/ignored.v6": b"ignored",
                "policy/fixtures/ignored.json": b"ignored",
            }
            for name, data in sources.items():
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                (root / name).write_bytes(data)
            self.assertEqual(holdout.exclusions(holdout.public_files(root), {}), (
                {"playgrounds-policy", "playgrounds-vscode", "moby", "flannel"},
                {holdout.sha256(b"first\n"), holdout.sha256(b"second\r")},
            ))

    def test_late_overlap_keeps_order_and_m10_exclusions(self):
        groups = [
            {"family": "renamed", "ids": ["a", "c"], "reason": "needsReview"},
            {"family": "old", "ids": ["b"], "reason": "seenFamily"},
            {"family": "moby", "ids": ["d"], "reason": "needsReview"},
            {"family": "new", "ids": ["e", "f"], "reason": "needsReview"},
            {"family": "other", "ids": ["g"], "reason": "seenContent"},
        ]
        rows = [candidate(i, group["family"], holdout.sha256(i.encode()))
                for group in groups for i in group["ids"]]
        report = holdout.extend_report({"groups": groups, "candidates": len(rows)},
                                       rows, {"moby"}, {holdout.sha256(b"b"), holdout.sha256(b"c")})
        self.assertEqual((report["excluded"], report["pending"]), (5, 2))
        self.assertEqual([g["reason"] for g in report["groups"]],
                         ["seenContent", "seenFamily", "seenFamily", "needsReview", "seenContent"])
        self.assertNotIn(holdout.sha256(b"c"), json.dumps(report))

    def test_reject_unverified_sources_before_launch(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(holdout.subprocess, "run") as run:
            root = Path(tmp)
            (root / holdout.M10).mkdir(parents=True)
            pins = {name: holdout.sha256(name.encode() + b"\n") for name in holdout.PINS}
            for name in holdout.PINS:
                (root / holdout.M10 / name).write_bytes(name.encode() + b"\r\n")
            with patch.object(holdout, "PINS", pins):
                for name in pins:
                    path = root / holdout.M10 / name
                    original = path.read_bytes()
                    path.write_bytes(b"unverified")
                    with self.assertRaises(holdout.ScreenError):
                        holdout.run_m10(root, b"[]")
                    path.write_bytes(original)
            run.assert_not_called()

    def test_external_metadata_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp)
            (source / "private.json").write_bytes(b"[]")
            for path in (source / "private.json", holdout.ROOT / "vscode-extension/package.json"):
                with self.assertRaises(holdout.ScreenError):
                    holdout.screen(source, path)
            result = invoke(source, source / "private.json")
            self.assertEqual(result.returncode, 2)
            self.assertFalse(result.stdout)
            self.assertNotIn(b"private.json", result.stderr)

    def test_blank_and_malformed_batches_do_not_launch_moon(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(holdout, "run_m10") as run:
            metadata = Path(tmp) / "private.json"
            (Path(tmp) / "fwcheck").mkdir()
            row = candidate("a", "example", "a" * 64)
            for value in (b"", b" \r\n", b"[]", b"null", b"{}", b"[", b"[\xff]", b"[1]",
                          json.dumps([row | {"raw": "private"}]).encode(),
                          json.dumps([row]).replace('{"id"', '{"id":"dup","id"').encode()):
                metadata.write_bytes(value)
                with self.assertRaises(holdout.ScreenError):
                    holdout.screen(Path(tmp) / "fwcheck", metadata)
            run.assert_not_called()

    def test_hard_link_inside_repository(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(holdout, "run_m10") as run:
            source = Path(tmp) / "fwcheck"
            source.mkdir()
            metadata = Path(tmp) / "external.json"
            metadata.write_text(json.dumps([candidate("a", "example", "a" * 64)]), encoding="utf-8")
            (source / "private.json").hardlink_to(metadata)
            with self.assertRaises(holdout.ScreenError):
                holdout.screen(source, metadata)
            run.assert_not_called()

    def test_repository_temp_directory_rejected_before_copy(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(tempfile, "tempdir", tmp):
            with patch.object(holdout, "normalized") as read:
                with self.assertRaises(holdout.ScreenError):
                    holdout.run_m10(Path(tmp), b"[]")
                read.assert_not_called()

    def test_directory_identity_even_if_lexical_path_differs(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp).resolve()
            private = source / "sub" / "private.json"
            private.parent.mkdir()
            private.write_bytes(b"[{}]")
            with patch.object(Path, "is_relative_to", return_value=False), patch.object(holdout, "run_m10") as run:
                with self.assertRaises(holdout.ScreenError):
                    holdout.screen(source, private)
                run.assert_not_called()


class IntegrationTests(unittest.TestCase):
    def setUp(self):
        if FWCHECK is None:
            self.skipTest("supply --fwcheck for M10")
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.metadata = Path(directory.name) / "private-candidates.json"

    def test_public_families_and_renamed_copies(self):
        rows, expected = [], []
        for family in sorted(PUBLIC):
            label = "edit-" + family
            rows.append(candidate(label, family, holdout.sha256(label.encode())))
            expected.append({"family": family, "ids": [label], "reason": "seenFamily"})
            for i, path in enumerate(sorted((BRIDGES / holdout.CASES / family).glob("*.v[46]"))):
                alias = f"copy-{family}-{i}"
                rows.append(candidate(alias, alias, holdout.sha256(holdout.normalized(path))))
                expected.append({"family": alias, "ids": [alias], "reason": "seenContent"})
        self.metadata.write_text(json.dumps(rows), encoding="utf-8")
        result = invoke(FWCHECK, self.metadata)
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["groups"], expected)
        self.assertEqual((report["excluded"], report["pending"]), (15, 0))
        self.assertEqual(report["inventorySha256"], holdout.INVENTORY_SHA256)

    def test_m10_and_public_fixtures(self):
        seen = json.loads((FWCHECK / holdout.M10 / "seen.json").read_bytes())
        pilot = json.loads((FWCHECK / holdout.M10 / "pilot.json").read_bytes())
        public = holdout.ROOT / "bridges/vscode/fixtures/unicode.v6"
        rows = [
            candidate("edit", "renamed", "a" * 64),
            candidate("draft", "unseen", "b" * 64),
            candidate("pilot-edit", pilot[0]["family"], "c" * 64),
            candidate("copy", "renamed", holdout.sha256(holdout.normalized(public))),
            candidate("pilot-copy", "alias", pilot[0]["sha256LF"]),
            candidate("old", "known", next(iter(seen["families"][0]["sha256LF"].values()))),
            candidate("variant", "unseen", "b" * 64),
        ]
        self.metadata.write_text(json.dumps(rows), encoding="utf-8")
        result = invoke(FWCHECK, self.metadata)
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["screenCommit"], holdout.SCREEN_COMMIT)
        self.assertEqual(report["baseCommit"], seen["baseCommit"])
        self.assertEqual((report["excluded"], report["pending"]), (5, 2))
        self.assertEqual([(g["ids"], g["reason"]) for g in report["groups"]], [
            (["edit", "copy"], "seenContent"), (["draft", "variant"], "needsReview"),
            (["pilot-edit"], "seenFamily"), (["pilot-copy"], "seenContent"),
            (["old"], "seenContent"),
        ])
        for row in rows:
            self.assertNotIn(row["sha256LF"].encode(), result.stdout)

    def test_whole_batch_rejected_without_leaks(self):
        first = candidate("private-id", "playgrounds-policy", "a" * 64)
        invalid = [
            json.dumps([first, candidate("private-id", "other", "b" * 64)]),
            json.dumps([first, candidate("second", "other", "a" * 64)]),
            json.dumps([first | {"unexpected": "private-data"}]),
            json.dumps([first | {"sha256LF": "A" * 64}]),
            json.dumps([first | {"family": "invalid family"}]),
            json.dumps([first]).replace('{"id"', '{"id":"duplicate","id"'),
            "private-data",
        ]
        for data in invalid:
            self.metadata.write_text(data, encoding="utf-8")
            result = invoke(FWCHECK, self.metadata)
            self.assertEqual(result.returncode, 2)
            self.assertFalse(result.stdout)
            self.assertNotIn(b"private", result.stderr)
            self.assertNotIn(str(self.metadata.parent).encode(), result.stderr)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fwcheck", type=Path)
    FWCHECK = parser.parse_args().fwcheck
    unittest.main(argv=[sys.argv[0]])
