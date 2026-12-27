// Exercise the same MoonBit batch entry point shipped in the VSIX.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { SocketAddress } from "node:net";
import { review, traceBatch } from "../vscode-extension/dist/engine.mjs";

const root = new URL("../bridges/minimal-consumer/cases/", import.meta.url);
const catalog = JSON.parse(readFileSync(new URL("catalog.json", root), "utf8"));
const reasons = {
  inIface: [{ kind: "missingInputInterface" }],
  conntrack: [{ kind: "unmodeledMatch", conditions: ["conntrack", "--ctstate"] }],
};

function fixture(path, digest) {
  const text = readFileSync(new URL("fixtures/" + path, root), "utf8");
  assert.equal(createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex"), digest, path);
  return text;
}

function checkTrace(trace, query, expected, lines, family, label) {
  // MoonBit expands IPv6 addresses. Compare values, preserving packet order,
  // entry chains and both interfaces even for otherwise identical queries.
  const ip = address => {
    assert.equal(typeof address, "string", label);
    return new SocketAddress({ address, family }).address;
  };
  const { sourceIp, destinationIp, ...packet } = trace.packet;
  assert.deepEqual({ ...packet, sourceIp: ip(sourceIp), destinationIp: ip(destinationIp) }, {
    sourceIp: ip(query.src), destinationIp: ip(query.dst), protocol: query.proto,
    sourcePort: query.sport, destinationPort: query.dport,
    inIface: query.inIface ?? null, outIface: query.outIface ?? null,
  }, label);
  assert.equal(trace.table, "filter", label);
  assert.equal(trace.entryChain, query.chain, label);
  assert.equal(trace.implicitDefaultAccept, undefined, label);

  const match = /^(?:(default:)?(ACCEPT|DROP|REJECT)|unknown:(inIface|conntrack))@([1-9]\d*)$/.exec(expected);
  assert.ok(match, label);
  const [, policy, verdict, unknown, number] = match;
  const last = trace.steps.at(-1);
  assert.equal(trace.outcome.kind, unknown ? "uncertainMatch" : policy ? "defaultPolicy" : "ruleVerdict", label);
  assert.equal(trace.outcome.verdict, verdict, label);
  assert.equal(last.event.kind, unknown ? "uncertain" : policy ? "endOfChain" : "matched", label);
  assert.deepEqual(last.event.reasons, unknown ? reasons[unknown] : undefined, label);
  if (verdict && !policy) assert.equal(last.event.action.kind, verdict.toLowerCase(), label);

  // Derive both coordinates from the original text, including optional counters.
  const line = Number(number), text = lines[line - 1];
  assert.ok(text, label);
  const token = policy ? ":" + query.chain : "-A";
  const start = text.indexOf(token);
  assert.ok(start >= 0, label);
  const chain = policy ? query.chain : text.slice(start + token.length).trimStart().split(/\s+/)[0];
  const span = { line, column: Array.from(text.slice(0, start)).length + 1, length: Array.from(token).length };
  const range = { line: line - 1, start, end: start + token.length };
  assert.deepEqual([trace.stopChain, trace.stopSpan, trace.stopRange], [chain, span, range], label);
  assert.deepEqual([last.chain, last.span, last.range], [chain, span, range], label);
}

let cases = 0, queries = 0, unknowns = 0;
for (const [project, group] of Object.entries(catalog)) {
  for (const [name, item] of Object.entries(group.cases)) {
    const path = project + "/" + name;
    const family = name.endsWith(".v6") ? "ipv6" : "ipv4";
    const rules = fixture(path, item.rulesSha256LF);
    const raw = fixture(path.replace(/\.v[46]$/, ".json"), item.queriesSha256LF);
    const packets = JSON.parse(raw), lines = rules.split(/\r?\n/);
    const result = JSON.parse(traceBatch(rules, family, raw));
    assert.equal(result.error, undefined, path);
    assert.equal(packets.length, item.expect.length, path);
    assert.equal(result.traces.length, packets.length, path);
    for (const [i, trace] of result.traces.entries()) {
      const label = path + " #" + (i + 1);
      checkTrace(trace, packets[i], item.expect[i], lines, family, label);
      const single = JSON.parse(review(rules, family, JSON.stringify(packets[i])));
      assert.deepEqual(single.traces, [trace], label);
      if (!trace.outcome.verdict) unknowns++;
      queries++;
    }
    if (path === "moby/internal.v4") {
      // Supplementary controls for the missing interface, outside the 36 queries.
      assert.deepEqual({ ...packets[4], inIface: "br-on" }, packets[0]);
      const off = { ...packets[4], inIface: "br-off" };
      const control = JSON.parse(traceBatch(rules, family, JSON.stringify(off)));
      checkTrace(control.traces[0], off, "DROP@10", lines, family, path + " #5 br-off");
    }
    cases++;
  }
}
assert.deepEqual([Object.keys(catalog).length, cases, queries, unknowns], [5, 10, 36, 4]);
console.log(`PASS editor traceBatch: ${cases} cases, ${queries} ordered queries, ${unknowns} undecided, all stop ranges`);
