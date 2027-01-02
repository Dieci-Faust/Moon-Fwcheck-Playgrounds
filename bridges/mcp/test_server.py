"""A stdio client for the local MCP experiment. No client installation or network."""

import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

SERVER = Path(__file__).with_name("server.py").resolve()
BEFORE = "*filter\n:INPUT DROP [0:0]\n-A INPUT -s 198.51.100.40/29 -p tcp --dport 8443 -j ACCEPT\nCOMMIT\n"
AFTER = BEFORE.replace("40/29", "44/30")
BAD = AFTER.replace("8443", "BAD")
LIMIT_BEFORE = "*filter\n:INPUT DROP [0:0]\n" + "".join(
    f"-A INPUT -s 198.51.100.{i}/32 -p tcp --dport 8443 -j ACCEPT\n" for i in range(17)
) + "COMMIT\n"
LIMIT_AFTER = "*filter\n:INPUT DROP [0:0]\nCOMMIT\n"
QUERY = dict(chain="INPUT", src="198.51.100.40/29", dst="192.0.2.8",
             proto="tcp", sport=42000, dport=8443, maxTotalSteps=5)
ARGS = dict(before=BEFORE, after=AFTER, query=QUERY)
INITIALIZE = dict(jsonrpc="2.0", id=0, method="initialize", params=dict(
    protocolVersion="2025-06-18", capabilities={}, clientInfo=dict(name="local-test", version="1")))
READY = dict(jsonrpc="2.0", method="notifications/initialized")
LIST = dict(jsonrpc="2.0", method="tools/list", id="list")


def call(rid, **changes):
    return dict(jsonrpc="2.0", method="tools/call", id=rid,
                params=dict(name="compare-range", arguments=ARGS | changes))


def wire(frame):
    return json.dumps(frame, separators=(",", ":")).encode() + b"\n"


class Client(unittest.TestCase):
    def exchange(self, *frames, server=SERVER, exit_code=0):
        with tempfile.TemporaryDirectory() as folder:
            proc = subprocess.run([sys.executable, "-I", "-S", "-B", server], cwd=folder,
                                  input=b"".join(x if isinstance(x, bytes) else wire(x) for x in frames),
                                  capture_output=True, timeout=15)
        self.assertEqual(proc.stderr, b"")
        self.assertEqual(proc.returncode, exit_code)
        return [json.loads(line) for line in proc.stdout.splitlines()]

    def unpack(self, response, rid, failed=False):
        self.assertEqual(response["jsonrpc"], "2.0")
        self.assertEqual(response["id"], rid)
        tool = response["result"]
        self.assertIs(tool["isError"], failed)
        self.assertEqual(json.loads(tool["content"][0]["text"]), tool["structuredContent"])
        return tool["structuredContent"]

    def test_live_handshake_then_compare(self):
        # Read each answer before sending the next request, without EOF.
        with tempfile.TemporaryDirectory() as folder:
            with subprocess.Popen([sys.executable, "-I", "-S", "-B", SERVER], cwd=folder,
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE) as proc:
                deadline = threading.Timer(15, proc.kill)
                deadline.start()

                def send(frame, notification=False):
                    proc.stdin.write(wire(frame))
                    proc.stdin.flush()
                    if not notification:
                        return json.loads(proc.stdout.readline(65537))

                try:
                    hello = send(INITIALIZE)
                    self.assertEqual(hello["id"], 0)
                    self.assertEqual(hello["result"]["protocolVersion"], "2025-06-18")
                    self.assertEqual(list(hello["result"]["capabilities"]), ["tools"])
                    send(READY, notification=True)
                    listed = send(LIST)
                    self.assertEqual(listed["id"], "list")
                    tool, = listed["result"]["tools"]
                    self.assertEqual(tool["name"], "compare-range")
                    self.assertEqual(tool["annotations"], dict(readOnlyHint=True, destructiveHint=False,
                                                               idempotentHint=True, openWorldHint=False))
                    self.assertFalse(tool["inputSchema"]["additionalProperties"])
                    partial = self.unpack(send(call(1, query=QUERY | {"maxTotalSteps": 1})), 1)
                    self.assertEqual((partial["cliExitCode"], partial["verdict"]), (3, "UNKNOWN"))
                    self.assertEqual(partial["budget"]["stepsUsed"], 1)
                    self.assertEqual(partial["counts"], dict(total=8, added=0, removed=0,
                                                              changed=0, unknown=8))
                    self.assertIsNone(partial["firstDifference"])
                    self.assertFalse(partial["complete"])
                    self.assertEqual(partial["cells"], [
                        dict(src=["198.51.100.40", "198.51.100.43"],
                             reason=dict(kind="stepBudget", side="right", span=None)),
                        dict(src=["198.51.100.44", "198.51.100.47"],
                             reason=dict(kind="stepBudget", side="left", span=None)),
                    ])
                    for budget, unknown in ((3, 4), (5, 0)):
                        data = self.unpack(send(call(budget, query=QUERY | {"maxTotalSteps": budget})), budget)
                        self.assertEqual((data["cliExitCode"], data["verdict"]), (4, "DIFFERENT"))
                        self.assertEqual(data["firstDifference"], 0)
                        self.assertEqual(data["budget"]["stepsUsed"], budget)
                        self.assertEqual(data["counts"], dict(total=8, added=0, removed=4,
                                                              changed=4, unknown=unknown))
                        self.assertEqual(data["complete"], unknown == 0)
                        lower, upper = data["cells"]
                        self.assertEqual(lower["src"], ["198.51.100.40", "198.51.100.43"])
                        self.assertEqual(lower["left"], dict(action="ACCEPT", line=3))
                        self.assertEqual(lower["right"], dict(action="DROP", line=2))
                        self.assertEqual(upper["src"], ["198.51.100.44", "198.51.100.47"])
                        if unknown:
                            self.assertEqual(upper["reason"], dict(kind="stepBudget", side="left", span=None))
                            self.assertNotIn("left", upper)
                            self.assertNotIn("right", upper)
                        else:
                            self.assertEqual(upper["left"], upper["right"])
                            self.assertEqual(upper["right"], dict(action="ACCEPT", line=3))
                finally:
                    proc.stdin.close()
                    proc.wait()
                    deadline.cancel()
                self.assertEqual(proc.returncode, 0)
                self.assertEqual(proc.stdout.read(), b"")
                self.assertEqual(proc.stderr.read(), b"")

    def test_region_limit_preserves_unevaluated_cells(self):
        query = QUERY | dict(src="198.51.100.0/24", maxTotalSteps=256)
        _, reply = self.exchange(INITIALIZE, READY, call(16, before=LIMIT_BEFORE,
                                                         after=LIMIT_AFTER, query=query))
        data = self.unpack(reply, 16)
        self.assertEqual((data["cliExitCode"], data["verdict"]), (4, "DIFFERENT"))
        self.assertFalse(data["complete"])
        self.assertEqual(data["counts"], dict(total=256, removed=16, added=0, changed=16, unknown=240))
        self.assertEqual(data["budget"]["regionsUsed"], 16)
        self.assertEqual(data["budget"]["maxRegions"], 16)
        # 1 + ... + 16 matches on the left and 16 default decisions on the right.
        self.assertEqual(data["budget"]["stepsUsed"], 152)
        self.assertEqual(len(data["cells"]), 18)
        for i, row in enumerate(data["cells"][:16]):
            self.assertEqual(row["src"], [f"198.51.100.{i}"] * 2)
            self.assertIsNone(row["reason"])
            self.assertEqual(row["left"], dict(action="ACCEPT", line=i + 3))
            self.assertEqual(row["right"], dict(action="DROP", line=2))
        reason = dict(kind="regionLimit", side=None, span=None)
        self.assertEqual(data["cells"][16:], [
            dict(src=["198.51.100.16", "198.51.100.16"], reason=reason),
            dict(src=["198.51.100.17", "198.51.100.255"], reason=reason),
        ])

    def test_unsupported_preserves_codes_without_cli_messages(self):
        root = SERVER.parents[2]
        fixtures = root / "vscode-extension/test/fixtures"
        cases = [
            ("state", fixtures / "m19/examples/compare", "ufw-", "192.0.2.10", 80, 1, 5, ["left", "right"]),
            ("interface", fixtures / "m18/07-ports-12", "", "192.0.2.0/29", 22, 8, 3, ["left", "right"]),
            ("action", root / "bridges/policy/fixtures/access", "", "192.0.2.0/31", 22, 2, 3, ["right"]),
        ]
        for code, folder, prefix, src, port, count, line, sides in cases:
            with self.subTest(code=code):
                rules = {k: (folder / (prefix + k + ".v4")).read_bytes().decode()
                         for k in ("before", "after")}
                query = QUERY | dict(src=src, dst="198.51.100.20", dport=port, maxTotalSteps=256)
                _, reply = self.exchange(INITIALIZE, READY, call(code, query=query, **rules))
                data = self.unpack(reply, code)
                self.assertEqual((data["cliExitCode"], data["verdict"]), (3, "UNKNOWN"))
                self.assertFalse(data["complete"])
                self.assertEqual(data["counts"]["unknown"], count)
                self.assertEqual(data["cells"][0]["reason"]["kind"], "unsupported")
                self.assertEqual(data["diagnosticCount"], len(sides))
                self.assertEqual(data["diagnostics"], [
                    dict(side=side, code=code, span=dict(line=line, column=1, length=2))
                    for side in sides
                ])
                for field in ("sourceUri", "message", "tableIndex", "before.v4", "after.v4", "*filter"):
                    self.assertNotIn(field, json.dumps(reply))

    def test_error_reverse_and_equivalent(self):
        _, bad, reverse, same = self.exchange(
            INITIALIZE, READY, call(2, after=BAD),
            call(3, before=AFTER, after=BEFORE), call(4, after=BEFORE))
        error = self.unpack(bad, 2, True)
        self.assertEqual((error["cliExitCode"], error["error"]), (2, "invalidPolicy"))
        self.assertNotIn("BAD", json.dumps(error))
        self.assertEqual(error["diagnostics"], [dict(side="right", code="PARSE006",
                                                     span=dict(line=3, column=45, length=3))])
        self.assertEqual(self.unpack(reverse, 3)["counts"]["added"], 4)
        equal = self.unpack(same, 4)
        self.assertEqual((equal["cliExitCode"], equal["verdict"]), (0, "EQUIVALENT"))
        self.assertTrue(equal["complete"])

    def test_no_paths_commands_or_extra_parameters(self):
        cases = [call(1, path="before.v4"), call(2, before="../rules"),
                 call(3, after="https://invalid.example"), call(4, command="moonrun"),
                 call(5, before="*filter\n" + "x" * 8192),
                 call(6, before="*filter\n" + "界" * 3000),
                 call(7, after="*filter\n\x00"), call(8, runner="override.exe"),
                 call(9, query={}), call(10, query=None), call(11, rulesFile="x"),
                 call(12) | {"params": {"name": "exec", "arguments": {}}},
                 call(13, wasm="main.wasm"), call(14, sha256="0" * 64), call(15, config={})]
        for i, change in enumerate([
            dict(src="0.0.0.0/0"), dict(src="198.51.100.41/29"), dict(dst="192.0.2.0/24"),
            dict(dst="::1"), dict(proto="tcp; echo"), dict(chain="OUTPUT"), dict(maxRegions=8),
            dict(dport=[22, 8443]), dict(sport=False), dict(dport=65536), dict(dport=-1),
            dict(maxTotalSteps=257), dict(maxTotalSteps=True), dict(maxTotalSteps=-1),
            dict(maxTotalSteps=3.5), dict(dport=8443.0),
        ], start=len(cases) + 1):
            cases.append(call(i, query=QUERY | change))
        _, *replies = self.exchange(INITIALIZE, READY, *cases)
        self.assertEqual(len(replies), len(cases))
        for i, reply in enumerate(replies, 1):
            self.assertEqual((reply["id"], reply["error"]["code"]), (i, -32602))

    def test_protocol_errors_and_recovery(self):
        replies = self.exchange(call(1), INITIALIZE, LIST, READY, b'{"id":0,"id":2}\n',
                                b'\xff\n', b'{\n', b'[]\n', INITIALIZE,
                                LIST | {"method": "resources/read"}, LIST)
        self.assertEqual([r.get("error", {}).get("code") for r in replies],
                         [-32600, None, -32600, -32700, -32700, -32700, -32600, -32600, -32601, None])

    def test_frame_limit_stops_before_next_line(self):
        for bad in (b"x" * 65536 + b"\n" + wire(INITIALIZE), wire(INITIALIZE).rstrip()):
            reply, = self.exchange(bad, exit_code=2)
            self.assertEqual(reply["error"]["code"], -32700)

    def test_no_fallback_for_missing_or_modified_wasm(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            other = root / "playgrounds/bridges/mcp/server.py"
            other.parent.mkdir(parents=True)
            shutil.copyfile(SERVER, other)
            relative = "Moon-Fwcheck/_build/r155-20270102/main.wasm"
            candidate = (SERVER.parents[3] / relative).read_bytes()
            self.assertEqual(len(candidate), 749631)
            wasm = root / relative
            wasm.parent.mkdir(parents=True)
            for case, payload in (("missing", None), ("changed", bytes(len(candidate))),
                                  ("truncated", candidate[:-1]), ("appended", candidate + b"\0")):
                with self.subTest(case=case):
                    if payload is not None:
                        wasm.write_bytes(payload)
                    _, reply = self.exchange(INITIALIZE, READY, call(1), server=other)
                    self.assertEqual(self.unpack(reply, 1, True), {"error": "comparisonFailed"})
            # Prove the temporary layout really exercises the pinned path.
            wasm.write_bytes(candidate)
            _, reply = self.exchange(INITIALIZE, READY, call(1), server=other)
            self.assertEqual(self.unpack(reply, 1)["counts"]["removed"], 4)
            # Even a functioning CLI must fail if its digest does not match.
            digest = hashlib.sha256(candidate).hexdigest().encode()
            source = other.read_bytes()
            self.assertEqual(source.count(digest), 1)
            other.write_bytes(source.replace(digest, b"0" * 64))
            _, reply = self.exchange(INITIALIZE, READY, call(1), server=other)
            self.assertEqual(self.unpack(reply, 1, True), {"error": "comparisonFailed"})


if __name__ == "__main__":
    unittest.main(verbosity=2)
