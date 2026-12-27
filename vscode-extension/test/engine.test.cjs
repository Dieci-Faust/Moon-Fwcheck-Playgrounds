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

async function send(t, text, request) {
  const worker = new Worker(path.join(__dirname, "../dist/worker.mjs"), {
    workerData: { text, family: "ipv4", ...request },
  });
  t.after(() => worker.terminate());
  const [result] = await once(worker, "message");
  return result;
}

test("search and batch decisions agree on the distant-rule example", { timeout: 20000 }, async t => {
  const lines = ["# Offline synthetic example", "*filter", ":INPUT DROP [0:0]",
    ":FORWARD DROP [0:0]", ":OUTPUT ACCEPT [0:0]"];
  for (let n = 6; n < 1800; n++) {
    const ip = ["198.51.100", "203.0.113", "192.0.2"][n % 3] + "." + (1 + n * 41 % 253);
    lines.push(n === 137 ? "-A INPUT -s 192.0.2.0/24 -p tcp --dport 443 -j ACCEPT" :
      n === 1671 ? "-A INPUT -s 192.0.2.10/32 -p tcp --dport 443 -j DROP" :
      `-A INPUT -s ${ip}/32 -p ${n % 5 ? "tcp" : "udp"} --dport ${10000 + n} -j ${n % 4 ? "ACCEPT" : "DROP"}`);
  }
  lines.push("COMMIT");
  const text = lines.join("\r\n");
  const p = JSON.parse(packet);
  const queries = [p, { ...p, dport: 80 }, { ...p, proto: "udp", dport: 53 }];
  const [review, search, batch] = await Promise.all([
    send(t, text, { packet: "" }), send(t, text, { query: "192.0.2.10 443" }),
    send(t, text, { packets: JSON.stringify(queries) }),
  ]);
  const [issue] = review.diagnostics;
  assert.equal(issue.code, "FW001");
  assert.equal(issue.severity, "error"); // The UI alone labels this as a rule-order warning.
  checkRange(lines, issue.range, 1670, "-A");
  checkRange(lines, issue.relatedRange, 136, "-A");
  assert.deepEqual(search.hits.map(h => h.range), [issue.relatedRange, issue.range]);
  assert.deepEqual(batch.traces.map(t => [t.outcome.kind, t.outcome.verdict, t.stopRange.line + 1]), [
    ["ruleVerdict", "ACCEPT", 137], ["defaultPolicy", "DROP", 3], ["defaultPolicy", "DROP", 3],
  ]);
  assert.equal(batch.traces[0].steps.length, 132);
});

test("worker keeps malformed queries atomic and classifies uncertain matches separately", async t => {
  const text = "*filter\n:INPUT DROP [0:0]\n-A INPUT -i lan0 -j ACCEPT\nCOMMIT";
  const invalid = await send(t, text, { packets: "[" + packet + ',{"src":"foo","src":"bar"}]' });
  assert.match(invalid.error, /第 2 项/);
  assert.equal(invalid.traces, undefined);
  const { traces } = await send(t, text, { packets: packet });
  const single = await send(t, text, { packet });
  assert.deepEqual(traces, single.traces);
  assert.equal(traces[0].outcome.kind, "uncertainMatch");
  assert.equal(traces[0].outcome.verdict, undefined);
});

test("preview worker accepts a single query or 64 ordered queries, never a truncated 65", async t => {
  const before = "-A INPUT -j REJECT", after = "-A INPUT -j ACCEPT";
  const compare = packets => send(t, undefined, { preview: true, before, after, packets });
  const single = await compare(packet);
  assert.equal(single.error, undefined);
  assert.equal(single.packets[0].access, "gained");
  const batch = Array(64).fill(JSON.parse(packet));
  const full = await compare(JSON.stringify(batch));
  assert.equal(full.summary.verdictChanged, 64);
  assert.deepEqual(full.packets, batch.map((_, index) => ({ ...single.packets[0], index })));
  const overflow = await compare(JSON.stringify([...batch, batch[0]]));
  assert.match(overflow.error, /64/);
  assert.equal(overflow.packets, undefined);
  assert.equal(overflow.summary, undefined);
});

test("preview never drops single-file conditions or accepts a partial invalid batch", async t => {
  const before = "-A INPUT -i lan0 -j ACCEPT", after = "-A INPUT -j DROP";
  const probe = JSON.parse(packet);
  const extended = JSON.stringify({ ...probe, inIface: "lan0", chain: "INPUT" });
  const tracked = await send(t, before, { packets: extended });
  assert.equal(tracked.traces[0].outcome.verdict, "ACCEPT");
  for (const invalid of [extended, JSON.stringify({ ...probe, src: "2001:db8::1" }),
    packet.replace('"sport":42000', '"sport":42000,"sport":80')]) {
    const result = await send(t, undefined, { preview: true, before, after, packets: `[${packet},${invalid}]` });
    assert.match(result.error, /第 2 项/);
    assert.equal(result.packets, undefined);
    assert.equal(result.summary, undefined);
  }
});
