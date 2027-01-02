"""Offline inventory checks. Add --fwcheck PATH to run the pinned MoonBit integration."""

import argparse
import ast
import json
import re
import runpy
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
M18 = holdout.ROOT / holdout.M18
LOCAL_RANGE = holdout.ROOT / "vscode-extension/test/localRange.test.cjs"
PUBLIC = {"openstack-neutron", "flannel", "moby", "kubernetes", "go-iptables"}
NFTCHECK_SHARED = ("nftcheck/fixtures/multichain.nft", "nftcheck/fixtures/tied.nft",
                   "mooncap/fixtures/after.v4")
# Moon-Nftcheck 93f2d96, fixtures/input.nft. The bridge has its own version.
UPSTREAM_INPUT = "5ad40dccb0cfe6549cfe125948362ec5262f9470d76067c9cec59c018f96ca8c"
# Moon-Fwcheck 22f268a, benchmarks/m10/seen.json. Also used by MCP and VS Code.
M19_RULES = (
    "1bd28d7253c6e27a7b13af355f15c882fc8090c08f5a09966a603fb00effbb2d",
    "30e63ae07992b0f53efca684b807c66b219403b467613503120843af08a93509",
)


def candidate(label, family, digest):
    return {"id": label, "family": family, "sha256LF": digest}


def local_range_policies():
    """Read JSON-compatible JS literals without loading the extension or executing tests."""
    source = LOCAL_RANGE.read_text(encoding="utf-8")

    def strings(pattern, count=1):
        # Two tests append the same suffix. A different second edit needs review.
        matches = re.findall(pattern, source)
        if len(matches) != count or len(set(matches)) != 1:
            raise AssertionError(f"Review localRange.test.cjs policy extraction: {pattern}")
        return json.loads("[" + matches[0] + "]")

    def replace_once(text, pattern):
        old, new = strings(pattern)
        if old not in text or "$" in new:
            raise AssertionError(f"Review the localRange.test.cjs replacement: {pattern}")
        return text.replace(old, new, 1)

    before, = strings(r'const before = (".*");')
    after = replace_once(before, r'const after = before\.replace\((".*")\);')
    suffix, = strings(r'fs\.appendFile\(s\.b\.fsPath, (".*")\);', count=2)
    malformed, = strings(r'fs\.writeFile\(s\.b\.fsPath, (".*")\);')
    original = holdout.normalized(M18 / "10-ssh/before.v4").decode()
    ssh = replace_once(original, r'const edited = original\.replace\((".*")\);')
    texts = {"before": before, "after": after, "late-edit": after + suffix,
             "malformed": malformed, "ssh": ssh}
    return {name: text.encode().replace(b"\r\n", b"\n") for name, text in texts.items()}


def review_8443_policies():
    """Read shared inputs and rebuild web and VS Code variants without launching tools."""
    source = runpy.run_path(str(BRIDGES / "mcp/test_server.py"))
    policies = {name.lower().replace("_", "-"): source[name].encode().replace(b"\r\n", b"\n")
                for name in ("BEFORE", "AFTER", "BAD", "LIMIT_BEFORE", "LIMIT_AFTER")}
    # Moon-Fwcheck scripts/check_web.py keeps the last LF. The strings in
    # cmd/web/review_wbtest.mbt end at COMMIT or the incomplete table header.
    policies["gain"] = policies["before"].replace(b".40/29", b".40/30")
    for name in ("before", "after", "gain"):
        policies[name + "-mbt"] = policies[name].removesuffix(b"\n")
    policies["allow"] = b"*filter\n:INPUT ACCEPT\nCOMMIT"
    policies["deny"] = b"*filter\n:INPUT DROP\nCOMMIT"
    policies["unsupported"] = b"*filter\n:INPUT DROP\n-A INPUT -j REJECT\nCOMMIT"
    policies["fragment"] = b"*filter"
    editor = local_range_policies()
    for side in ("before", "after"):
        if policies[side] != editor[side]:
            raise AssertionError(f"Review divergent VS Code and MCP {side} rules.")
    policies["late-edit"] = editor["late-edit"]
    policies["malformed"] = editor["malformed"]
    return policies


def migration_digests():
    """Reconstruct only checked-in synthetic P23 inputs, never external candidates."""
    source = BRIDGES / "migration"
    digests = set()

    def collect(name, old, new, *args, **kwargs):
        for data in (old, new):
            if isinstance(data, bytes) and data not in (b"", b"\xff", b"bad"):
                digests.add(holdout.sha256(data.replace(b"\r\n", b"\n")))

    runpy.run_path(str(source / "check.py"))["scenarios"](source, collect, collect)
    # The MoonBit fixtures are single-line byte literals with ASCII and LF escapes.
    tests = (source / "audit_wbtest.mbt").read_text(encoding="utf-8")
    for literal in re.findall(r'let \w+ = (b"[^"\n]*")', tests):
        digests.add(holdout.sha256(ast.literal_eval(literal)))
    return digests


def invoke(fwcheck, metadata):
    return subprocess.run(
        [sys.executable, holdout.__file__, "--fwcheck", fwcheck, metadata],
        capture_output=True, timeout=100,
    )


def ipset_policies():
    """Rebuild the complete LF inputs to P2's parser, including the counterexamples."""
    def policy(*rules):
        return ("*filter\n:INPUT DROP [0:0]\n" + "\n".join(rules) + "\nCOMMIT\n").encode()

    def rule(cidr, action="ACCEPT"):
        return f"-A INPUT -s {cidr} -p tcp --dport 443 -j {action}"

    for prefix, before, after in (
        ("192.0.2.", "8/31 10/31 10/31 12/32 13/32 15/32", "8/30 12/31 15/32"),
        ("2001:db8::", "8/127 a/127 a/127 c/128 d/128 f/128", "8/126 c/127 f/128"),
    ):
        for sources in (before, after):
            yield policy(*(rule(prefix + cidr) for cidr in sources.split()))
    exception = rule("192.0.2.10/32", "DROP")
    yield policy(rule("192.0.2.8/31"), exception, rule("192.0.2.10/31"))
    yield policy(rule("192.0.2.8/30"), exception)
    yield policy("-A INPUT -i lan0 -p tcp --dport 443 -j ACCEPT", "-A INPUT -p tcp --dport 80 -j REJECT")
    yield policy("-A INPUT -j DROP")


def nftcheck_narrowed():
    """Match the bridge's replace_all on the embedded text, including its final LF."""
    data = holdout.normalized(BRIDGES / "nftcheck/fixtures/input.nft")
    return data.replace(b"192.0.2.0/24", b"192.0.2.0/30")


def range_replay_policies():
    """Rebuild the binding counterexamples and the two-sided OUTPUT replay inputs."""
    ssh = holdout.normalized(M18 / "10-ssh/before.v4")
    yield "rule-order", ssh.replace(b"192.0.2.0/24", b"192.0.2.0/28", 1)
    yield "rule-order", local_range_policies()["ssh"]
    # The MoonBit multiline string ends at COMMIT. Only range_left has a final LF.
    header = b"*filter\n:OUTPUT DROP [0:0]\n"
    allow = b"-A OUTPUT -o wan0 -p tcp --dport 21:22 -j ACCEPT\nCOMMIT"
    yield "playgrounds-vscode", header + b"COMMIT\n"
    for prefix in (b"", b"-A OUTPUT -p udp -j DROP\n", b"-A OUTPUT -p udp -j ACCEPT\n"):
        yield "playgrounds-vscode", header + prefix + allow


def netpol_policies():
    """Moon-Netpol 5c3ea66, examples/playgrounds. The main literal has no final LF."""
    yield (b"*filter\n:INPUT DROP [0:0]\n"
           b"-A INPUT -d 198.51.100.20/32 -p tcp --dport 443 -j ACCEPT\n"
           b"-A INPUT -d 192.0.2.11/32 -p tcp --dport 443 -i demo0 -j ACCEPT\nCOMMIT")
    # main_wbtest.mbt also exercises a fragment and a missing COMMIT.
    yield b"-A INPUT -p tcp --dport 80 -j DROP\n"
    yield b"*filter\n:INPUT DROP [0:0]\n"
    yield b"*filter\n:FORWARD DROP [0:0]\n-A FORWARD -i demo0 -o demo1 -j ACCEPT\nCOMMIT\n"
    yield b"*filter\n:INPUT ACCEPT [0:0]\n-A INPUT -p tcp --dport 80 -j REJECT\nCOMMIT\n"
    yield b"*filter\n:INPUT DROP [0:0]\nCOMMIT\n"


class InventoryTests(unittest.TestCase):
    def test_public_inventory_and_catalog(self):
        families, digests = holdout.inventory(BRIDGES)
        files = holdout.public_files(BRIDGES)
        self.assertEqual((len(files), len(set(files.values()))), (31, 27))
        self.assertEqual((len(families), len(digests)), (20, 102))
        self.assertTrue(PUBLIC <= families)
        catalog = json.loads((BRIDGES / holdout.CASES.parent / "catalog.json").read_bytes())
        self.assertEqual(set(catalog), PUBLIC)
        for family, record in catalog.items():
            self.assertEqual(len(record["cases"]), 2)
            for name, info in record["cases"].items():
                rule = BRIDGES / holdout.CASES / family / name
                self.assertEqual(holdout.sha256(holdout.normalized(rule)), info["rulesSha256LF"])
                self.assertIn(info["rulesSha256LF"], digests)

    def test_review_8443_inputs_share_one_family(self):
        families, digests = holdout.inventory(BRIDGES)
        policies = review_8443_policies()
        self.assertEqual(policies["limit-after"],
                         holdout.normalized(BRIDGES / "policy/fixtures/access/before.v4"))
        self.assertEqual(len(set(policies.values())), 15)
        self.assertIn("playgrounds-review-8443", families)
        for name, data in policies.items():
            digest = holdout.sha256(data)
            self.assertIn(digest, holdout.HISTORY["playgrounds-review-8443"],
                          f"Register the {name} rule under playgrounds-review-8443: {digest}")
            self.assertIn(digest, digests)

    def test_migration_inputs_and_inline_variants(self):
        families, digests = holdout.inventory(BRIDGES)
        self.assertIn("playgrounds-migration", families)
        inputs = migration_digests()
        self.assertEqual(len(inputs), 35)
        self.assertTrue(inputs <= digests)

    def test_m18_archive_bytes_and_normalized_rules(self):
        manifest = (M18 / "SHA256SUMS.txt").read_text(encoding="utf-8")
        expected = {line[66:]: line[:64] for line in manifest.splitlines()}
        actual = {path.relative_to(M18).as_posix(): holdout.sha256(path.read_bytes())
                  for path in M18.rglob("*") if path.is_file()
                  and path.name not in {".gitattributes", "README.md", "SHA256SUMS.txt"}}
        self.assertEqual(len(expected), 48)
        self.assertEqual(expected, actual)
        _, digests = holdout.inventory(BRIDGES)
        files = holdout.public_files(M18)
        self.assertEqual((len(files), len(set(files.values()))), (22, 6))
        self.assertTrue(set(files.values()) <= digests)
        for name, digest in files.items():
            number = int(name[:2])
            family = "rule-order" if number == 10 else "admin-ssh" if 7 <= number <= 9 else "dns-transports"
            self.assertIn(digest, holdout.HISTORY[family])
        read = holdout.normalized
        target = M18 / "10-ssh/after.v4"
        with patch.object(holdout, "normalized", lambda path: b"changed" if path == target else read(path)):
            with self.assertRaisesRegex(holdout.ScreenError, "fixture paths"):
                holdout.inventory(BRIDGES)

    def test_m19_rules_keep_their_upstream_family(self):
        families, digests = holdout.inventory(BRIDGES)
        rules = M18.parent / "m19/examples/compare"
        self.assertEqual(tuple(holdout.sha256(holdout.normalized(rules / f"ufw-{side}.v4"))
                               for side in ("before", "after")), M19_RULES)
        self.assertIn("ufw-framework", families)
        self.assertTrue(set(M19_RULES) <= holdout.HISTORY["ufw-framework"])
        self.assertTrue(set(M19_RULES) <= digests)

    def test_range_replay_variants_keep_their_source_families(self):
        families, digests = holdout.inventory(BRIDGES)
        inputs = [(family, holdout.sha256(data)) for family, data in range_replay_policies()]
        self.assertEqual(len({digest for _, digest in inputs}), 6)
        for family, digest in inputs:
            self.assertIn(family, families)
            self.assertIn(digest, holdout.HISTORY[family])
            self.assertIn(digest, digests)

    def test_netpol_inputs_are_permanently_excluded(self):
        families, digests = holdout.inventory(BRIDGES)
        expected = {holdout.sha256(data) for data in netpol_policies()}
        self.assertEqual(len(expected), 6)
        self.assertIn("moon-netpol", families)
        self.assertTrue(expected <= holdout.HISTORY["moon-netpol"])
        self.assertTrue(expected <= digests)

    def test_nftcheck_preserves_shared_and_distinct_rules(self):
        families, digests = holdout.inventory(BRIDGES)
        files = holdout.public_files(BRIDGES)
        upstream = {files[path] for path in NFTCHECK_SHARED} | {UPSTREAM_INPUT}
        self.assertTrue({"playgrounds-nftcheck", "moon-nftcheck"} <= families)
        self.assertTrue(upstream <= holdout.HISTORY["moon-nftcheck"])
        bridge = files["nftcheck/fixtures/input.nft"]
        narrowed = holdout.sha256(nftcheck_narrowed())
        self.assertIn(narrowed, holdout.HISTORY["playgrounds-nftcheck"])
        self.assertEqual(len(upstream | {bridge, narrowed}), 6)
        self.assertTrue(upstream | {bridge, narrowed} <= digests)

    def test_generated_policies_and_source_drift(self):
        families, digests = holdout.inventory(BRIDGES)
        self.assertIn("playgrounds-ipset", families)
        self.assertTrue({holdout.sha256(data) for data in ipset_policies()} <= digests)
        read = holdout.normalized
        for changed in ("compact.mbt", "report.mbt", "report_wbtest.mbt"):
            target = BRIDGES / "ipset/example" / changed
            with patch.object(holdout, "normalized", lambda path: b"changed" if path == target else read(path)):
                with self.assertRaisesRegex(holdout.ScreenError, "IPSet"):
                    holdout.inventory(BRIDGES)

    def test_missing_edited_and_uncatalogued_even_with_duplicate_content(self):
        files = holdout.public_files(BRIDGES)
        duplicate = "sarif/fixtures/before.v4"
        self.assertEqual(files[duplicate], files["mooncap/fixtures/before.v4"])
        missing = files.copy()
        del missing[duplicate]
        m18 = holdout.public_files(M18)
        for changed in (missing, files | {duplicate: "a" * 64},
                        files | {"sarif/fixtures/extra.v4": files[duplicate]}):
            by_root = {BRIDGES: changed, M18: m18}
            with patch.object(holdout, "public_files", side_effect=by_root.__getitem__):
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
                "nftcheck/fixtures/input.nft": b"third\r\n",
                "nftcheck/.mooncakes/other/ignored.nft": b"ignored",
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
                {"playgrounds-policy", "playgrounds-vscode", "playgrounds-nftcheck", "moby", "flannel"},
                {holdout.sha256(b"first\n"), holdout.sha256(b"second\r"), holdout.sha256(b"third\n")},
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

    def test_generated_and_access_policies_exclude_the_whole_family(self):
        access = BRIDGES / "policy/fixtures/access"
        rules = [*ipset_policies(), holdout.normalized(access / "before.v4"),
                 holdout.normalized(access / "after.v4")]
        rows = [candidate("edited", "playgrounds-ipset", "a" * 64),
                candidate("related", "alias-0", "b" * 64),
                candidate("other", "unseen", "c" * 64)]
        rows.extend(candidate(f"copy-{i}", f"alias-{i}", holdout.sha256(data))
                    for i, data in enumerate(rules))
        self.metadata.write_text(json.dumps(rows), encoding="utf-8")
        report = holdout.screen(FWCHECK, self.metadata)
        self.assertEqual((report["excluded"], report["pending"]), (12, 1))
        groups = report["groups"]
        self.assertEqual(groups[1]["ids"], ["related", "copy-0"])
        self.assertEqual([g["reason"] for g in groups],
                         ["seenFamily", "seenContent", "needsReview"] + ["seenContent"] * 9)

    def test_m18_original_families_and_renamed_rules(self):
        families = ("dns-transports", "admin-ssh", "rule-order")
        rows = [candidate(f"edit-{i}", family, holdout.sha256(family.encode()))
                for i, family in enumerate(families)]
        rows.append(candidate("related", "alias-0", "a" * 64))
        files = holdout.public_files(M18)
        narrowed = files["10-ssh/after.v4"]
        copies = [narrowed, *sorted(set(files.values()) - {narrowed})]
        rows.extend(candidate(f"copy-{i}", f"alias-{i}", digest)
                    for i, digest in enumerate(copies))
        rows.append(candidate("other", "independent", "b" * 64))
        self.metadata.write_text(json.dumps(rows), encoding="utf-8")
        report = holdout.screen(FWCHECK, self.metadata)
        self.assertEqual((report["excluded"], report["pending"]), (10, 1))
        self.assertEqual(report["groups"][3]["ids"], ["related", "copy-0"])
        self.assertEqual([g["reason"] for g in report["groups"]],
                         ["seenFamily"] * 3 + ["seenContent"] * 6 + ["needsReview"])

    def test_m19_original_family_and_renamed_rules(self):
        rows = [candidate("edit", "ufw-framework", "a" * 64),
                candidate("variant", "renamed", "b" * 64),
                candidate("before", "renamed", M19_RULES[0]),
                candidate("after", "alias", M19_RULES[1]),
                candidate("other", "independent", "c" * 64)]
        self.metadata.write_text(json.dumps(rows), encoding="utf-8")
        report = holdout.screen(FWCHECK, self.metadata)
        self.assertEqual((report["excluded"], report["pending"]), (4, 1))
        self.assertEqual([(g["ids"], g["reason"]) for g in report["groups"]], [
            (["edit"], "seenFamily"), (["variant", "before"], "seenContent"),
            (["after"], "seenContent"), (["other"], "needsReview"),
        ])

    def test_range_replay_copies_edits_and_unrelated_control(self):
        rows = [candidate("ssh-edit", "rule-order", "a" * 64),
                candidate("output-edit", "playgrounds-vscode", "b" * 64),
                candidate("related", "alias-0", "c" * 64),
                candidate("other", "independent", "d" * 64)]
        rows.extend(candidate(f"copy-{i}", f"alias-{i}", holdout.sha256(data))
                    for i, (_, data) in enumerate(range_replay_policies()))
        self.metadata.write_text(json.dumps(rows), encoding="utf-8")
        report = holdout.screen(FWCHECK, self.metadata)
        self.assertEqual((report["excluded"], report["pending"]), (9, 1))
        self.assertEqual([(g["ids"], g["reason"]) for g in report["groups"]], [
            (["ssh-edit"], "seenFamily"), (["output-edit"], "seenFamily"),
            (["related", "copy-0"], "seenContent"), (["other"], "needsReview"),
            *[([f"copy-{i}"], "seenContent") for i in range(1, 6)],
        ])

    def test_netpol_family_aliases_and_unrelated_control(self):
        rows = [candidate("edit", "moon-netpol", "a" * 64),
                candidate("related", "alias-0", "b" * 64),
                candidate("other", "independent-netpol", "c" * 64)]
        rows.extend(candidate(f"copy-{i}", f"alias-{i}", holdout.sha256(data))
                    for i, data in enumerate(netpol_policies()))
        self.metadata.write_text(json.dumps(rows), encoding="utf-8")
        report = holdout.screen(FWCHECK, self.metadata)
        self.assertEqual((report["excluded"], report["pending"]), (8, 1))
        self.assertEqual([(g["ids"], g["reason"]) for g in report["groups"]], [
            (["edit"], "seenFamily"), (["related", "copy-0"], "seenContent"),
            (["other"], "needsReview"),
            *[([f"copy-{i}"], "seenContent") for i in range(1, 6)],
        ])

    def test_nftcheck_families_aliases_and_unrelated_control(self):
        rows = [candidate("bridge-edit", "playgrounds-nftcheck", "a" * 64),
                candidate("upstream-edit", "moon-nftcheck", "b" * 64),
                candidate("related", "alias-0", "c" * 64),
                candidate("other", "independent-nftcheck", "d" * 64)]
        paths = ("nftcheck/fixtures/input.nft", *NFTCHECK_SHARED)
        copies = [holdout.sha256(holdout.normalized(BRIDGES / path)) for path in paths]
        copies.extend([UPSTREAM_INPUT, holdout.sha256(nftcheck_narrowed())])
        rows.extend(candidate(f"copy-{i}", f"alias-{i}", digest)
                    for i, digest in enumerate(copies))
        self.metadata.write_text(json.dumps(rows), encoding="utf-8")
        report = holdout.screen(FWCHECK, self.metadata)
        self.assertEqual((report["excluded"], report["pending"]), (9, 1))
        self.assertEqual([(g["ids"], g["reason"]) for g in report["groups"]], [
            (["bridge-edit"], "seenFamily"), (["upstream-edit"], "seenFamily"),
            (["related", "copy-0"], "seenContent"), (["other"], "needsReview"),
            *[([f"copy-{i}"], "seenContent") for i in range(1, 6)],
        ])

    def test_review_8443_copies_and_related_edits(self):
        policies = review_8443_policies()
        rows = [candidate(name, "alias-" + name, holdout.sha256(data))
                for name, data in policies.items()]
        rows.extend([candidate("variant", "playgrounds-review-8443", "a" * 64),
                     candidate("related", "alias-bad", "b" * 64),
                     candidate("other", "unseen", "c" * 64)])
        self.metadata.write_text(json.dumps(rows), encoding="utf-8")
        report = holdout.screen(FWCHECK, self.metadata)
        self.assertEqual((report["excluded"], report["pending"]), (17, 1))
        self.assertEqual([(g["ids"], g["reason"]) for g in report["groups"]], [
            *[([name, "related"] if name == "bad" else [name], "seenContent") for name in policies],
            (["variant"], "seenFamily"), (["other"], "needsReview"),
        ])

    def test_migration_and_renamed_copies(self):
        rows = [candidate("edit", "playgrounds-migration", "a" * 64),
                candidate("related", "alias-0", "b" * 64),
                candidate("control", "unseen", "c" * 64)]
        rows.extend(candidate(f"copy-{i}", f"alias-{i}", digest)
                    for i, digest in enumerate(sorted(migration_digests())))
        self.metadata.write_text(json.dumps(rows), encoding="utf-8")
        report = holdout.screen(FWCHECK, self.metadata)
        self.assertEqual((report["excluded"], report["pending"]), (37, 1))
        self.assertEqual(report["groups"][1]["ids"], ["related", "copy-0"])
        self.assertEqual([g["reason"] for g in report["groups"]],
                         ["seenFamily", "seenContent", "needsReview"] + ["seenContent"] * 34)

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
