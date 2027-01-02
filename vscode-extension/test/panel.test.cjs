"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const { panelHtml } = require("../dist/panel.js");

// Exercise the actual script and command arguments without an editor shell.
class Element {
  constructor(tag, attrs = {}) {
    Object.assign(this, { tag, attrs, children: [], events: {}, value: "", classList: { toggle() {} } }, attrs);
  }
  get childElementCount() { return this.children.length; }
  get valueAsNumber() { return Number(this.value); }
  getAttribute(key) { return this.attrs[key]; }
  setAttribute(key, value) { this.attrs[key] = value; }
  addEventListener(name, fn) { this.events[name] = fn; }
  fire(name, data = {}) { this.events[name]({ preventDefault() {}, ...data }); }
  click() { this.fire("click"); }
  focus() {}
  append(...nodes) { this.children.push(...nodes.flatMap(n => n.tag === "fragment" ? n.children : n)); }
  replaceChildren() { this.children = []; }
  all() { return [this, ...this.children.flatMap(c => c.all())]; }
}

function panel() {
  const html = panelHtml("testNonce");
  assert.match(html, /default-src 'none'; style-src 'nonce-testNonce'; script-src 'nonce-testNonce'/);
  assert.doesNotMatch(html, /innerHTML|localStorage|setState/);
  const fields = {}, sent = [], window = new Element("window");
  for (const [, tag, raw] of html.matchAll(/<(\w+)\b([^>]*\bid="[^"]+"[^>]*)>/g)) {
    const attrs = Object.fromEntries([...raw.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => m.slice(1)));
    fields[attrs.id] = new Element(tag, attrs);
  }
  runInNewContext(html.match(/<script nonce="testNonce">([\s\S]+?)<\/script>/)[1], {
    window, URL, setTimeout: fn => fn(), clearTimeout() {},
    acquireVsCodeApi: () => ({ postMessage: message => sent.push(structuredClone(message)) }),
    document: {
      getElementById: id => fields[id], createElement: tag => new Element(tag),
      createDocumentFragment: () => new Element("fragment"),
      querySelectorAll: () => Object.values(fields).filter(el => el.role === "tab"),
    },
  });
  assert.deepEqual(sent.pop(), { type: "ready" });
  const post = (type, data) => window.fire("message", { data: { type, revision: 1, ...data } });
  const state = { file: "rules.v4", family: "ipv4", issues: [] };
  post("state", state);
  return { fields, sent, post, state };
}

test("empty window offers comparison and verified replay as separate actions", () => {
  const { fields, sent, post } = panel();
  post("state", { revision: 2, issues: [] });
  assert.equal(fields.workspace.hidden, true);
  fields.compare.click();
  fields.replay.click();
  fields.rangeReport.click();
  fields.compareRange.click();
  assert.deepEqual(sent, ["compare", "replay", "rangeReport", "compareRange"].map(type => ({ type, revision: 2 })));
});

test("sidebar binds both rule locations and ignores stale searches after an edit", () => {
  const { fields: f, sent, post, state } = panel();
  const text = "<span>literal rule</span>";
  post("state", { ...state, issues: [{ code: "FW001", line: 5, relatedLine: 4, text, message: "遮蔽" }] });
  assert.equal(f.issues.hidden, false);
  const [issue, related] = f.problemList.all().filter(n => n.tag === "button");
  assert.equal(issue.children[1].textContent, text);
  issue.click();
  related.click();
  assert.deepEqual(sent.splice(0), ["issue", "related"].map(kind => ({ type: "jump", index: 0, revision: 1, kind })));
  f.query.value = "tcp 443";
  f.query.fire("input");
  const query = { query: "tcp 443" };
  assert.deepEqual(sent.pop(), { type: "search", revision: 1, ...query });
  post("hits", { ...query, hits: [{ line: 4, text }] });
  const [hit, connection] = f.hitList.all().filter(n => n.tag === "button");
  hit.click();
  assert.deepEqual(sent.pop(), { type: "jump", revision: 1, kind: "hit", index: 0, ...query });
  connection.click();
  assert.equal(sent.pop().kind, "issue");
  post("state", { ...state, revision: 2 });
  assert.deepEqual(sent.pop(), { type: "search", revision: 2, ...query });
  post("hits", { ...query, hits: [{ line: 4, text }] });
  assert.equal(f.hitList.childElementCount, 0);
});

test("sidebar filters keep batch indices, jump to steps and copy only the five-tuple", () => {
  const { fields: f, sent, post, state } = panel();
  f.demo.click();
  assert.deepEqual(sent.pop(), { type: "demo", revision: 1 });
  const packet = { sourceIp: "192.0.2.7", destinationIp: "198.51.100.1", protocol: "udp",
    sourcePort: 42000, destinationPort: 53, inIface: "lan0" };
  const trace = { packet, outcome: { verdict: "DROP" }, stopRange: { line: 4 },
    steps: [{ event: { kind: "matched" }, range: { line: 4 }, chain: "INPUT" }] };
  const ping = { packet: { ...packet, protocol: "icmp", sourcePort: 0, destinationPort: 0 },
    outcome: { kind: "missingTable", message: "未裁决" }, steps: [] };
  post("batch", { id: 4, traces: [{ ...trace, outcome: { verdict: "ACCEPT" } }, trace, ping] });
  const last = f.traceList.children[2].all();
  assert.equal(last.some(n => n.tag === "button"), false);
  assert.equal(last.find(n => n.tag === "code").textContent, "192.0.2.7 → 198.51.100.1");
  f.verdict.value = "DROP";
  f.verdict.fire("change");
  f.filter.value = "lan0 udp";
  f.filter.fire("input");
  post("state", state);
  assert.equal(f.traceList.childElementCount, 1);
  const [reuse, stop] = f.traceList.all().filter(n => n.tag === "button");
  stop.click();
  const selection = { type: "jump", revision: 1, id: 4, index: 1 };
  assert.deepEqual(sent.pop(), { ...selection, kind: "stop" });
  const details = f.traceList.all().find(n => n.tag === "details");
  details.open = true;
  details.fire("toggle");
  details.all().find(n => n.tag === "button").click();
  assert.deepEqual(sent.pop(), { ...selection, kind: "step", step: 0 });
  reuse.click();
  f.simulate.fire("submit");
  assert.deepEqual(sent.pop(), { type: "simulate", revision: 1,
    packet: { src: packet.sourceIp, dst: packet.destinationIp, proto: "udp", sport: 42000, dport: 53 } });
  f.dport.value = "4.43e2";
  f.simulate.fire("submit");
  assert.match(f.batchMessage.textContent, /65535/);
  assert.equal(f.results.hidden, true, "an invalid form submission must not leave a previous decision visible");
  assert.equal(f.traceList.childElementCount, 0);
  assert.equal(sent.length, 0);
  post("state", { ...state, family: "ipv6", revision: 2 });
  assert.equal(f.results.hidden, true);
  assert.match(f.src.value, /^2001:db8:/);
});

test("batch filters operate on actual packet fields and outcomes, never a skipped or uncertain rule", () => {
  const { fields: f, post } = panel();
  const packet = { sourceIp: "192.0.2.10", destinationIp: "198.51.100.20", protocol: "tcp",
    sourcePort: 44300, destinationPort: 80 };
  const trace = { packet, steps: [], stopRange: { line: 0 }, stopText: "-A INPUT -p tcp --dport 22 -j DROP",
    outcome: { kind: "defaultPolicy", message: "default policy ACCEPT", verdict: "ACCEPT" } };
  const uncertain = { ...trace, packet: { ...packet, sourceIp: "192.0.2.1", destinationPort: 443 },
    stopText: "-A INPUT -i lan0 -j ACCEPT", outcome: { kind: "uncertainMatch", message: "match is uncertain" } };
  const denied = { ...trace, packet: { ...packet, destinationPort: 22 },
    outcome: { kind: "ruleVerdict", message: "DROP", verdict: "DROP" } };
  post("batch", { id: 3, traces: [trace, uncertain, ...Array(8).fill(denied)] });
  const matches = term => {
    f.filter.value = term;
    f.filter.fire("input");
    return f.traceList.children.map(row => row.children[0].children[0].textContent);
  };
  assert.deepEqual(matches("accept"), ["#1 · TCP"]);
  assert.deepEqual(matches("443"), ["#2 · TCP"]);
  assert.deepEqual(matches("192.0.2.1"), ["#2 · TCP"]);
  assert.deepEqual(matches("#1"), ["#1 · TCP"]);
  assert.deepEqual(matches("未裁决 tcp"), ["#2 · TCP"]);
  assert.deepEqual(matches("80 drop"), []);
  assert.deepEqual(matches("22 放行"), []);
  assert.equal(matches("22 drop").length, 8);
  post("batch", { id: 4, traces: ["1", "10"].map(id => ({ ...denied,
    packet: { ...denied.packet, sourceIp: "2001:db8:1:0:0:0:0:" + id, destinationIp: "2001:db8:2:0:0:0:0:10" } })) });
  assert.deepEqual(matches("2001:DB8:1::1"), ["#1 · TCP"]);
  assert.deepEqual(matches("2001:db8:1:0:0:0:0:1"), ["#1 · TCP"]);
  assert.equal(f.traceList.all().find(n => n.tag === "code").textContent, "[2001:db8:1::1]:44300 → [2001:db8:2::10]:22");
});

test("a pending trace completion cannot steal the search tab, and invalid form input clears old results", () => {
  const { fields: f, post } = panel();
  const packet = { sourceIp: "192.0.2.1", destinationIp: "198.51.100.20", protocol: "tcp",
    sourcePort: 42000, destinationPort: 22 };
  const trace = { packet, steps: [], outcome: { verdict: "ACCEPT" } };
  post("batch", { id: 1, busy: true, traces: [] });
  assert.equal(f.traces.hidden, false);
  f.searchTab.click();
  post("batch", { id: 1, busy: false, traces: [trace] });
  assert.equal(f.hits.hidden, false, "keep the tab selected while the worker was running");
  f.traceTab.click();
  assert.equal(f.traceList.childElementCount, 1);
  f.simulate.fire("invalid");
  assert.equal(f.results.hidden, true);
  assert.equal(f.traceList.childElementCount, 0);
  assert.equal(f.packet.open, true);
  assert.match(f.batchMessage.textContent, /65535/);
});

test("a failed check does not present zero issues as a clean result", () => {
  const { fields: f, post, state } = panel();
  post("state", { ...state, error: "文件不能超过 256 KiB" });
  assert.equal(f.issueCount.textContent, "");
  assert.equal(f.problemStatus.hidden, true);
  assert.match(f.stateMessage.textContent, /256 KiB/);
});

test("an implicit ACCEPT never appears in the confirmed verdict filter or counts", () => {
  const { fields: f, post } = panel();
  const packet = { sourceIp: "192.0.2.1", destinationIp: "198.51.100.20", protocol: "tcp",
    sourcePort: 42000, destinationPort: 80 };
  const allowed = { packet, steps: [], stopRange: { line: 0 },
    outcome: { kind: "defaultPolicy", message: "default policy ACCEPT", verdict: "ACCEPT" } };
  const assumed = { ...allowed, implicitDefaultAccept: true, stopText: "-A INPUT -p tcp --dport 22 -j DROP" };
  post("batch", { id: 1, traces: [assumed, allowed] });
  assert.equal(f.counts.textContent, "放行 1 · 推定放行 1");
  const first = f.traceList.children[0].all();
  assert.equal(first.find(item => item.tag === "strong").textContent, "推定放行");
  assert.ok(first.some(item => item.textContent?.includes("参考位置")));
  for (const term of ["accept", "放行"]) {
    f.filter.value = term;
    f.filter.fire("input");
    assert.equal(f.traceList.childElementCount, 1);
    assert.equal(f.traceList.children[0].children[0].children[0].textContent, "#2 · TCP");
  }
  f.filter.value = "";
  f.verdict.value = "assumed";
  f.verdict.fire("change");
  assert.equal(f.traceList.childElementCount, 1);
  assert.equal(f.traceList.children[0].children[0].children[0].textContent, "#1 · TCP");
});
