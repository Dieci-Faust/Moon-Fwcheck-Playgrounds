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
const m19 = name => path.join(__dirname, "fixtures/m19", name + ".json");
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

test("full and compact UFW reports preserve RELATED on screen and refuse stateless actions", async () => {
  const full = JSON.parse(await fs.readFile(m19("related")));
  assert.equal(full.format, undefined);
  const { format, stepTables, ...expanded } = JSON.parse(await fs.readFile(m19("related-compact")));
  assert.equal(format, "fwcheck-range-steps-v1");
  for (const cell of expanded.cells) {
    for (const [tag, side] of ["left", "right"].entries()) {
      const { stepRefs, ...trace } = cell[side];
      trace.steps = stepRefs.map(id => {
        assert.equal(id % 2, tag);
        return stepTables[side][Math.floor(id / 2)];
      });
      cell[side] = trace;
    }
  }
  assert.deepEqual(expanded, full);
  for (const name of ["related", "related-compact"]) {
    const rangeReport = m19(name);
    const { projection, fingerprint, labels, html } = await send({ rangeReport, display: true });
    assert.equal(fingerprint, sha(await fs.readFile(rangeReport)));
    assert.equal(html.includes("紧凑报告"), name === "related-compact");
    assert.deepEqual(projection, {
      ctstate: "RELATED", cells: [{ kind: "lost", count: "2" }],
      counts: { gained: "0", lost: "2", sameVerdict: "0", unknown: "0" },
      firstGained: null, firstLost: { index: 0, steps: 6 }, pathChanged: [],
      matrix: { sources: ["192.0.2.10"], ports: [80, 81], indices: [[0, 0]] },
    });
    assert.deepEqual(labels, []);
    assert.match(html, /固定连接状态 RELATED[\s\S]*只读[\s\S]*仅适用于/);
    assert.match(html, /格 0 · 首差[\s\S]*ACCEPT → DROP/);
    assert.match(html, /ufw-before-input · 第 5 行[\s\S]*INPUT · 第 2 行/);
    assert.match(html, /trace[\s\S]*--ctstate RELATED/);
    assert.match(html, /首次收回放行[\s\S]*格 0 · 累计 6 步/);
    assert.match(html, /<table class="matrix"/);
    assert.doesNotMatch(html, /<button|<script/);
    for (const action of ["copy", "locate"]) {
      const result = await send({ rangeReport, fingerprint, action, index: 0, before: "", after: "" });
      assert.deepEqual(Object.keys(result), ["error"]);
      assert.match(result.error, /trace --ctstate RELATED/);
    }
  }
});

test("a literal interface name stays distinct from an omitted interface during manual replay", async t => {
  const name = await tempReport(t);
  const report = JSON.parse(await fs.readFile(m19("related")));
  assert.match(await display(m19("related")), /入接口 未指定（省略参数）[\s\S]*无需传入接口参数/);
  for (const [iface, shown] of [["未提供", "未提供"], ["未指定", "未指定"], ["a<b&c", "a&lt;b&amp;c"]]) {
    report.model.inIface = iface;
    for (const side of ["left", "right"]) report.cells[0][side].packet.inIface = iface;
    await fs.writeFile(name, JSON.stringify(report));
    const html = await display(name);
    assert.ok(html.includes(`入接口 “<code>${shown}</code>”`));
    assert.doesNotMatch(html, /出接口 |--out-iface|入接口 未指定（省略参数）/);
    assert.match(html, /--ctstate RELATED[\s\S]*--in-iface/);
  }
});

test("missing state and insufficient budget leave the same two ports unknown for different reasons", async () => {
  const missing = await display(m19("missing"));
  assert.equal(missing.match(/缺少连接状态 ctstate/g)?.length, 2);
  assert.doesNotMatch(missing, /固定连接状态/);
  const limited = await display(m19("budget"));
  assert.match(limited, /固定连接状态 RELATED/);
  assert.match(limited, /右侧 · 总步数已用完[\s\S]*下一步是第 2 行/);
  for (const html of [missing, limited]) {
    assert.match(html, /仍有 2 个组合未知/);
    assert.doesNotMatch(html, /<button|<script|代表包/);
  }
});

test("missing-state evidence needs ordered diagnostics with table and rule locations", async t => {
  const file = await tempReport(t);
  const raw = await fs.readFile(m19("missing"));
  for (const change of [
    d => d.reverse(),
    d => d[0].span = null,
    d => d[1].tableIndex = null,
  ]) {
    const report = JSON.parse(raw);
    change(report.diagnostics);
    await fs.writeFile(file, JSON.stringify(report));
    await reject(file, String(change));
  }
});

test("compact multi-cell paths, copy and replay match M18 while trust stays bound to the compact bytes", async t => {
  const rangeReport = await tempReport(t);
  const original = file("05-budget-7");
  const full = await load(original);
  const compact = { format: "fwcheck-range-steps-v1", ...structuredClone(full.report) };
  // The right trace repeats across cells. On the left, line 7 is skipped
  // in the first cell and matched in the second, so it needs two entries.
  const [first, second] = compact.cells;
  assert.deepEqual(first.right.steps, second.right.steps);
  compact.stepTables = { left: [...first.left.steps, ...second.left.steps], right: first.right.steps };
  for (const [trace, refs] of [
    [first.left, [0, 2]], [first.right, [1, 3]], [second.left, [4]], [second.right, [1, 3]],
  ]) {
    delete trace.steps;
    trace.stepRefs = refs;
  }
  const raw = JSON.stringify(compact);
  await fs.writeFile(rangeReport, raw);
  const { fingerprint, projection } = await load(rangeReport);
  assert.equal(fingerprint, sha(raw));
  assert.deepEqual(projection, full.projection);
  await reject(rangeReport, "a full report digest cannot authorize the compact report", full.fingerprint);
  const html = await display(rangeReport);
  const paths = text => text.match(/<ol>[\s\S]*?<\/ol>/g);
  assert.match(html, /紧凑报告/);
  assert.equal(paths(html).length, 4);
  assert.deepEqual(paths(html), paths(await display(original)));

  const before = await fs.readFile(file("05-budget-7", "before.v6"), "utf8");
  const after = await fs.readFile(file("05-budget-7", "after.v6"), "utf8");
  for (const action of ["copy", "locate"]) {
    const query = { action, index: 1, before, after };
    const expected = await send({ ...query, rangeReport: original, fingerprint: full.fingerprint });
    assert.equal(expected.error, undefined);
    assert.deepEqual(await send({ ...query, rangeReport, fingerprint }), expected);
    assert.ok((await send({ ...query, rangeReport, fingerprint, index: 2 })).error);
  }

  first.left.stepRefs[0] = 1; // Wrong side, in a different cell that is hidden by default.
  const invalid = JSON.stringify(compact);
  await fs.writeFile(rangeReport, invalid);
  await reject(rangeReport, "cross-side reference");
  assert.ok((await send({ rangeReport, fingerprint: sha(invalid), action: "copy", index: 1 })).error);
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

test("three budgets preserve 32 independent source/port pairs and the first evidence in each direction", async () => {
  const sources = Array.from({ length: 8 }, (_, n) => "192.0.2." + n);
  const ports = [21, 22, 23, 24];
  for (const [folder, completed, remaining] of [
    ["07-ports-12", 3, 26], ["08-ports-13", 4, 24], ["09-ports-41", 12, 0],
  ]) {
    const { projection, html, error } = await send({ rangeReport: file(folder), display: true });
    assert.equal(error, undefined);
    const { firstGained, firstLost, matrix, cells } = projection;
    assert.deepEqual(firstGained, completed >= 4 ? { index: 3, steps: 13 } : null);
    assert.deepEqual(firstLost, completed === 12 ? { index: 5, steps: 20 } : null);
    assert.match(html, firstGained ? /首次新增放行[\s\S]*格 3 · 累计 13 步/ : /首次新增放行[\s\S]*尚未确认/);
    assert.match(html, firstLost ? /首次收回放行[\s\S]*格 5 · 累计 20 步/ : /首次收回放行[\s\S]*尚未确认/);
    if (firstGained) assert.match(html, /左 DROP · 第 2 行 → 右 ACCEPT · 第 3 行/);
    if (firstLost) assert.match(html, /左 ACCEPT · 第 3 行 → 右 DROP · 第 2 行/);
    if (remaining) assert.ok(html.includes("仍有 " + remaining + " 个组合未知"));
    assert.deepEqual(matrix.sources, sources);
    assert.deepEqual(matrix.ports, ports);
    const table = html.match(/<table class="matrix"[\s\S]*?<\/table>/)[0];
    assert.deepEqual(Array.from(table.matchAll(/<th scope="col">(\d+)<\/th>/g), m => Number(m[1])), ports);
    assert.deepEqual(Array.from(table.matchAll(/<th scope="row"><code>([^<]+)<\/code><\/th>/g), m => m[1]), sources);
    const points = [...table.matchAll(/<td class="(\w+)" data-index="(\d+)">([\s\S]*?)<\/td>/g)];
    assert.equal(points.length, 32);
    for (const [n, source] of sources.entries()) {
      for (const [column, port] of ports.entries()) {
        const index = (n < 2 ? 0 : n < 4 ? 4 : 8) + column;
        // Old rule accepts 22, new rule excludes .2/31 and ports 21,23.
        // A valid policy prediction cannot replace evidence beyond this budget.
        const before = port === 22;
        const after = n !== 2 && n !== 3 && (port === 22 || port === 24);
        const kind = index >= completed ? "unknown" : before === after ? "sameVerdict" : after ? "gained" : "lost";
        const [, shown, original, content] = points[n * 4 + column];
        assert.deepEqual([matrix.indices[n][column], cells[index].kind, shown, Number(original)],
          [index, kind, kind, index], folder + " " + source + ":" + port);
        const text = { gained: "新增放行", lost: "收回放行", sameVerdict: before ? "仍放行" : "仍丢弃", unknown: "未知" };
        assert.ok(content.includes('<button data-cell="' + index + '" aria-controls="cell-' + index + '"'));
        assert.ok(content.includes('aria-label="' + source + "，目的端口 " + port + "，" + text[kind] + "，格 " + index));
        assert.ok(content.includes("<strong>" + text[kind] + "</strong> 格 " + index));
        assert.ok(content.includes("<code hidden>TCP " + source + ":42000 → 198.51.100.20:" + port + "</code>"));
        if (kind === "unknown") assert.match(content, /总步数已用完/);
      }
    }
  }
});

test("an earlier interrupted trace contributes to both first-confirmation costs", async t => {
  const name = await tempReport(t);
  const report = JSON.parse(await fs.readFile(file("09-ports-41")));
  report.budget.maxSteps = 2;
  report.budget.stepsUsed -= 2;
  Object.assign(report.cells[0], {
    left: null, right: null, rightSteps: 0,
    reason: { kind: "stepLimit", side: "left", span: { line: 2, column: 1, length: 6 } },
  });
  await fs.writeFile(name, JSON.stringify(report));
  const { projection } = await load(name);
  assert.equal(projection.counts.unknown, "2");
  assert.deepEqual(projection.firstGained, { index: 3, steps: 11 });
  assert.deepEqual(projection.firstLost, { index: 5, steps: 18 });
  const html = await display(name);
  assert.match(html, /格 0[\s\S]*stepLimit/);
  assert.match(html, /首次新增放行[\s\S]*格 3 · 累计 11 步/);
  assert.match(html, /首次收回放行[\s\S]*格 5 · 累计 18 步/);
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
  assert.deepEqual(result.projection.pathChanged, [0]);
  assert.equal(result.projection.firstGained, null);
  assert.equal(result.projection.firstLost, null);
  const html = await display(name);
  assert.match(html, /路径变化/);
  assert.match(html, /首次新增放行<\/b>\s*未出现/);
  assert.match(html, /首次收回放行<\/b>\s*未出现/);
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
  assert.equal(projection.matrix, null);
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
  assert.equal(projection.matrix, null);
  assert.equal(projection.cells[0].count, (2n ** 128n).toString());
  const name = await tempReport(t);
  for (const r of [report.region, report.cells[0].region]) {
    r.dst = r.src;
    r.sport = r.dport = [0, 65535];
  }
  await fs.writeFile(name, JSON.stringify(report));
  const full = await load(name);
  assert.equal(full.projection.matrix, null);
  assert.equal(full.projection.counts.unknown, (2n ** 288n).toString());
});

test("matrix bounds are inclusive even at the IPv6 and port maxima, with both other axes fixed", async t => {
  const name = await tempReport(t);
  const report = JSON.parse(await fs.readFile(file("11-ipv6-wide")));
  const ip = last => "ffff:ffff:ffff:ffff:ffff:ffff:ffff:" + last.toString(16);
  const render = async changes => {
    const region = { ...report.region, src: [ip(65520), ip(65535)], dport: [65520, 65535], ...changes };
    await fs.writeFile(name, JSON.stringify({ ...report, region, cells: [{ ...report.cells[0], region }] }));
    const result = await send({ rangeReport: name, display: true });
    assert.equal(result.error, undefined);
    return result;
  };
  const { projection, html } = await render();
  const last16 = Array.from({ length: 16 }, (_, i) => 65520 + i);
  assert.deepEqual(projection.matrix, {
    sources: last16.map(ip), ports: last16, indices: last16.map(() => last16.map(() => 0)),
  });
  assert.equal(projection.counts.unknown, "256");
  assert.doesNotMatch(html, /<button|<script/);
  for (const changes of [
    { dport: [0, 16], src: [ip(65535), ip(65535)] }, { src: [ip(65504), ip(65535)], dport: [0, 0] },
    // Both products fit in 256 combinations. Only the extra axis rules them out.
    { sport: [1, 2], dport: [0, 1] }, { dst: ["2001:db8::", "2001:db8::1"], dport: [0, 1] },
  ]) {
    const fallback = await render(changes);
    assert.equal(fallback.projection.matrix, null);
    assert.doesNotMatch(fallback.html, /<table class="matrix"/);
    assert.match(fallback.html, /区间视图/);
    assert.match(fallback.html, /regionLimit/);
  }
});

test("the query must be an aligned network and each local port partition must finish before changing sources", async t => {
  const name = await tempReport(t);
  const report = JSON.parse(await fs.readFile(m19("budget")));
  const address = n => "192.0.2." + n;
  const cell = (start, end, low, high) => ({
    region: { ...report.region, src: [address(start), address(end)], dport: [low, high] },
    left: null, right: null, leftSteps: 0, rightSteps: 0,
    reason: { kind: "stepBudget", side: "left", span: null },
  });
  report.budget.stepsUsed = report.budget.maxTotalSteps = 0;
  report.budget.regionsUsed = 3;
  report.region.src = [address(0), address(1)];
  report.cells = [cell(0, 0, 80, 80), cell(0, 0, 81, 81), cell(1, 1, 80, 81)];
  await fs.writeFile(name, JSON.stringify(report));
  const { projection } = await load(name);
  assert.equal(projection.counts.unknown, "4");
  assert.deepEqual(projection.matrix.indices, [[0, 1], [2, 2]]);
  // The same disjoint cover by volume, but now the outer interval changes mid-row.
  report.cells = [cell(0, 1, 80, 80), cell(0, 0, 81, 81), cell(1, 1, 81, 81)];
  await fs.writeFile(name, JSON.stringify(report));
  await reject(name, "invalid carry between cells");
  report.budget.regionsUsed = 1;
  for (const [lo, hi] of [[1, 2], [0, 2]]) {
    report.region.src = [address(lo), address(hi)];
    report.cells = [cell(lo, hi, 80, 81)];
    await fs.writeFile(name, JSON.stringify(report));
    await reject(name, "not a CIDR");
  }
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
    r => r.firstLost = { index: 1, steps: 7 },
    r => r.matrix = { sources: [], ports: [], indices: [] },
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
  assert.match(html, /filter \/ FORWARD[\s\S]*IPv6 · UDP[\s\S]*入接口 “<code>lan0<\/code>”[\s\S]*出接口 “<code>wan0<\/code>”/);
  assert.match(html, /总步数 <b>7 \/ 7/);
  assert.match(html, /仍有 1 个组合未知/);
  assert.match(html, /<details class="lost" open id="cell-1">\s*<summary><b>格 1 · 首差/);
  assert.match(html, /收回放行<\/strong>\s*ACCEPT → DROP/);
  assert.match(html, /左侧 · 1 步[\s\S]*FORWARD · 第 7 行[\s\S]*右侧 · 2 步[\s\S]*FORWARD · 第 4 行/);
  assert.match(html, /格 2[\s\S]*总步数已用完[\s\S]*stepBudget/);
  const equal = await display(file("02-input"));
  assert.match(equal, /范围内动作相同/);
  assert.match(equal, /当前筛选下没有格子[\s\S]*勾选/);
  const ssh = await display(file("10-ssh"));
  assert.match(ssh, /格 0 · 首差/);
  assert.match(ssh, /收回放行\s*<strong>255<\/strong>/);
  assert.doesNotMatch(ssh, /<button data-action="point"|<template id="matrix-selection"/);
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
  assert.ok(five.html.includes("<code hidden>UDP [2001:db8:1::10]:42000 → [2001:db8:2::53]:53</code>"));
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
  assert.match(unknown, /出接口 未指定（省略参数）/);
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

// Exercise the exact script and labels emitted by the worker. A matrix click
// need not receive focus first (e.g. pointer activation in another browser).
async function matrixPage(folder, state, html = undefined) {
  html ??= await display(file(folder));
  const script = html.match(/<script nonce="\w+">([\s\S]*?)<\/script>/)[1];
  const nodes = {}, sent = [];
  let focused, scrolled, receive;
  function focus(element) {
    focused = element;
    element.onFocus?.();
    document.focusin?.({ target: element });
  }
  assert.match(html, /<template id="matrix-selection">[\s\S]*?data-action="point">复算所选包并定位[\s\S]*?class="back">返回矩阵/);
  function cloneNode() {
    const button = () => ({ addEventListener(type, callback) { this[type] = callback; } });
    const point = button(), back = button();
    back.focus = () => focus(back);
    const fields = { span: {}, code: {}, small: {}, ".last-check": {}, '[data-action="point"]': point, ".back": back };
    for (const name of ["copy-check", "handoff"]) {
      const copy = () => ({ ...button(), hidden: true, cloneNode: copy,
        replaceWith(next) { fields["." + name] = next; },
        remove() { delete fields["." + name]; } });
      if (html.includes('class="' + name + '" hidden')) fields["." + name] = copy();
    }
    point.remove = () => { delete fields['[data-action="point"]']; };
    return {
      querySelector: selector => fields[selector],
      remove() { delete this.parent.selection; },
    };
  }
  nodes["matrix-selection"] = { content: { firstElementChild: { cloneNode } } };
  const filters = [], details = [];
  function listen(type, fn) { this[type] = fn; }
  if (html.includes('id="receive-point"')) nodes["receive-point"] = { addEventListener: listen };
  for (const [, id, attrs] of html.matchAll(/<input type="checkbox" id="(\w+)"([^>]*)>/g)) {
    nodes[id] = { id, checked: /\bchecked\b/.test(attrs), addEventListener: listen,
      focus() { focus(this); }, click() { this.checked = !this.checked; this.change(); } };
    filters.push(nodes[id]);
  }
  for (const [, className, attrs, id] of html.matchAll(/<details class="(\w+)"([^>]*) id="(cell-\d+)">/g)) {
    nodes[id] = {
      className, open: /\bopen\b/.test(attrs), addEventListener: listen, scrollIntoView() { scrolled = id; },
      contains(element) { return element === id || element === this.selection?.querySelector(".back"); },
      querySelector(selector) {
        if (selector === ".packets") return { prepend: view => { this.selection = view; view.parent = this; } };
        assert.equal(selector, "summary");
        return { focus() { focus(id); } };
      },
    };
    details.push(nodes[id]);
  }
  const table = { rows: [{ cells: [] }] }; // Row and column zero are headers.
  const buttons = [...html.matchAll(/<button data-cell="(\d+)"[^>]*>[\s\S]*?<\/button>/g)].map(([tag, cell]) => {
    const tab = tag.match(/tabindex="(-?\d+)"/);
    return {
      dataset: { cell }, tabIndex: tab && Number(tab[1]), hasAttribute: name => name === "tabindex" && !!tab,
      addEventListener(type, callback) { this[type === "focus" ? "onFocus" : type] = callback; },
      closest(selector) { return selector === "table" ? table : this.td; },
      querySelector(selector) {
        assert.equal(selector, "code");
        return { textContent: tag.match(/<code hidden>(.*?)<\/code>/)[1] };
      },
      focus() { focus(this); },
      scrollIntoView(options) { assert.equal(options.inline, "nearest"); scrolled = this; },
    };
  });
  const matrix = buttons.filter(b => b.hasAttribute("tabindex"));
  assert.equal(matrix.length, 32);
  for (const [i, button] of matrix.entries()) {
    if (i % 4 === 0) table.rows.push({ rowIndex: table.rows.length, cells: [undefined] });
    const row = table.rows.at(-1);
    button.td = { parentElement: row, cellIndex: row.cells.length, querySelector: () => button };
    row.cells.push(button.td);
  }
  const timers = [];
  const document = { addEventListener: listen, body: {}, hasFocus: () => true,
    get activeElement() { return focused; },
    querySelectorAll: s => ({ "button[data-cell]": buttons, ".filters input": filters, details })[s] ?? [],
    getElementById: id => nodes[id] };
  runInNewContext(script, {
    document, crypto: globalThis.crypto,
    window: { addEventListener(type, fn) { assert.equal(type, "message"); receive = fn; },
      setTimeout(fn) { timers.push(fn); } },
    acquireVsCodeApi: () => ({ postMessage: data => sent.push(structuredClone(data)),
      getState: () => state, setState: data => { state = structuredClone(data); } }),
  }, { timeout: 2000 });
  const reveal = (button, id, filter) => {
    if (nodes[filter].checked) nodes[filter].click();
    button.click();
    assert.equal(nodes[filter].checked, true);
    assert.equal(nodes[id].open, true);
    assert.deepEqual([focused, scrolled], [id, id]);
  };
  const checkEntry = index =>
    assert.deepEqual(matrix.flatMap((b, i) => b.tabIndex === 0 ? [i] : []), [index]);
  function arrow(key, index) {
    focused.keydown({ key, preventDefault() {} });
    assert.equal(focused, matrix[index]);
    checkEntry(index);
  }
  return { html, nodes, filters, details, first: buttons[0], matrix, reveal, arrow, checkEntry, sent, document,
    dropFocus() { focused = document.body; },
    settle() { timers.splice(0).forEach(fn => fn()); },
    get state() { return state; }, receive: data => receive({ data }),
    get focused() { return focused; }, get scrolled() { return scrolled; } };
}

test("first evidence and keyboard matrix navigation reveal the original detail locally, even when filtered", async () => {
  const page = await matrixPage("08-ports-13");
  const { first, matrix, nodes, reveal, arrow } = page;
  assert.equal(first.dataset.cell, "3");
  reveal(first, "cell-3", "gained");
  reveal(matrix[0], "cell-0", "sameVerdict");
  matrix[0].focus();
  arrow("ArrowRight", 1);
  arrow("ArrowDown", 5);
  arrow("ArrowDown", 9);
  reveal(page.focused, "cell-5", "unknown"); // .2:22 is still unknown at 13 steps.
  const view = nodes["cell-5"].selection;
  assert.equal(view.querySelector('[data-action="point"]'), undefined);
  assert.match(view.querySelector("small").textContent, /原格未知/);
  view.querySelector(".back").click();
  assert.equal(page.focused, matrix[9]);
  assert.equal(nodes.lost.checked, true);
  assert.deepEqual(page.sent, []);
});

test("pointer, keyboard, return and direct focus share one matrix tab stop, including narrow layouts", async () => {
  const page = await matrixPage("09-ports-41");
  const { matrix, arrow, reveal, nodes, checkEntry } = page;
  assert.match(page.html, /\.table-scroll \{ overflow-x: auto; scroll-padding-inline-start:/);
  assert.match(page.html, /@media\(max-width: 740px\)[^@]*\.packets[^{]*\{ grid-template-columns: minmax\(0, 1fr\)/);
  checkEntry(0);
  matrix[0].focus();
  arrow("ArrowRight", 1);
  arrow("ArrowDown", 5);
  arrow("ArrowDown", 9);
  reveal(matrix[13], "cell-5", "lost");
  checkEntry(13);
  nodes["cell-5"].selection.querySelector(".back").click();
  assert.equal(page.focused, matrix[13]);
  assert.equal(page.scrolled, matrix[13]);
  checkEntry(13);
  arrow("ArrowRight", 14);
  matrix[13].focus();
  checkEntry(13);
  arrow("ArrowRight", 14);
  arrow("ArrowRight", 15);
  arrow("ArrowRight", 15);
  matrix[0].focus();
  arrow("ArrowLeft", 0);
  arrow("ArrowUp", 0);
  assert.deepEqual(page.sent, []);
});

test("the point action carries only the current cell and coordinates, separate from the representative", async () => {
  const { html, nodes, matrix, sent, first } = await matrixPage("09-ports-41");
  const detail = html.match(/id="cell-5">([\s\S]*?)<\/details>/)[1];
  assert.match(detail, /报告代表包　<code>TCP 192\.0\.2\.2:42000 → 198\.51\.100\.20:22<\/code>/);
  assert.match(detail, /data-action="locate" data-index="5"[^>]*>复算代表包并定位/);
  assert.match(detail, /左侧 · 1 步[\s\S]*右侧 · 2 步/);
  const cell = nodes["cell-5"];
  matrix[9].click();
  const old = cell.selection.querySelector('[data-action="point"]');
  matrix[13].click();
  const view = cell.selection, point = view.querySelector('[data-action="point"]');
  assert.equal(view.querySelector("span").textContent, "5");
  assert.equal(view.querySelector("code").textContent, "TCP 192.0.2.3:42000 → 198.51.100.20:22");
  old.click();
  nodes.lost.checked = false;
  point.click();
  nodes.lost.checked = true;
  cell.open = false;
  point.click();
  assert.deepEqual(sent, []);
  cell.open = true;
  point.click();
  matrix[11].click();
  assert.equal(cell.selection, undefined);
  const other = nodes["cell-7"].selection;
  assert.equal(other.querySelector("code").textContent, "TCP 192.0.2.2:42000 → 198.51.100.20:24");
  other.querySelector('[data-action="point"]').click();
  first.click();
  assert.equal(nodes["cell-7"].selection, undefined);
  other.querySelector('[data-action="point"]').click();
  assert.deepEqual(sent, [
    { action: "point", index: 5, row: 3, column: 1 },
    { action: "forget" },
    { action: "point", index: 7, row: 2, column: 3 },
    { action: "forget" },
  ]);
});

test("P21 explicit receipt restores the selected point before replay, without persisting authority", async () => {
  const p = await matrixPage("09-ports-41");
  const { nodes, sent } = p;
  assert.match(p.html, /接收所选包定位码…/);
  assert.match(p.html, /交接所选包定位码…/);
  nodes.lost.click();
  nodes["receive-point"].click();
  const { request } = sent[0];
  assert.match(request, /^[0-9a-f]{32}$/);
  assert.deepEqual(sent, [{ action: "receive", request }]);
  const point = { index: 5, row: 3, column: 1 };
  const token = "a".repeat(32);
  const restore = { action: "restorePoint", ...point, token, request };
  for (const diff of [{ request: "old" }, { row: 8 }, { row: 0 }, { index: 6 }, { column: "1" },
    { token: 1 }, { path: "before.v4" }, { text: "verified" }]) p.receive({ ...restore, ...diff });
  assert.equal(nodes["cell-5"].selection, undefined);
  p.receive(restore);
  p.checkEntry(13);
  assert.equal(p.focused, "cell-5");
  assert.ok(nodes.lost.checked && nodes["cell-5"].open);
  assert.deepEqual(p.state.point, { ...point, open: true });
  const view = nodes["cell-5"].selection;
  assert.match(view.querySelector("code").textContent, /192\.0\.2\.3:42000 .*:22$/);
  assert.match(view.querySelector(".last-check").textContent, /仅定位.*尚未完成/);
  assert.equal(view.querySelector(".handoff").hidden, true);
  p.receive(restore);
  assert.deepEqual(sent.slice(1), [{ action: "restored", ...point, token }]);
  const copyToken = "b".repeat(32);
  const navigation = structuredClone(p.state);
  p.receive({ action: "lastCheck", ...point, text: "local", token: copyToken });
  const handoff = view.querySelector(".handoff");
  assert.equal(handoff.hidden, false);
  handoff.click();
  assert.deepEqual(sent.at(-1), { action: "handoff", ...point, token: copyToken });
  assert.deepEqual(p.state, navigation);
  assert.deepEqual(Object.keys(p.state).sort(), ["filters", "focus", "point", "scope", "tab"]);
  nodes["cell-5"].open = false;
  nodes["cell-5"].toggle();
  handoff.click();
  assert.equal(sent.length, 3);
  const back = await matrixPage(null, p.state, p.html);
  back.checkEntry(13);
  assert.equal(back.focused, "cell-5");
  assert.deepEqual(back.sent, [{ action: "recall", ...point }]);
  nodes["receive-point"].click();
  const retry = sent.at(-1);
  p.matrix[9].click();
  p.receive({ ...restore, request: retry.request });
  handoff.click();
  p.checkEntry(9);
  assert.equal(sent.at(-1).action, "forget");
  assert.equal(p.state.point.row, 2);
  const partial = await matrixPage("08-ports-13");
  partial.nodes["receive-point"].click();
  partial.receive({ ...restore, request: partial.sent.at(-1).request });
  partial.checkEntry(0);
  partial.matrix[13].click();
  assert.equal(partial.nodes["cell-5"].selection.querySelector(".handoff"), undefined);
  for (const name of [m19("related"), m19("related-compact"), file("10-ssh"), file("06-no-egress")]) {
    assert.doesNotMatch(await display(name), /id="receive-point"|class="handoff"/);
  }
});

test("P21 repair a dropped filter focus once without overriding navigation or a hidden page", async () => {
  const page = await matrixPage("09-ports-41");
  page.matrix[13].click();
  page.matrix[14].focus();
  page.nodes.sameVerdict.focus();
  const reopen = async () => {
    const p = await matrixPage(null, page.state, page.html);
    p.nodes.sameVerdict.getClientRects = () => [{}];
    assert.equal(p.focused, p.nodes.sameVerdict);
    p.dropFocus();
    p.nodes["cell-5"].toggle();
    return p;
  };
  const p = await reopen();
  p.settle();
  assert.equal(p.focused, p.nodes.sameVerdict);
  assert.equal(p.state.focus, "sameVerdict");
  p.checkEntry(14);
  assert.equal(p.state.point.row, 3);
  p.dropFocus();
  p.settle();
  assert.equal(p.focused, p.document.body);
  for (const interaction of ["pointerdown", "keydown", "wheel", "hidden", "inactive", "other control"]) {
    const next = await reopen();
    if (interaction === "hidden") next.document.hidden = true;
    else if (interaction === "inactive") next.document.hasFocus = () => false;
    else if (interaction === "other control") next.matrix[9].focus();
    else next.document[interaction]();
    next.settle();
    assert.equal(next.focused, interaction === "other control" ? next.matrix[9] : next.document.body);
  }
});

test("P20 a collapsed visible detail restores its summary, a filtered detail never takes focus", async () => {
  const page = await matrixPage("09-ports-41");
  page.matrix[13].click();
  const detail = page.nodes["cell-5"];
  detail.open = false;
  detail.toggle();
  assert.equal(page.focused, "cell-5");
  assert.equal(page.state.focus, "detail");
  const back = await matrixPage("09-ports-41", page.state, page.html);
  assert.equal(back.nodes["cell-5"].open, false);
  assert.equal(back.focused, "cell-5");
  back.checkEntry(13);
  page.nodes.lost.click();
  const filtered = await matrixPage("09-ports-41", page.state, page.html);
  assert.equal(filtered.focused, undefined);
  assert.equal(filtered.scrolled, undefined);
  filtered.checkEntry(13);
});

test("P20 only an explicit live copy button sends coordinates and a volatile check token", async () => {
  const page = await matrixPage("09-ports-41");
  const { nodes, matrix, sent } = page;
  matrix[13].click();
  const detail = nodes["cell-5"], view = detail.selection;
  const copy = () => view.querySelector(".copy-check");
  assert.ok(copy().hidden);
  view.querySelector('[data-action="point"]').click();
  const p = { index: 5, row: 3, column: 1 };
  const navigation = structuredClone(page.state);
  const result = { action: "lastCheck", ...p, text: "host summary", token: "a".repeat(32) };
  page.receive({ ...result, row: 2 });
  page.receive({ ...result, token: undefined });
  assert.ok(copy().hidden);
  page.receive(result);
  assert.equal(copy().hidden, false);
  // Random panel scopes can legitimately contain "aaaa".
  assert.deepEqual(page.state, navigation);
  const old = copy();
  detail.open = false;
  old.click();
  detail.open = true;
  nodes.lost.checked = false;
  old.click();
  nodes.lost.checked = true;
  assert.deepEqual(sent, [{ action: "point", ...p }]);
  old.click();
  assert.deepEqual(sent[1], { action: "copyCheck", ...p, token: result.token });
  page.receive({ ...result, token: undefined, text: "失效" });
  assert.ok(copy().hidden);
  old.click();
  page.receive({ ...result, token: "b".repeat(32) });
  old.click();
  const live = copy();
  page.document.hidden = true;
  page.document.visibilitychange();
  page.receive(result);
  page.document.hidden = false;
  page.document.visibilitychange();
  live.click();
  assert.ok(copy().hidden);
  matrix[9].click();
  live.click();
  assert.ok(detail.selection.querySelector(".copy-check").hidden);
  assert.deepEqual(sent.slice(2), [{ action: "recall", ...p }, { action: "forget" }]);
  const unknown = await matrixPage("08-ports-13");
  unknown.matrix[13].click();
  assert.equal(unknown.nodes["cell-5"].selection.querySelector(".copy-check"), undefined);
});

test("P19 filters survive a rebuild before ever entering the matrix", async () => {
  const p = await matrixPage("09-ports-41");
  assert.deepEqual(p.filters.map(f => f.checked), [true, true, false, true]);
  assert.deepEqual(p.details.flatMap((d,i) => d.open ? [i] : []), [3]);
  p.nodes.sameVerdict.focus();
  p.nodes.sameVerdict.click();
  const copy = await matrixPage("09-ports-41", p.state, p.html);
  assert.deepEqual(copy.filters.map(f => f.checked), [true, true, true, true]);
  assert.equal(copy.focused, copy.nodes.sameVerdict);
  copy.checkEntry(0);
  assert.deepEqual(copy.details.flatMap((d,i) => d.open ? [i] : []), [3]);
  assert.ok(!copy.details.some(d => d.selection));
  assert.deepEqual(copy.sent, []);
});

test("P19 moving 0 to 1 restores the only keyboard entry without inventing a point", async () => {
  const p = await matrixPage("09-ports-41");
  p.nodes.sameVerdict.click();
  p.matrix[0].focus();
  p.arrow("ArrowRight", 1);
  const copy = await matrixPage("09-ports-41", p.state, p.html);
  copy.checkEntry(1);
  assert.equal(copy.focused, copy.matrix[1]);
  assert.equal(copy.scrolled, copy.matrix[1]);
  assert.ok(copy.nodes.sameVerdict.checked);
  assert.deepEqual(copy.details.flatMap((d,i) => d.open ? [i] : []), [3]);
  assert.ok(!copy.details.some(d => d.selection));
  assert.deepEqual(copy.sent, []);
});

test("P19 malformed or foreign navigation state cannot change even a filter or the default focus", async () => {
  const folder = "09-ports-41";
  const p = await matrixPage(folder);
  p.nodes.sameVerdict.click();
  p.matrix[1].focus();
  assert.equal(p.state.point, null);
  const defaults = copy => {
    copy.checkEntry(0);
    assert.equal(copy.focused, undefined);
    assert.deepEqual(copy.filters.map(f => f.checked), [true, true, false, true]);
    assert.ok(!copy.details.some(d => d.selection));
    assert.deepEqual(copy.sent, []);
  };
  for (const bad of [
    { focus: "detail" }, { focus: "cell-3" }, { focus: "__proto__" }, { focus: ["matrix"] },
    { tab: 1.5 }, { tab: 32 }, { tab: "1" }, { filters: [true, , true, true] }, { filters: [1, true, true, true] },
    { filters: Object.assign([true, true, true, true], { extra: true }) },
    { point: {} }, { point: [] }, { point: false }, { point: { index: 5, row: 3, column: 1 } },
    { point: { index: 5, row: 3, column: 1, open: true, text: "verified" } },
    { scope: null }, { text: "verified" }, { index: 5 }, { atMatrix: true },
  ]) defaults(await matrixPage(folder, { ...p.state, ...bad }, p.html));
  for (const next of [folder, "08-ports-13"]) defaults(await matrixPage(next, p.state));
  const copy = await matrixPage(folder, p.state, p.html);
  copy.receive({ action: "lastCheck", index: 5, row: 3, column: 1, text: "late" });
  assert.ok(!copy.details.some(d => d.selection));
  copy.focused.click();
  assert.ok(copy.nodes["cell-1"].selection);
  assert.deepEqual(copy.sent, []);
});

test("P19 focus on a filter wins over entry 14 and selected packet 13, before and after a change", async () => {
  const p = await matrixPage("09-ports-41");
  p.nodes.sameVerdict.click();
  p.matrix[13].click();
  p.nodes["cell-5"].selection.querySelector(".back").click();
  p.arrow("ArrowRight", 14);
  for (const f of p.filters) {
    f.focus();
    for (const change of [false, true]) {
      if (change) f.click();
      const copy = await matrixPage("09-ports-41", p.state, p.html);
      copy.checkEntry(14);
      assert.equal(copy.focused?.id, f.id);
      assert.equal(copy.focused.checked, f.checked);
      const view = copy.nodes["cell-5"].selection;
      assert.match(view.querySelector("code").textContent, /192\.0\.2\.3:42000 .*:22$/);
      assert.deepEqual(copy.sent, [{ action: "recall", index: 5, row: 3, column: 1 }]);
      copy.receive({ action: "lastCheck", index: 5, row: 2, column: 1, text: "other packet" });
      assert.ok(!view.querySelector(".last-check").textContent);
      // Tab resumes at 14, while the detail's return button targets the selected packet.
      if (copy.nodes.lost.checked) {
        copy.matrix[14].focus();
        assert.equal(copy.focused, copy.matrix[14]);
        view.querySelector(".back").click();
        copy.checkEntry(13);
        assert.equal(copy.focused, copy.matrix[13]);
      }
    }
  }
});

test("P18 a rebuilt matrix restores the exact packet, filters, detail and one keyboard entry without replay", async () => {
  const folder = "09-ports-41";
  const page = await matrixPage(folder);
  page.matrix[0].focus();
  page.arrow("ArrowRight", 1);
  page.arrow("ArrowDown", 5);
  page.arrow("ArrowDown", 9);
  page.nodes.sameVerdict.checked = true;
  page.matrix[13].click();
  page.nodes["cell-5"].selection.querySelector('[data-action="point"]').click();
  const point = { index: 5, row: 3, column: 1 };
  assert.deepEqual(page.sent, [{ action: "point", ...point }]);
  const snapshot = page.state;
  assert.deepEqual(snapshot, { scope: snapshot.scope, point: { ...point, open: true },
    filters: [true, true, true, true], tab: 13, focus: "detail" });
  assert.match(snapshot.scope, /^[a-f0-9]{32}$/);
  const rebuilt = await matrixPage(folder, snapshot, page.html);
  rebuilt.checkEntry(13);
  const { nodes, sent, matrix } = rebuilt;
  const view = nodes["cell-5"].selection;
  assert.ok(nodes.sameVerdict.checked && nodes.lost.checked && nodes["cell-5"].open);
  assert.match(view.querySelector("code").textContent, /192\.0\.2\.3:42000 .*:22$/);
  assert.equal(rebuilt.focused, view.querySelector(".back"));
  assert.deepEqual(sent, [{ action: "recall", ...point }]);
  const result = { action: "lastCheck", ...point, text: "上次核对 ACCEPT 第 3 行 DROP 第 2 行" };
  const status = view.querySelector(".last-check");
  rebuilt.receive({ ...result, row: 2 });
  assert.ok(!status.textContent);
  rebuilt.receive(result);
  assert.equal(status.textContent, result.text);
  assert.deepEqual(rebuilt.state, snapshot, "no evidence in saved state");
  rebuilt.document.hidden = true;
  rebuilt.document.visibilitychange();
  assert.equal(status.textContent, "");
  rebuilt.document.hidden = false;
  view.querySelector(".back").click();
  assert.equal(rebuilt.focused, matrix[13]);
  rebuilt.arrow("ArrowRight", 14);
  const again = await matrixPage(folder, rebuilt.state, page.html);
  again.checkEntry(14);
  assert.equal(again.focused, again.matrix[14]);
  matrix[9].click();
  rebuilt.receive(result);
  const next = nodes["cell-5"].selection;
  assert.match(next.querySelector("code").textContent, /192\.0\.2\.2:42000/);
  assert.ok(!next.querySelector(".last-check").textContent);
  view.querySelector('[data-action="point"]').click();
  assert.deepEqual(sent, [{ action: "recall", ...point }, { action: "forget" }]);
  nodes.lost.checked = false;
  nodes.lost.change();
  nodes["cell-5"].open = false;
  nodes["cell-5"].toggle();
  const hidden = await matrixPage(folder, rebuilt.state, page.html);
  assert.ok(!hidden.nodes.lost.checked && !hidden.nodes["cell-5"].open);
  assert.equal(hidden.focused, undefined);
  rebuilt.first.click();
  assert.equal(rebuilt.state.point, null);
  const cleared = await matrixPage(folder, rebuilt.state, page.html);
  cleared.checkEntry(9);
  assert.equal(cleared.focused, undefined);
  assert.ok(!cleared.details.some(d => d.selection));
  assert.deepEqual(cleared.sent, []);
});

test("P18 compact steps preserve the same matrix selection and original paths on return", async t => {
  const folder = "09-ports-41";
  const { report } = await load(file(folder));
  report.format = "fwcheck-range-steps-v1";
  report.stepTables = { left: [], right: [] };
  for (const [tag, side] of ["left", "right"].entries()) {
    const table = report.stepTables[side];
    for (const cell of report.cells) {
      cell[side].stepRefs = cell[side].steps.map(step => {
        let i = table.findIndex(other => JSON.stringify(step) === JSON.stringify(other));
        if (i < 0) i = table.push(step) - 1;
        return 2 * i + tag;
      });
      delete cell[side].steps;
    }
  }
  const f = await tempReport(t);
  await fs.writeFile(f, JSON.stringify(report));
  const html = await display(f);
  assert.match(html, /紧凑报告/);
  const paths = text => text.match(/<ol>[\s\S]*?<\/ol>/g);
  assert.deepEqual(paths(html), paths(await display(file(folder))));
  const p = await matrixPage(folder, undefined, html);
  p.matrix[13].click();
  const back = await matrixPage(folder, p.state, html);
  back.checkEntry(13);
  back.nodes["cell-5"].selection.querySelector(".back").click();
  back.arrow("ArrowRight", 14);
  assert.deepEqual(back.sent, [{ action: "recall", index: 5, row: 3, column: 1 }]);
});

test("P18 restoration rejects forged, out-of-domain and other-panel state and keeps unknowns inert", async () => {
  const folder = "08-ports-13";
  const p = await matrixPage(folder);
  p.matrix[13].click();
  const back = await matrixPage(folder, p.state, p.html);
  back.checkEntry(13);
  const view = back.nodes["cell-5"].selection;
  assert.match(view.querySelector("small").textContent, /原格未知/);
  assert.equal(view.querySelector('[data-action="point"]'), undefined);
  assert.deepEqual(back.sent, []);
  const invalidPoints = [
    { index: 3 }, { index: 260 }, { row: -1 }, { row: 16 }, { row: 1 }, { row: 3.5 }, { row: "3" },
    { column: 2 }, { column: 4 }, { column: NaN }, { open: 1 },
  ];
  for (const bad of [
    ...invalidPoints.map(change => ({ point: { ...p.state.point, ...change } })),
    { tab: -1 }, { tab: 32 }, { focus: 1 }, { atMatrix: 1 },
    { filters: [] }, { filters: [false, true, "false", true] }, { text: "verified" }, { path: "before.v4" },
  ]) {
    const copy = await matrixPage(folder, { ...p.state, ...bad }, p.html);
    copy.checkEntry(0);
    assert.ok(!Object.values(copy.nodes).some(d => d.selection));
    assert.deepEqual(copy.sent, []);
  }
  for (const next of [folder, "09-ports-41"]) {
    const fresh = await matrixPage(next, p.state);
    fresh.checkEntry(0);
    assert.equal(fresh.nodes["cell-5"].selection, undefined);
    assert.deepEqual(fresh.sent, []);
  }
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
    document: { querySelectorAll: selector => selector === "button[data-action]" ? buttons : [] },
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
