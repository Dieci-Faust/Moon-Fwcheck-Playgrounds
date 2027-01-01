"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { Worker } = require("node:worker_threads");

const fixtures = path.join(__dirname, "fixtures");
const sha = raw => createHash("sha256").update(raw).digest("hex");
const accept = { line: 2, start: 0, end: 2 };
const drop = { line: 1, start: 0, end: 6 };

async function send(workerData) {
  const worker = new Worker(path.join(__dirname, "../dist/worker.mjs"), { workerData, execArgv: [] });
  try {
    const [result] = await once(worker, "message", { signal: AbortSignal.timeout(15000) });
    return result;
  } finally {
    await worker.terminate();
  }
}

async function point(folder, index, row, column) {
  const dir = path.join(fixtures, "m18", folder);
  const rangeReport = path.join(dir, "report.json");
  const raw = await fs.readFile(rangeReport);
  const ext = JSON.parse(raw).model.family === "ipv6" ? ".v6" : ".v4";
  const rule = name => fs.readFile(path.join(dir, name + ext), "utf8");
  return { action: "point", rangeReport, fingerprint: sha(raw), index, row, column,
    before: await rule("before"), after: await rule("after") };
}

async function reject(request, reason = /\S/) {
  const result = await send(request);
  assert.deepEqual(Object.keys(result), ["error"]);
  assert.match(result.error, reason);
}

function expected(cell, query, left, right) {
  const traces = structuredClone({ left: cell.left, right: cell.right });
  for (const trace of Object.values(traces)) {
    trace.packet.sourceIp = query.src;
    trace.packet.destinationPort = query.dport;
  }
  return { left, right, query, traces };
}

function preview({ rangeReport, fingerprint, index, row, column }) {
  return { action: "pointPreview", rangeReport, fingerprint, index, row, column };
}

test("P21 preview separates all 46 known and 50 unknown points across the three budgets", async () => {
  const { rangePointPreview } = await import("../dist/engine.mjs");
  for (const [folder, complete, count] of [["07-ports-12", 3, 6], ["08-ports-13", 4, 8], ["09-ports-41", 12, 32]]) {
    const raw = await fs.readFile(path.join(fixtures, "m18", folder, "report.json"), "utf8");
    let known = 0;
    for (let row = 0; row < 8; row++) {
      for (let column = 0; column < 4; column++) {
        const start = row < 2 ? 0 : row < 4 ? 2 : 4;
        const index = 2 * start + column;
        const packet = n => ({ src: "192.0.2." + n, dst: "198.51.100.20", proto: "tcp", sport: 42000, dport: 21 + column });
        const result = JSON.parse(rangePointPreview(raw, index, row, column));
        if (index < complete) {
          assert.deepEqual(result, { query: packet(row), representative: packet(start) });
          known++;
        } else {
          assert.deepEqual(Object.keys(result), ["error"]);
          assert.match(result.error, /未知/);
        }
      }
    }
    assert.equal(known, count);
  }
});

test("P21 worker locates the exact point and representative without exposing evidence or interface names", async () => {
  const request = preview(await point("09-ports-41", 5, 3, 1));
  const query = { src: "192.0.2.3", dst: "198.51.100.20", proto: "tcp", sport: 42000, dport: 22 };
  const representative = { ...query, src: "192.0.2.2" };
  assert.deepEqual(await send(request), { query, representative });
  assert.deepEqual(await send({ ...request, row: 2 }), { query: representative, representative });
  for (const bad of [
    { index: 3 }, { row: 8 }, { column: 4 }, { row: "3" }, { column: 1.1 }, { index: 2 ** 32 + 5 },
    { fingerprint: "0".repeat(64) }, { fingerprint: undefined }, { before: "" }, { query }, { verdict: "ACCEPT" },
  ]) await reject({ ...request, ...bad });
  await reject(preview(await point("07-ports-12", 3, 1, 3)), /未知/);
  await reject(preview(await point("08-ports-13", 5, 3, 1)), /未知/);
  await reject(preview(await point("10-ssh", 0, 0, 0)), /矩阵/);
  for (const file of ["related.json", "related-compact.json"]) {
    const rangeReport = path.join(fixtures, "m19", file);
    await reject({ ...request, rangeReport, fingerprint: sha(await fs.readFile(rangeReport)), index: 0, row: 0 },
      /ctstate|固定连接状态/);
  }
});

test("point replay checks .3:22 itself, preserves the .2 representative and distinguishes .2:24", async () => {
  const request = await point("09-ports-41", 5, 3, 1);
  const { cells } = JSON.parse(await fs.readFile(request.rangeReport));
  const query = { src: "192.0.2.3", dst: "198.51.100.20", proto: "tcp", sport: 42000, dport: 22,
    chain: "INPUT", inIface: "eth1", maxSteps: 10000 };
  assert.deepEqual(await send(request), expected(cells[5], query, accept, drop));
  const { rangeReport, fingerprint, index } = request;
  assert.deepEqual(await send({ rangeReport, fingerprint, index, action: "copy" }),
    { family: "ipv4", packets: [{ ...query, src: "192.0.2.2" }] });
  assert.deepEqual(await send({ ...request, index: 7, row: 2, column: 3 }),
    expected(cells[7], { ...query, src: "192.0.2.2", dport: 24 }, drop, drop));
});

test("P18 IPv6 aliases explain strict replay rejection without hiding other differences", async t => {
  const request = await point("02-input", 0, 0, 2);
  const doc = JSON.parse(await fs.readFile(request.rangeReport));
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "point-alias-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const rangeReport = path.join(dir, "alias.json");
  for (const [side, field, spelling] of [
    ["left", "sourceIp", "2001:db8:1::10"], ["right", "destinationIp", "2001:db8:2::53"],
  ]) {
    const edit = structuredClone(doc);
    edit.cells[0][side].packet[field] = spelling;
    const raw = JSON.stringify(edit);
    await fs.writeFile(rangeReport, raw);
    const alias = { ...request, rangeReport, fingerprint: sha(raw) };
    assert.ok((await send({ rangeReport })).projection.matrix);
    await reject(alias, /代表包.*IPv6 地址数值相同.*写法不同.*完整追踪/);
    const key = side === "left" ? "before" : "after";
    const other = await send({ ...alias, [key]: request[key].replace("INPUT DROP", "INPUT ACCEPT") });
    assert.match(other.error, /不符/);
    assert.doesNotMatch(other.error, /数值相同/);
  }
});

test("IPv6 UDP port 54 in a single 52–54 cell replays in full and compact format", async t => {
  const request = await point("02-input", 0, 0, 2);
  const report = JSON.parse(await fs.readFile(request.rangeReport));
  const [cell] = report.cells;
  const query = { src: "2001:db8:1:0:0:0:0:10", dst: "2001:db8:2:0:0:0:0:53", proto: "udp",
    sport: 42000, dport: 54, chain: "INPUT", inIface: "lan0", maxSteps: 2 };
  assert.equal(cell.left.packet.destinationPort, 52);
  const result = expected(cell, query, drop, drop);
  assert.deepEqual(await send(request), result);

  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "point-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const rangeReport = path.join(dir, "compact.json");
  report.format = "fwcheck-range-steps-v1";
  report.stepTables = { left: cell.left.steps, right: cell.right.steps };
  for (const [tag, side] of ["left", "right"].entries()) {
    delete cell[side].steps;
    cell[side].stepRefs = [tag, tag + 2];
  }
  const raw = JSON.stringify(report);
  await fs.writeFile(rangeReport, raw);
  await reject({ ...request, rangeReport }); // Equivalent content, wrong fingerprint.
  const compact = { ...request, rangeReport, fingerprint: sha(raw) };
  const { src, dst, sport, proto, dport } = query;
  assert.deepEqual(await send(preview(compact)),
    { query: { src, dst, sport, proto, dport }, representative: { src, dst, sport, proto, dport: 52 } });
  assert.deepEqual(await send(compact), result);
  await fs.appendFile(rangeReport, "\n");
  await reject(compact);
  // A complete trace alone is insufficient when the source port also varies.
  const extraAxis = JSON.parse(raw);
  extraAxis.region.sport[1] = extraAxis.cells[0].region.sport[1] = 42001;
  const multi = JSON.stringify(extraAxis);
  await fs.writeFile(rangeReport, multi);
  assert.equal((await send({ rangeReport })).projection.matrix, null);
  await reject({ ...compact, fingerprint: sha(multi) });
  cell.left.stepRefs[0] = 1;
  const invalid = JSON.stringify(report);
  await fs.writeFile(rangeReport, invalid);
  await reject({ ...compact, fingerprint: sha(invalid) });
});

test("point actions reject wrong coordinates, a different report and reversed rules", async () => {
  const request = await point("09-ports-41", 5, 3, 1);
  for (const bad of [
    { row: 8 }, { row: -1 }, { column: 4 }, { column: 1.5 }, { row: "3" }, { column: undefined },
    { index: 2 ** 32 + 5 }, { row: 2 ** 32 + 3 }, { column: NaN },
    { src: "192.0.2.2" }, { action: "locate" }, { action: "copy" },
    { index: 7 }, { row: 4 }, { column: 2 }, { before: request.after, after: request.before },
  ]) await reject({ ...request, ...bad });
  const partial = await point("08-ports-13", 3, 1, 3);
  await reject({ ...partial, fingerprint: request.fingerprint }); // Cell 3 is complete in both.
  await reject(await point("10-ssh", 0, 0, 0)); // No matrix.
});

test("unknown and fixed-state coordinates cannot fall back to stateless replay", async () => {
  await reject(await point("07-ports-12", 3, 1, 3), /未知/);
  await reject(await point("08-ports-13", 5, 3, 1), /未知/);
  const dir = path.join(fixtures, "m19");
  const rule = side => fs.readFile(path.join(dir, "examples/compare/ufw-" + side + ".v4"), "utf8");
  for (const file of ["related.json", "related-compact.json"]) {
    const rangeReport = path.join(dir, file);
    await reject({ action: "point", rangeReport, fingerprint: sha(await fs.readFile(rangeReport)),
      index: 0, row: 0, column: 1, before: await rule("before"), after: await rule("after") }, /ctstate|固定连接状态/);
  }
});

test("both packets must agree even when only one of the two would match the archived paths", async () => {
  const { rangePointReplay, rangeReplay } = await import("../dist/engine.mjs");
  const { rangeReport, before, after } = await point("09-ports-41", 5, 3, 1);
  const report = JSON.parse(await fs.readFile(rangeReport));
  report.budget.maxSteps = 2;
  const raw = JSON.stringify(report);
  const only = n => before.replace("-i eth+", "-i eth+ -s 192.0.2." + n + "/32");
  const replay = (left, right, row) => JSON.parse(rangePointReplay(raw, 5, row, 1, left, right));
  const insert = rule => only(2).replace("COMMIT", "-A INPUT " + rule + "\r\nCOMMIT");
  // .2 still stops on line 3. Each variation affects only the selected .3
  // within this cell. The first one even keeps ACCEPT but takes a new path.
  for (const [left, right] of [
    [insert("-j ACCEPT"), after],
    [only(2), after],
    [insert("-m conntrack --ctstate RELATED -j ACCEPT"), after],
    [insert("-p udp -j ACCEPT"), after], // no budget left for the default
    [before, after.replace("192.0.2.2/31", "192.0.2.2/32")],
  ]) {
    assert.deepEqual(JSON.parse(rangeReplay(raw, 5, left, right)), { left: accept, right: drop });
    const result = replay(left, right, 3);
    assert.deepEqual(Object.keys(result), ["error"]);
    assert.match(result.error, left === before ? /右侧.*所选包/ : /左侧.*所选包/);
  }
  // A matching selected packet cannot excuse a changed representative.
  assert.match(replay(only(3), after, 3).error, /左侧.*代表包/);
});
