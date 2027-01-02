"""Local, read-only MCP stdio experiment. Launch from a trusted checkout with -I -S -B."""

import hashlib
import ipaddress
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

PROTOCOL = "2025-06-18"
FRAME_LIMIT = 65536
RULE_LIMIT = 8192
CLI_LIMIT = 131072
TIMEOUT = 5
WASM = Path(__file__).resolve().parents[3] / "Moon-Fwcheck/_build/r155-20270102/main.wasm"
WASM_SIZE = 749631
WASM_SHA256 = "2ab842e0712f045805927c9129b8fb9da73081287a8098f71e5373243986f689"
RUNNER = Path.home() / ".moon/bin/moonrun.exe"
RUNNER_SHA256 = "5bac4179d426c9dcd276317d231be818efc635e7198eff7a58dbde7c3bd61971"
RULE = {"type": "string", "maxLength": RULE_LIMIT,
        "description": "iptables-save *filter text, up to 8192 UTF-8 bytes."}
PORT = {"type": "integer", "minimum": 0, "maximum": 65535}
FIELDS = {
    "chain": {"type": "string", "const": "INPUT"},
    "src": {"type": "string", "description": "IPv4 address or aligned /24 to /32 network."},
    "dst": {"type": "string", "description": "One IPv4 address."},
    "proto": {"type": "string", "enum": ["tcp", "udp"]},
    "sport": PORT, "dport": PORT,
    "maxTotalSteps": {"type": "integer", "minimum": 0, "maximum": 256},
}
TOOL = {
    "name": "compare-range",
    "description": "Compare two IPv4 filter/INPUT policies locally. Check unknown even when DIFFERENT.",
    "annotations": {"readOnlyHint": True, "destructiveHint": False,
                    "idempotentHint": True, "openWorldHint": False},
    "inputSchema": {
        "type": "object", "additionalProperties": False, "required": ["before", "after", "query"],
        "properties": {
            "before": RULE, "after": RULE,
            "query": {"type": "object", "additionalProperties": False,
                      "required": list(FIELDS), "properties": FIELDS},
        },
    },
}


def check(condition):
    if not condition:
        raise ValueError("invalid data")


def validate(args):
    check(isinstance(args, dict) and args.keys() == {"before", "after", "query"})
    for text in (args["before"], args["after"]):
        check(isinstance(text, str) and text.startswith(("*filter\n", "*filter\r\n")))
        check("\0" not in text and len(text.encode()) <= RULE_LIMIT)
    q = args["query"]
    check(isinstance(q, dict) and q.keys() == FIELDS.keys())
    check(q["chain"] == "INPUT" and q["proto"] in ("tcp", "udp"))
    for key in ("sport", "dport", "maxTotalSteps"):
        check(type(q[key]) is int and 0 <= q[key] <= FIELDS[key]["maximum"])
    check(isinstance(q["src"], str) and isinstance(q["dst"], str))
    src = ipaddress.IPv4Network(q["src"])
    check(src.prefixlen >= 24 and q["src"] in (str(src), str(src.network_address)))
    check(q["dst"] == str(ipaddress.IPv4Address(q["dst"])))


def run_cli(args):
    # The installed runtime must be trusted. Never use PATH or run a workspace
    # executable. Stage only the Wasm bytes we verified, without reopening it.
    check(RUNNER.is_file() and RUNNER.stat().st_size == 33360384)
    with RUNNER.open("rb") as runtime:
        check(hashlib.file_digest(runtime, "sha256").hexdigest() == RUNNER_SHA256)
    check(WASM.is_file())
    with WASM.open("rb") as source:
        wasm = source.read(WASM_SIZE + 1)
    check(len(wasm) == WASM_SIZE)
    check(hashlib.sha256(wasm).hexdigest() == WASM_SHA256)
    with tempfile.TemporaryDirectory(dir=Path.home() / "AppData/Local/Temp") as folder:
        root = Path(folder)
        (root / "main.wasm").write_bytes(wasm)
        (root / "before.v4").write_bytes(args["before"].encode())
        (root / "after.v4").write_bytes(args["after"].encode())
        query = args["query"] | {"maxSteps": 256, "maxRegions": 16}
        (root / "query.json").write_bytes(json.dumps(query).encode())
        command = [RUNNER, "main.wasm", "--", "compare-range", "before.v4", "after.v4",
                   "query.json", "--family", "ipv4", "--partition", "global"]
        with subprocess.Popen(command, cwd=root, env={"SystemRoot": os.environ["SystemRoot"]},
                              stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL) as child:
            # Bound the pipe before buffering, including when the CLI stalls.
            timer = threading.Timer(TIMEOUT, child.kill)
            timer.start()
            try:
                data = child.stdout.read(CLI_LIMIT + 1)
                if len(data) > CLI_LIMIT:
                    child.kill()
                    raise ValueError("output limit")
                status = child.wait()
            finally:
                timer.cancel()
        check(status in (0, 2, 3, 4))
        return status, json.loads(data.decode())


def result(body, failed=False):
    # Older clients can consume the same payload as a text block.
    return {"isError": failed, "structuredContent": body,
            "content": [{"type": "text", "text": json.dumps(body, separators=(",", ":"))}]}


def project_diagnostics(items):
    # Parse errors and unsupported comparisons can both include rule excerpts
    # and paths. Keep only codes and coordinates, including within the span.
    diagnostics = []
    for item in items[:8]:
        check(item["side"] in ("left", "right", None))
        check(re.fullmatch("[A-Za-z0-9_]+", item["code"]))
        span = item["span"]
        if span is not None:
            span = {key: span[key] for key in ("line", "column", "length")}
            check(all(type(n) is int and n >= 0 for n in span.values()))
        diagnostics.append({"side": item["side"], "code": item["code"], "span": span})
    return {"diagnostics": diagnostics, "diagnosticCount": len(items)}


def summarize(status, report, query):
    if status == 2:
        return result({"cliExitCode": 2, "error": "invalidPolicy",
                       **project_diagnostics(report["diagnostics"])}, True)

    source = ipaddress.IPv4Network(query["src"])
    counts = dict(total=source.num_addresses, removed=0, added=0, changed=0, unknown=0)
    rows = []
    cursor = int(source.network_address)
    for cell in report["cells"]:
        # The only variable dimension in this tool is the source address.
        region = cell["region"]
        for key in ("dst", "sport", "dport"):
            check(region[key] == [query[key], query[key]])
        lo, hi = (int(ipaddress.IPv4Address(value)) for value in region["src"])
        check(lo == cursor and hi >= lo)
        cursor = hi + 1
        size = cursor - lo
        row = {"src": region["src"], "reason": cell["reason"]}
        if cell["reason"] is not None:
            counts["unknown"] += size
        else:
            for side in ("left", "right"):
                trace = cell[side]
                action = trace["outcome"]["verdict"]
                check(action in ("ACCEPT", "DROP", "REJECT"))
                row[side] = {"action": action, "line": trace["stopSpan"]["line"]}
            if row["left"]["action"] != row["right"]["action"]:
                counts["changed"] += size
                if row["left"]["action"] == "ACCEPT":
                    counts["removed"] += size
                if row["right"]["action"] == "ACCEPT":
                    counts["added"] += size
        rows.append(row)
    check(cursor == int(source.broadcast_address) + 1)
    check(report["budget"]["maxTotalSteps"] == query["maxTotalSteps"])
    check(report["budget"]["stepsUsed"] <= query["maxTotalSteps"])
    check(status == (4 if counts["changed"] else 3 if counts["unknown"] else 0))
    check(report["verdict"] == {0: "EQUIVALENT", 3: "UNKNOWN", 4: "DIFFERENT"}[status])
    body = {"cliExitCode": status, "verdict": report["verdict"], "query": query,
            "firstDifference": report["firstDifference"], "budget": report["budget"],
            "counts": counts, "complete": counts["unknown"] == 0, "cells": rows}
    if report["diagnostics"]:
        body.update(project_diagnostics(report["diagnostics"]))
    return result(body)


def unique(pairs):
    obj = dict(pairs)
    check(len(obj) == len(pairs))
    return obj


def invalid_number(_):
    raise ValueError("invalid number")


def error(request_id, code, message):
    return {"jsonrpc": "2.0", "id": request_id, "error": {"code": code, "message": message}}


class Session:
    state = "new"

    def handle(self, line):
        try:
            request = json.loads(line.decode(), object_pairs_hook=unique, parse_constant=invalid_number)
        except (ValueError, RecursionError):
            return error(None, -32700, "Parse error")
        if (not isinstance(request, dict) or request.get("jsonrpc") != "2.0"
                or not isinstance(request.get("method"), str)
                or request.keys() - {"jsonrpc", "method", "params", "id"}):
            return error(None, -32600, "Invalid request")
        method = request["method"]
        params = request.get("params", {})
        valid_params = isinstance(params, dict) and isinstance(params.pop("_meta", {}), dict)
        if "id" not in request:
            if (method == "notifications/initialized" and self.state == "starting"
                    and valid_params and not params):
                self.state = "ready"
            return None
        rid = request["id"]
        if not ((type(rid) is int and abs(rid) < 2**53) or (isinstance(rid, str) and len(rid) <= 128)):
            return error(None, -32600, "Invalid request")
        invalid = error(rid, -32602, "Invalid parameters")
        if not valid_params:
            return invalid
        if method == "initialize" and self.state == "new":
            if (not isinstance(params.get("protocolVersion"), str)
                    or not isinstance(params.get("capabilities"), dict)
                    or not isinstance(params.get("clientInfo"), dict)
                    or not all(isinstance(params["clientInfo"].get(k), str) for k in ("name", "version"))):
                return invalid
            self.state = "starting"
            body = {"protocolVersion": PROTOCOL, "capabilities": {"tools": {"listChanged": False}},
                    "serverInfo": {"name": "moon-fwcheck-local", "version": "0.1.0"}}
        elif method == "ping":
            if params:
                return invalid
            body = {}
        elif self.state != "ready" or method == "initialize":
            return error(rid, -32600, "Invalid session state")
        elif method == "tools/list":
            if params:
                return invalid
            body = {"tools": [TOOL]}
        elif method == "tools/call":
            if params.keys() != {"name", "arguments"} or params["name"] != TOOL["name"]:
                return invalid
            args = params["arguments"]
            try:
                validate(args)
            except ValueError:
                return invalid
            try:
                status, report = run_cli(args)
                body = summarize(status, report, args["query"])
            except (ValueError, TypeError, OSError, KeyError, RecursionError, subprocess.SubprocessError):
                body = result({"error": "comparisonFailed"}, True)
        else:
            return error(rid, -32601, "Method not found")
        return {"jsonrpc": "2.0", "id": rid, "result": body}


def main():
    if len(sys.argv) != 1:
        return 2
    session = Session()
    while line := sys.stdin.buffer.readline(FRAME_LIMIT + 1):
        oversized = len(line) > FRAME_LIMIT or not line.endswith(b"\n")
        response = error(None, -32700, "Invalid frame") if oversized else session.handle(line)
        if response is not None:
            data = json.dumps(response, separators=(",", ":")).encode() + b"\n"
            if len(data) > FRAME_LIMIT:
                data = json.dumps(error(response["id"], -32603, "Output limit")).encode() + b"\n"
            sys.stdout.buffer.write(data)
            sys.stdout.buffer.flush()
        if oversized:
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
