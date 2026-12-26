"use strict";

const assert = require("node:assert/strict");
const { once } = require("node:events");
const path = require("node:path");
const { test } = require("node:test");
const { Worker } = require("node:worker_threads");

async function analyze(lines, family = "ipv4", packet = "") {
  const { review } = await import("../dist/engine.mjs");
  const report = JSON.parse(review(lines.join("\r\n"), family, packet));
  assert.equal(report.error, undefined);
  return report;
}

// JavaScript string offsets use the same UTF-16 units as VS Code.
function checkRange(lines, range, line, token) {
  const start = lines[line].indexOf(token);
  assert.ok(start >= 0);
  assert.deepEqual(range, { line, start, end: start + token.length });
  assert.equal(lines[range.line].slice(range.start, range.end), token);
}

test("CRLF diagnostics select the exact invalid port after Unicode comments", async () => {
  const cases = [["规则", "错"], ["e\u0301🌙", "BAD🎈"], ["👩\u200d💻👋🏽", "端口😀"]];
  const lines = ["\uFEFF*filter", ":INPUT DROP [0:0]", "",
    ...cases.map(([prefix, bad]) =>
      '\t-A INPUT -m comment --comment "' + prefix + '" -p tcp --dport ' + bad + ' -j DROP'),
    "COMMIT", ""];
  const { parseDiagnostics, diagnostics } = await analyze(lines);
  assert.equal(parseDiagnostics.length, cases.length);
  for (const [i, issue] of parseDiagnostics.entries()) {
    const token = cases[i][1];
    assert.equal(issue.code, "PARSE006");
    checkRange(lines, issue.range, i + 3, token);
    const prefix = lines[i + 3].slice(0, lines[i + 3].indexOf(token));
    assert.equal(issue.span.column, Array.from(prefix).length + 1);
    assert.equal(issue.span.length, Array.from(token).length);
  }
  checkRange(lines, diagnostics.find(d => d.code === "FW008").range, 0, "*filter");
});

test("both address families link a shadowed rule to the earlier rule", async () => {
  for (const [family, network, host] of [
    ["ipv4", "192.0.2.0/24", "192.0.2.10/32"],
    ["ipv6", "2001:db8::/32", "2001:db8::10/128"],
  ]) {
    const lines = ["*filter", ":INPUT DROP [0:0]",
      "  -A INPUT -s " + network + " -p tcp --dport 443 -j ACCEPT",
      "# 独立注释 🌙", "\t-A INPUT -s " + host + " -p tcp --dport 443 -j DROP", "COMMIT"];
    const report = await analyze(lines, family);
    assert.deepEqual(report.parseDiagnostics, []);
    assert.deepEqual(report.traces, []);
    const issue = report.diagnostics.find(d => d.code === "FW001");
    checkRange(lines, issue.range, 4, "-A");
    checkRange(lines, issue.relatedRange, 2, "-A");
  }
});

const packet = JSON.stringify({
  src: "192.0.2.10", dst: "198.51.100.20", proto: "tcp", sport: 42000, dport: 443,
});

test("a trace follows the jump and return instead of sorting by line", async () => {
  const lines = ["*filter", ":INPUT DROP [0:0]", ":CHECK - [0:0]",
    "-A INPUT -j CHECK", "  -A INPUT -j ACCEPT",
    "\t-A CHECK -p tcp --dport 80 -j DROP", "-A CHECK -j RETURN", "COMMIT"];
  const { traces: [trace] } = await analyze(lines, "ipv4", packet);
  assert.equal(trace.outcome.verdict, "ACCEPT");
  assert.deepEqual(trace.steps.map(s => s.event.kind), ["matched", "skipped", "matched", "matched"]);
  for (const [i, line] of [3, 5, 6, 4].entries()) {
    checkRange(lines, trace.steps[i].range, line, "-A");
  }
  checkRange(lines, trace.stopRange, 4, "-A");
});

test("the staged worker returns an unresolved trace with its source range", { timeout: 10000 }, async t => {
  const lines = ["*filter", ":INPUT DROP [0:0]", "\t-A INPUT -i lan0 -j ACCEPT", "COMMIT"];
  const worker = new Worker(path.join(__dirname, "../dist/worker.mjs"), {
    workerData: { text: lines.join("\r\n"), family: "ipv4", packet },
  });
  t.after(() => worker.terminate());
  const [report] = await once(worker, "message");
  assert.equal(report.error, undefined);
  const [trace] = report.traces;
  assert.equal(trace.outcome.kind, "uncertainMatch");
  assert.equal(trace.outcome.verdict, undefined);
  assert.equal(trace.steps[0].event.reasons[0].kind, "missingInputInterface");
  checkRange(lines, trace.stopRange, 2, "-A");
});
