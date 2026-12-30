"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const { Worker } = require("node:worker_threads");

const samples = path.join(__dirname, "fixtures/m18");
const file = (folder, name = "report.json") => path.join(samples, folder, name);
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

async function send(workerData) {
  const worker = new Worker(path.join(__dirname, "../dist/worker.mjs"), { workerData, execArgv: [] });
  try {
    const [result] = await once(worker, "message", { signal: AbortSignal.timeout(15000) });
    return result;
  } finally {
    await worker.terminate();
  }
}

async function load(rangeReport) {
  const result = await send({ rangeReport });
  assert.equal(result.error, undefined, rangeReport + " " + result.error);
  return result;
}

async function display(rangeReport) {
  const result = await send({ rangeReport, display: true });
  assert.equal(result.error, undefined);
  assert.equal(result.report, undefined);
  assert.match(result.html, /外部报告，未复算/);
  return result.html;
}

async function reject(rangeReport, label, fingerprint) {
  const result = await send({ rangeReport, fingerprint });
  assert.match(result.error, /\S/, label);
  assert.deepEqual(Object.keys(result), ["error"], label);
}

async function tempReport(t) {
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "范围 # "));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return path.join(dir, "另存 # 1.json");
}

test("the worker preserves all 11 M18 reports and matches the published counts and first cell", async () => {
  const { cases, counts } = require("./fixtures/m18/expected.json");
  assert.equal(cases.length, 11);
  for (const { folder, verdict, firstDifference, stepsUsed, expected } of cases) {
    const bytes = await fs.readFile(file(folder));
    const { report, projection, fingerprint } = await load(file(folder));
    assert.equal(fingerprint, sha(bytes), folder);
    assert.deepEqual(report, JSON.parse(bytes), folder);
    assert.deepEqual([report.verdict, report.firstDifference, report.budget.stepsUsed],
      [verdict, firstDifference, stepsUsed], folder);
    assert.deepEqual(projection.counts, Object.fromEntries(counts.map((k, i) => [k, expected[i]])), folder);
    assert.equal(projection.cells.length, report.cells.length, folder);
    assert.equal(projection.cells.findIndex(c => ["gained", "lost"].includes(c.kind)),
      firstDifference ?? -1, folder);
  }
});

test("a confirmed FORWARD difference and an unfinished cell coexist at seven steps", async () => {
  const six = await load(file("04-budget-6"));
  assert.equal(six.projection.cells[1].kind, "unknown");
  const pending = six.report.cells[1];
  assert.deepEqual([pending.leftSteps, pending.rightSteps, pending.reason.kind,
    pending.reason.side, pending.reason.span.line], [1, 1, "stepBudget", "right", 4]);
  const { report, projection } = await load(file("05-budget-7"));
  assert.deepEqual(report.model, {
    table: "filter", chain: "FORWARD", family: "ipv6", proto: "udp", inIface: "lan0", outIface: "wan0",
  });
  assert.deepEqual(projection.cells.map(c => c.kind), ["sameVerdict", "lost", "unknown"]);
  const { region, left, right } = report.cells[1];
  assert.deepEqual(region.dport, [53, 53]);
  assert.deepEqual([left, right].map(t => [t.outcome.verdict, t.stopChain, t.stopSpan.line, t.steps.length]),
    [["ACCEPT", "FORWARD", 7, 1], ["DROP", "FORWARD", 4, 2]]);
  assert.deepEqual(report.cells[2].reason, { kind: "stepBudget", side: "left", span: null });
});

test("unsupported rules retain both interface diagnostics, input errors have no coverage", async t => {
  const { report, projection } = await load(file("06-no-egress"));
  assert.equal(report.model.outIface, undefined);
  assert.deepEqual(projection.cells, [{ kind: "unknown", count: "3" }]);
  assert.equal(report.cells[0].reason.kind, "unsupported");
  assert.deepEqual(report.diagnostics.map(d => [d.side, d.code, d.span.line, d.message.includes("outIface")]),
    [["left", "interface", 7, true], ["right", "interface", 7, true]]);
  const name = await tempReport(t);
  const error = { diagnostics: [{
    side: "right", sourceUri: "after.v6", tableIndex: 0, span: null,
    code: "missingChain", message: "missing FORWARD declaration",
  }] };
  await fs.writeFile(name, JSON.stringify(error));
  const result = await load(name);
  assert.deepEqual(result.report, error);
  assert.deepEqual(result.projection, { inputError: true });
  report.diagnostics = [];
  await fs.writeFile(name, JSON.stringify(report));
  await reject(name, "unsupported domain without diagnostics");
});

test("port changes preserve source pairs, cell indices and weights", async () => {
  const { report, projection } = await load(file("09-ports-41"));
  const changes = projection.cells.flatMap(({ kind, count }, index) => {
    const { src, dport } = report.cells[index].region;
    return kind === "sameVerdict" ? [] : [[index, kind, count, ...src, ...dport]];
  });
  assert.deepEqual(changes, [
    [3, "gained", "2", "192.0.2.0", "192.0.2.1", 24, 24],
    [5, "lost", "2", "192.0.2.2", "192.0.2.3", 22, 22],
    [11, "gained", "4", "192.0.2.4", "192.0.2.7", 24, 24],
  ]);
});

test("a user chain stop and a goto fallback can end in the same action", async t => {
  const name = await tempReport(t);
  const report = JSON.parse(await fs.readFile(file("02-input")));
  const { left, right } = report.cells[0];
  // A jump to a rule that drops, versus a goto and RETURN with an empty
  // caller stack. In the latter the stop is the entry declaration, not step 2.
  const step = (chain, line, action) => ({
    chain, span: { line, column: 1, length: 2 }, event: { kind: "matched", action },
  });
  left.steps = [step("INPUT", 5, { kind: "jump", target: "ACL" }), step("ACL", 6, { kind: "drop" })];
  left.stopChain = "ACL";
  left.stopSpan = left.steps[1].span;
  left.outcome = { kind: "ruleVerdict", message: "DROP", verdict: "DROP" };
  right.steps = [step("INPUT", 5, { kind: "goto", target: "ACL" }), step("ACL", 6, { kind: "return" })];
  await fs.writeFile(name, JSON.stringify(report));
  const result = await load(name);
  assert.deepEqual(result.report.cells[0], report.cells[0]);
  assert.deepEqual(result.projection.cells, [{ kind: "sameVerdict", count: "3" }]);
  const html = await display(name);
  assert.match(html, /ACL · 第 6 行/);
  assert.match(html, /默认 DROP\s*<span>INPUT · 第 2 行/);
  assert.match(html, /ACL · 第 6 行\s*匹配 RETURN/);
});

test("SSH still has four identical P12 samples, while M18 reports its first difference at cell zero", async () => {
  const read = name => fs.readFile(file("10-ssh", name), "utf8");
  const result = await send({ preview: true, family: "ipv4",
    before: await read("before.v4"), after: await read("after.v4"), packets: await read("packets.json") });
  assert.deepEqual(result.summary, JSON.parse(await read("sampled.json")).summary);
  assert.equal(result.summary.same, 4);
  const { report, projection } = await load(file("10-ssh"));
  assert.equal(report.firstDifference, 0);
  assert.deepEqual(projection.cells, [
    { kind: "lost", count: "10" }, { kind: "sameVerdict", count: "1" }, { kind: "lost", count: "245" },
  ]);
  assert.deepEqual(report.cells[1].region.src, ["192.0.2.10", "192.0.2.10"]);
  for (const c of [report.cells[0], report.cells[2]]) {
    assert.deepEqual([c.left.stopSpan.line, c.right.stopSpan.line], [8, 3]);
  }
  await reject(file("10-ssh", "sampled.json"), "a packet comparison is not a range report");
});

test("closed IPv6 and port intervals multiply exactly on all four axes", async t => {
  const { report, projection } = await load(file("11-ipv6-wide"));
  assert.equal(projection.cells[0].count, (2n ** 128n).toString());
  const name = await tempReport(t);
  for (const r of [report.region, report.cells[0].region]) {
    r.dst = r.src;
    r.sport = r.dport = [0, 65535];
  }
  await fs.writeFile(name, JSON.stringify(report));
  const full = await load(name);
  assert.equal(full.projection.counts.unknown, (2n ** 288n).toString());
});

test("reject gaps, overlap with equal total volume, false conclusions and inconsistent traces", async t => {
  const name = await tempReport(t);
  const original = await fs.readFile(file("01-forward"), "utf8");
  for (const alter of [
    r => { r.cells.pop(); r.budget.stepsUsed -= 4; r.budget.regionsUsed--; },
    r => r.cells[2] = r.cells[0], // Skip 54 and count 52 twice with the same charges.
    r => r.region.dport = [53, 55],
    r => r.cells[2].region.dport = [54, 53],
    r => r.firstDifference = r.cells.length,
    r => r.firstDifference = 0,
    r => { r.firstDifference = null; r.verdict = "EQUIVALENT"; },
    r => r.budget.stepsUsed--,
    r => r.budget.maxTotalSteps = 10,
    r => r.cells[1].left.packet.destinationPort = 52,
    r => r.cells[1].left.packet.outIface = "wan1",
    r => r.cells[1].left.outcome.verdict = "DROP",
    r => r.cells[1].right.stopSpan.line++,
    r => r.cells[1].right.steps.pop(),
    r => r.cells[1].left = null,
    r => r.model.chain = "POSTROUTING",
  ]) {
    const report = JSON.parse(original);
    alter(report);
    await fs.writeFile(name, JSON.stringify(report));
    await reject(name, String(alter));
  }
  // Still ordered, all representative packets intact, total 256 addresses.
  // The first two cells share .10 while the final cell omits .255.
  const ssh = JSON.parse(await fs.readFile(file("10-ssh")));
  ssh.cells[0].region.src[1] = "192.0.2.10";
  ssh.cells[2].region.src[1] = "192.0.2.254";
  await fs.writeFile(name, JSON.stringify(ssh));
  await reject(name, "equal volume does not imply exact coverage");
});

test("escaped duplicate keys, ambiguous numbers, malformed JSON and invalid UTF-8 are rejected", async t => {
  const name = await tempReport(t);
  const raw = JSON.stringify(JSON.parse(await fs.readFile(file("10-ssh"))));
  for (const token of ['"firstDifference":1,"\\u0066irstDifference":0', '"firstDifference":-0',
    '"firstDifference":1e-600', '"firstDifference":9007199254740993']) {
    await fs.writeFile(name, raw.replace('"firstDifference":0', token));
    await reject(name, token);
  }
  for (const input of [
    raw.replace('"line":8', '"line":8.0000000000000001'),
    raw.replace('"line":8', '"line":1,"line":8'),
    "{", "null", '{"diagnostics":[]}', Buffer.from([0xff]),
  ]) {
    await fs.writeFile(name, input);
    await reject(name);
  }
});

test("a standalone JSON report is bound to its original bytes, not to either source URI", async t => {
  const name = await tempReport(t);
  const report = JSON.parse(await fs.readFile(file("05-budget-7")));
  report.leftUri = "../missing.v6";
  report.rightUri = "https://example.invalid/missing.v6";
  await fs.writeFile(name, JSON.stringify(report, null, 2));
  const { fingerprint } = await load(name);
  assert.deepEqual(await send({ rangeReport: name, fingerprint }), { verified: true });
  await fs.appendFile(name, "\n");
  await reject(name, "even whitespace changes invalidate the report", fingerprint);
  await fs.unlink(name);
  await reject(name, "removed report", fingerprint);
});

test("the view defaults to changes and unknowns, keeping original cell numbers and stop lines", async () => {
  const html = await display(file("05-budget-7"));
  assert.deepEqual(Array.from(html.matchAll(/<input type="checkbox" id="(\w+)" checked>/g), m => m[1]),
    ["gained", "lost", "unknown"]);
  assert.match(html, /<input type="checkbox" id="sameVerdict">/);
  assert.match(html, /filter \/ FORWARD[\s\S]*IPv6 · UDP[\s\S]*入接口 lan0[\s\S]*出接口 wan0/);
  assert.match(html, /总步数 <b>7 \/ 7/);
  assert.match(html, /仍有 1 个组合未知/);
  assert.match(html, /<details class="lost" open>\s*<summary><b>格 1 · 首差/);
  assert.match(html, /收回放行<\/strong>\s*ACCEPT → DROP/);
  assert.match(html, /左侧 · 1 步[\s\S]*FORWARD · 第 7 行[\s\S]*右侧 · 2 步[\s\S]*FORWARD · 第 4 行/);
  assert.match(html, /格 2[\s\S]*总步数已用完[\s\S]*stepBudget/);
  const equal = await display(file("02-input"));
  assert.match(equal, /范围内动作相同/);
  assert.match(equal, /当前筛选下没有格子[\s\S]*勾选/);
  const ssh = await display(file("10-ssh"));
  assert.match(ssh, /格 0 · 首差/);
  assert.match(ssh, /收回放行\s*<strong>255<\/strong>/);
});

test("counting hints separate distinct sources from combinations and reveal a single unchanged outcome", async () => {
  const ssh = await display(file("10-ssh"));
  assert.match(ssh, /每个组合对应一个来源地址。 勾选「动作未变」查看格 1，<code>192\.0\.2\.10<\/code> 两版均放行/);
  assert.match(ssh, /代表包　<code>TCP 192\.0\.2\.0:42000 → 198\.51\.100\.20:22<\/code>/);
  const ports = await display(file("09-ports-41"));
  assert.match(ports, /同一来源可能对应多个组合/);
  assert.doesNotMatch(ports, /每个组合对应一个来源地址/);
  const five = await send({ rangeReport: file("05-budget-7"), display: true });
  assert.match(five.html, /同一来源可能对应多个组合/);
  assert.match(five.html, /左侧尚未开始追踪。尚不能确定是否放行。.*maxTotalSteps/);
  assert.match(five.html, /命令行 compare 使用（--family ipv6），不能导入「比较两版」/);
  assert.equal(five.labels[1], "UDP [2001:db8:1::10]:42000 → [2001:db8:2::53]:53 · 左第 7 行，右第 4 行");
  assert.equal(five.labels[2], "");
  assert.match(await display(file("04-budget-6")), /右侧 · 总步数已用完[\s\S]*下一步是第 4 行/);
});

test("IPv6 aliases do not add combinations and exhausted M18 limits cannot be raised", async t => {
  const name = await tempReport(t);
  const report = JSON.parse(await fs.readFile(file("11-ipv6-wide")));
  report.region.dst[1] = "2001:db8:2::53";
  await fs.writeFile(name, JSON.stringify(report));
  const wide = await display(name);
  assert.match(wide, /每个组合对应一个来源地址/);
  assert.doesNotMatch(wide, /2001:db8:2::53 – 2001:db8:2::53/);
  assert.match(wide, /提高格数上限 maxRegions/);

  const cell = report.cells[0];
  Object.assign(report.budget, { maxRegions: 1, regionsUsed: 1, maxSteps: 50001, stepsUsed: 50000 });
  cell.leftSteps = 50000;
  cell.reason = { kind: "stepBudget", side: "left", span: { line: 7, column: 1, length: 2 } };
  await fs.writeFile(name, JSON.stringify(report));
  const spent = await display(name);
  assert.match(spent, /50000 步上限。可缩小查询范围/);
  assert.doesNotMatch(spent, /提高总步数上限/);
  report.budget.maxSteps = 50000;
  cell.reason.kind = "stepLimit";
  await fs.writeFile(name, JSON.stringify(report));
  assert.match(await display(name), /单包已耗尽 50000 步总预算/);

  Object.assign(report.budget, { maxRegions: 256, regionsUsed: 256, stepsUsed: 0, maxTotalSteps: 0 });
  report.region.dport = [1, 257];
  report.cells = Array.from({ length: 257 }, (_, i) => ({
    ...cell, region: { ...cell.region, dport: [i + 1, i + 1] }, leftSteps: 0,
    reason: i < 256 ? { kind: "stepBudget", side: "left", span: null } :
      { kind: "regionLimit", side: null, span: null },
  }));
  await fs.writeFile(name, JSON.stringify(report));
  assert.match(await display(name), /达到 256 格上限。可缩小查询范围/);
});

test("the view explains missing interfaces and retains the full decimal IPv6 count", async () => {
  const unknown = await display(file("06-no-egress"));
  assert.doesNotMatch(unknown, /<button|<script/);
  for (const side of ["左侧", "右侧"]) {
    assert.ok(unknown.includes(side + " · 第 7 行"));
    assert.ok(unknown.includes(side + " · 0 步"));
  }
  assert.equal(unknown.match(/缺少出接口 outIface/g)?.length, 2);
  assert.match(unknown, /仍有 3 个组合未知/);
  const wide = await display(file("11-ipv6-wide"));
  assert.ok(wide.includes("仍有 " + (2n ** 128n) + " 个组合未知"));
  assert.match(wide, /未分配格子预算/);
});

test("the only script sends an action and original index for a complete cell, never a source URI", async t => {
  const name = await tempReport(t);
  const report = JSON.parse(await fs.readFile(file("05-budget-7")));
  report.leftUri = '</button><script>bad()</script><a href="command:bad">';
  report.rightUri = '<img src="x" onerror="bad()">';
  await fs.writeFile(name, JSON.stringify(report));
  const html = await display(name);
  assert.doesNotMatch(html, /<a |<img |unsafe-inline|<script>/);
  const scripts = [...html.matchAll(/<script nonce="([0-9a-f]+)">([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  const [, nonce, source] = scripts[0];
  assert.ok(html.includes("script-src 'nonce-" + nonce + "'"));
  assert.ok(!(await display(name)).includes(nonce));
  const sent = [], clicks = [];
  const buttons = [...html.matchAll(/<button data-action="(\w+)" data-index="(\d+)"[^>]*>/g)]
    .map(([, action, index]) => ({
      dataset: { action, index }, addEventListener(event, fn) { assert.equal(event, "click"); clicks.push(fn); },
    }));
  runInNewContext(source, {
    document: { querySelectorAll: () => buttons },
    acquireVsCodeApi: () => ({ postMessage: data => sent.push(structuredClone(data)) }),
  }, { timeout: 2000 });
  clicks.forEach(click => click());
  assert.deepEqual(sent, [0, 1].flatMap(index => [{ action: "copy", index }, { action: "locate", index }]));
});

test("the worker binds actions to raw bytes and refuses incomplete or forged selections", async t => {
  const name = await tempReport(t);
  const sample = "05-budget-7";
  await fs.copyFile(file(sample), name);
  const { fingerprint } = await load(name);
  const query = { rangeReport: name, fingerprint, action: "copy", index: 1 };
  assert.deepEqual(await send(query), { family: "ipv6", packets: [{
    src: "2001:db8:1:0:0:0:0:10", dst: "2001:db8:2:0:0:0:0:53", proto: "udp", sport: 42000,
    dport: 53, chain: "FORWARD", inIface: "lan0", outIface: "wan0", maxSteps: 2,
  }] });
  const before = await fs.readFile(file(sample, "before.v6"), "utf8");
  const after = await fs.readFile(file(sample, "after.v6"), "utf8");
  const lookup = { ...query, before, after, action: "locate" };
  assert.deepEqual(await send(lookup), {
    left: { line: 6, start: 0, end: 2 }, right: { line: 3, start: 0, end: 8 },
  });
  for (const bad of [{ index: 2 }, { index: 1.5 }, { index: "1" }, { index: 2 ** 32 + 1 },
    { action: "execute" }, { fingerprint: undefined }, { fingerprint: "0".repeat(64) }]) {
    assert.ok((await send({ ...query, ...bad })).error);
  }
  for (const bad of [{ index: 2 }, { before: after }, { after: before }]) {
    assert.ok((await send({ ...lookup, ...bad })).error);
  }
  await fs.appendFile(name, "\n");
  assert.ok((await send(lookup)).error);
  assert.ok((await send(query)).error);
});

test("diagnostic text and source URIs are inert in a scriptless input-error view", async t => {
  const name = await tempReport(t);
  const diagnostic = {
    side: "right", tableIndex: 0, span: null, code: "missingChain",
    sourceUri: 'command:example?<img src="file:///secret">',
    message: '<script>alert("rule")</script> & \u202E',
  };
  await fs.writeFile(name, JSON.stringify({ diagnostics: [diagnostic] }));
  const html = await display(name);
  assert.match(html, /策略输入错误/);
  assert.doesNotMatch(html, /按组合数筛选|<details\b/);
  assert.match(html, /default-src 'none'/);
  assert.doesNotMatch(html, /<(?:script|img|a|iframe|form)\b|\u202E/i);
  assert.ok(html.includes('command:example?&lt;img src=&quot;file:///secret&quot;&gt;'));
  assert.ok(html.includes('&lt;script&gt;alert(&quot;rule&quot;)&lt;/script&gt; &amp; \\u{202e}'));
});

test("only a bounded local JSON file without symbolic links is accepted", async t => {
  const name = await tempReport(t);
  const dir = path.dirname(name);
  const source = file("01-forward");
  await fs.copyFile(source, name);
  await fs.copyFile(source, name + ".txt");
  await fs.mkdir(name + ".json");
  for (const bad of [path.relative(process.cwd(), source), name + ".txt", name + ".json",
    dir + "/../" + path.basename(dir) + "/" + path.basename(name)]) {
    await reject(bad, bad);
  }
  const bytes = await fs.readFile(source);
  await fs.appendFile(name, " ".repeat((16 << 20) + 1 - bytes.length));
  await reject(name, "larger than 16 MiB");
  const alias = path.join(dir, "alias");
  await fs.symlink(path.dirname(source), alias, "junction");
  await reject(path.join(alias, "report.json"), "linked directory");
  const link = path.join(dir, "link.json");
  try {
    await fs.symlink(source, link, "file");
  } catch (e) {
    if (process.platform !== "win32" || e.code !== "EPERM") throw e;
    t.diagnostic("Creating file symlinks requires developer mode on Windows. Junction checked.");
    return;
  }
  await reject(link, "linked file");
});
