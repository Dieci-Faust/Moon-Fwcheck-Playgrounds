"""Test the offline M19 verifier without installing an unreleased CLI."""

import contextlib
import hashlib
import io
import json
import runpy
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


SOURCE = Path(__file__).resolve().parents[1] / "vscode-extension/test/fixtures/m19"
verify = runpy.run_path(str(SOURCE / "verify.py"))["verify"]
BEFORE, AFTER, QUERY = ("examples/compare/ufw-" + name for name in ("before.v4", "after.v4", "related.json"))
WASM = b"mock CLI, never executed"
SHA = hashlib.sha256(WASM).hexdigest()


class VerifyTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name).resolve()
        self.samples = shutil.copytree(SOURCE, root / "m19")
        self.cli = root / "trusted tool.wasm"
        self.cli.write_bytes(WASM)

    def test_explicit_cli_and_digest_required(self):
        for args in ([], ["--cli", str(self.cli)], ["--sha256", SHA]):
            result = subprocess.run([sys.executable, "-I", SOURCE / "verify.py", *args], capture_output=True)
            self.assertEqual(result.returncode, 2)
            self.assertIn(b"required", result.stderr)

    def test_missing_runner(self):
        with patch("subprocess.run", side_effect=FileNotFoundError), contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaisesRegex(ValueError, "moonrun.*PATH"):
                verify(self.samples, self.cli, SHA)

    @patch("subprocess.run")
    def test_integrity_before_execution(self, run):
        for digest in ("", SHA[:-1], "g" * 64, "0" * 64):
            with self.subTest(digest=digest), self.assertRaisesRegex(ValueError, "(?i)sha-?256"):
                verify(self.samples, self.cli, digest)
        for name in (BEFORE, AFTER, QUERY, "related.json", "related-compact.json", "missing.json", "budget.json"):
            path = self.samples / name
            original = path.read_bytes()
            path.write_bytes(original + b"\n")
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, path.name):
                verify(self.samples, self.cli, SHA)
            path.write_bytes(original)
        run.assert_not_called()

    def commands(self):
        query = json.loads((SOURCE / QUERY).read_bytes())
        missing = dict(query)
        del missing["ctstate"]
        for name, args, code, stdin in (
            ("related", [QUERY], 4, None), ("related-compact", [QUERY, "--format", "compact-json"], 4, None),
            ("missing", ["-"], 3, missing), ("budget", ["-"], 3, dict(query, maxTotalSteps=5)),
        ):
            yield ["compare-range", BEFORE, AFTER, *args], stdin, code, (SOURCE / (name + ".json")).read_bytes()
        cell = json.loads((SOURCE / "related.json").read_bytes())["cells"][0]
        options = ("--format json --family ipv4 --table filter --chain INPUT --proto tcp --ctstate RELATED "
                   "--max-steps 10000 --src 192.0.2.10 --dst 198.51.100.20 --sport 42000 --dport 80").split()
        for side, rule in (("left", BEFORE), ("right", AFTER)):
            trace = dict(sourceUri=rule, parseDiagnostics=[], diagnostics=[], traces=[cell[side]])
            yield ["trace", rule, *options], None, 0, json.dumps(trace, separators=(",", ":")).encode() + b"\n"

    def test_snapshot_paths_stdin_and_full_traces(self):
        calls = iter(self.commands())
        workdirs = set()

        def run(args, *, cwd, input, capture_output, timeout):
            command, stdin, code, output = next(calls)
            workdirs.add(cwd)
            self.assertNotEqual(cwd, self.samples)
            self.assertEqual(args, ["moonrun", "main.wasm", "--", *command])
            self.assertEqual((cwd / "main.wasm").read_bytes(), WASM)
            for name in (BEFORE, AFTER, QUERY):
                self.assertEqual((cwd / name).read_bytes(), (SOURCE / name).read_bytes())
            self.assertEqual(json.loads(input) if input else None, stdin)
            return subprocess.CompletedProcess(args, code, output, b"")

        with patch("subprocess.run", run), contextlib.redirect_stdout(io.StringIO()):
            verify(self.samples, self.cli, SHA.upper())
        self.assertIsNone(next(calls, None))
        self.assertEqual(len(workdirs), 1)
        self.assertFalse(workdirs.pop().exists())

    def test_incompatible_cli_or_wrong_output(self):
        for index, message, code, stderr, change in (
            (0, "ctstate", 2, b"unexpected range field", None),
            (1, "related-compact", 0, b"", None),
            (2, "missing", 3, b"unexpected diagnostics", None),
            (3, "budget", 3, b"", (b"\n", b"\r\n")),
            (4, "left trace", 0, b"", (b'"entryChain":"INPUT"', b'"entryChain":"ufw-before-input"')),
            (5, "right trace", 0, b"", (b'"skipped"', b'"matched"')),
        ):
            results = [subprocess.CompletedProcess(args, rc, data, b"") for args, _, rc, data in self.commands()]
            wrong = results[index]
            wrong.returncode, wrong.stderr = code, stderr
            if change:
                self.assertIn(change[0], wrong.stdout)
                wrong.stdout = wrong.stdout.replace(*change)
            with (self.subTest(message=message), patch("subprocess.run", side_effect=results) as run,
                  contextlib.redirect_stdout(io.StringIO())):
                with self.assertRaisesRegex(ValueError, message):
                    verify(self.samples, self.cli, SHA)
                self.assertEqual(run.call_count, index + 1)


if __name__ == "__main__":
    unittest.main()
