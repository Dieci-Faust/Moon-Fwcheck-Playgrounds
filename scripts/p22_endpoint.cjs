"use strict";

// Internal driver for check_p22.py, after it verifies and extracts one pinned VSIX.
// Each invocation gets fresh documents, command handlers, page and in-memory writes.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { once } = require("node:events");
const fs = require("node:fs");
const { registerHooks } = require("node:module");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { Worker } = require("node:worker_threads");

const role = process.argv[2];
assert.ok(role === "send" || role === "receive");
const sender = role === "send";
const root = process.cwd();
const dist = path.join(root, "extension/dist");
const kits = path.join(root, "moon-fwcheck-range");
const folders = ["07-ports-12", "08-ports-13", "09-ports-41"];
const uri = fsPath => ({ scheme: "file", fsPath });
const noop = () => ({ dispose() {} });
const commands = {};
const edits = new Set();
let page, save, state;
const writes = [];
const evidence = { role, root, node: process.version, pid: process.pid, counts: [], points: [], controls: [], observations: {} };
const external = "c5b506538971855f68cdcc709db4cbd28ebb0a7a40654fdfd60d9bb04f7b2e13"; // 09 + one LF
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const request = { action: "receive", request: "a".repeat(32) };

// Stub only the editor boundary. No clipboard read method. Only the sender may write.
module.exports = {
  __esModule: true, Uri: { file: uri }, FileType: { File: 1 }, FileSystemError: class {},
  RelativePattern: class {}, Selection: class { constructor(...args) { this.range = args; } },
  ViewColumn: { One: 1, Two: 2 }, TextEditorRevealType: {}, TreeItem: class {},
  env: { clipboard: { async writeText(value) { writes.push(value); } } },
  commands: {
    registerCommand(name, fn) { commands[name] = fn; return noop(); }, async executeCommand() {},
  },
  workspace: {
    textDocuments: [],
    fs: {
      stat: u => ({ type: 1, size: fs.statSync(u.fsPath).size }),
      readFile: u => fs.readFileSync(u.fsPath),
    },
    async openTextDocument(u) {
      const text = fs.readFileSync(u.fsPath, "utf8"), lines = text.split(/\r?\n/);
      return { uri: u, version: 1, isDirty: false, isClosed: false, getText: () => text,
        lineCount: lines.length, lineAt: i => ({ text: lines[i] }) };
    },
    createFileSystemWatcher: () => ({ ...noop(), onDidChange: noop, onDidCreate: noop, onDidDelete: noop }),
    onDidCloseTextDocument: noop,
    onDidChangeTextDocument(fn) { edits.add(fn); return { dispose: () => edits.delete(fn) }; },
    onDidSaveTextDocument(fn) { save = fn; return noop(); },
  },
  window: {
    createWebviewPanel() {
      page = { active: true, visible: true, onDidDispose: noop, onDidChangeViewState: noop, dispose() {},
        webview: {
          onDidReceiveMessage(fn) { page.click = fn; return noop(); },
          async postMessage(m) {
            state.posts.push(m);
            if (m.action === "restorePoint") {
              const { index, row, column, token } = m;
              if (state.late) await page.click({ action: "forget" });
              await page.click({ action: "restored", index, row, column, token });
            }
            return true;
          },
        },
      };
      return page;
    },
    showInputBox({ title }) {
      state.inputs.push(title);
      return title.includes("定位码") ? state.code : state.trust;
    },
    showOpenDialog({ title }) {
      state.picks.push(title);
      if (state.cancelPicker === state.picks.length) return undefined;
      return [title.startsWith("1/2") ? state.left : state.right];
    },
    showInformationMessage(message, options, ...choices) {
      if (!options?.modal) return state.notices.push(message);
      state.details.push({ message, detail: options.detail, choices });
      return state.confirm ? state.confirm(choices[0]) : choices[0];
    },
    showWarningMessage(message) { state.warnings.push(message); },
    async showTextDocument(doc, options) {
      state.opened.push([options.viewColumn, doc.uri.fsPath]);
      return { document: doc, set selection(s) { state.selections.push(s.range); }, revealRange() {} };
    },
  },
};

const hooks = registerHooks({
  resolve(name, context, next) {
    return name === "vscode" ? { url: pathToFileURL(__filename).href, shortCircuit: true } : next(name, context);
  },
});
const { registerRange } = require(path.join(dist, "range.js"));
const { readRangeReport } = require(path.join(dist, "bundle.js"));
hooks.deregister();

async function worker(data) {
  // Use the packaged reader directly for the many fingerprint-only rechecks.
  if (!data.display && !data.action) return readRangeReport(data.rangeReport, data.fingerprint);
  if (data.action) state.actions.push(data.action);
  const w = new Worker(path.join(dist, "worker.mjs"), { workerData: data, execArgv: [] });
  try {
    const [value] = await once(w, "message", { signal: AbortSignal.timeout(15000) });
    if (value.error) throw Error(value.error);
    if (data.action) state[data.action] = value;
    return value;
  } finally {
    await w.terminate();
  }
}

const context = { subscriptions: [] };
registerRange(context, worker);
function reset(code, options = {}) {
  const folder = path.dirname(state.report.fsPath), ext = state.ext;
  state = { report: state.report, ext, code,
    left: uri(path.join(folder, "before." + ext)), right: uri(path.join(folder, "after." + ext)),
    picks: [], inputs: [], notices: [], details: [], posts: [], warnings: [], actions: [], opened: [], selections: [],
    ...options };
}

async function open(folder, ext = "v4") {
  state = { report: uri(path.join(folder, "report.json")), ext };
  reset();
  assert.ok(await commands["moon-fwcheck.openRangeReport"](state.report), state.warnings.join(" "));
}

function handoff() {
  const { index, row, column, token } = state.posts.findLast(m => m.action === "lastCheck");
  assert.match(token, /^[a-f0-9]{32}$/);
  return { action: "handoff", index, row, column, token };
}

function locator(index, row, column, files = [state.report, state.left, state.right]) {
  // Construct even syntactically valid negative probes independently of the host.
  const hashes = files.map(f => sha(fs.readFileSync(f.fsPath)));
  const digest = sha(["moon-fwcheck-range/v1", ...hashes, ""].join("\n"));
  const head = ["FWP1", index, row, column].join(".");
  return head + "." + createHash("sha256").update(head + "\n" + digest + "\n").digest("base64url");
}

// Build the expected native dialog from the pinned fixture and the requested
// coordinate, independently of the Worker result and the host's formatting.
function expectedDialog(index, row, column) {
  const { region, cells } = JSON.parse(fs.readFileSync(state.report.fsPath));
  const packet = cells[index].left.packet;
  assert.deepEqual(packet, cells[index].right.packet);
  // 07–09 span .0 through .7. The IPv6 control has just one source.
  const source = state.ext === "v4" ? "192.0.2." + row : region.src[0];
  const port = region.dport[0] + column;
  if (sender) return {
    message: `交接格 ${index} · 来源 ${source} · 目的端口 ${port}？仅复制下方定位码，接收方需另行核对原件。`,
    detail: locator(index, row, column), choices: ["复制"],
  };
  const ip = value => state.ext === "v6" ? "[" + value + "]" : value;
  const label = (src, dport) =>
    `${packet.protocol.toUpperCase()} ${ip(src)}:${packet.sourcePort} → ${ip(packet.destinationIp)}:${dport}`;
  return {
    message: "接收这个定位并重新复算？", choices: ["复算并定位"],
    detail: [
      `格 ${index} · 所选包 ${label(source, port)}`,
      `报告代表包 ${label(packet.sourceIp, packet.destinationPort)}`,
      "已匹配本地原件，尚未复算。请与交出者核对所选包。确认后复算两侧并打开所选规则，单包结果不能证明整格。",
    ].join("\n"),
  };
}

function noResult() {
  assert.deepEqual([state.selections, state.opened, state.notices], [[], [], []]);
  assert.ok(!state.posts.some(m => m.action === "lastCheck" && m.token));
}

function checkPoint(index, row, column, first, trust) {
  const packet = n => ({ src: "192.0.2." + n, dst: "198.51.100.20", proto: "tcp", sport: 42000, dport: column + 21 });
  const query = packet(row), representative = packet(first);
  const cell = JSON.parse(fs.readFileSync(state.report.fsPath)).cells[index];
  const traces = { left: cell.left, right: cell.right };
  for (const trace of Object.values(traces)) {
    assert.equal(trace.packet.sourceIp, representative.src);
    trace.packet.sourceIp = query.src;
  }
  const stop = allow => allow ? { line: 2, start: 0, end: 2 } : { line: 1, start: 0, end: 6 };
  const left = stop(column === 1), right = stop(first !== 2 && (column === 1 || column === 3));
  assert.deepEqual(state.point, { traces, left, right, query: { ...query, chain: "INPUT", inIface: "eth1", maxSteps: 10000 } });
  assert.deepEqual(state.selections, [left, right].map(p => [p.line, p.start, p.line, p.end]));
  assert.deepEqual(state.opened, [[1, state.left.fsPath], [2, state.right.fsPath]]);
  assert.deepEqual(state.picks.map(s => s.slice(0, 3)), ["1/2", "2/2"]);
  assert.equal(state.inputs.length, Number(!sender) + Number(Boolean(trust)));
  assert.deepEqual(state.warnings, []);
  assert.deepEqual(state.actions, sender ? ["point"] : ["pointPreview", "point"]);
  assert.ok(state.notices[0].includes("已复算所选包 TCP " + query.src + ":42000 → " + query.dst + ":" + query.dport));
  assert.match(state.notices[0], /未核实整格/);
  assert.deepEqual(state.details, [expectedDialog(index, row, column)]);
  if (!sender) {
    assert.deepEqual(state.pointPreview, { query, representative });
    const restored = state.posts.filter(m => m.action === "restorePoint");
    assert.deepEqual(restored.map(m => [m.index, m.row, m.column]), [[index, row, column]]);
    assert.ok(state.notices[0].includes("报告代表包 TCP " + representative.src + ":42000"));
    assert.ok(!JSON.stringify(state.posts).includes(state.code));
  }
  return { index, row, column, query, representative, selections: state.selections, paths: sha(JSON.stringify(traces)) };
}

async function matrix(codes) {
  for (const [i, folder] of folders.entries()) {
    await open(path.join(kits, folder));
    let known = 0, unknown = 0;
    for (let row = 0; row < 8; row++) {
      const first = row < 2 ? 0 : row < 4 ? 2 : 4;
      for (let column = 0; column < 4; column++) {
        const index = first * 2 + column;
        reset();
        if (index >= [3, 4, 12][i]) {
          state.code = locator(index, row, column);
          if (sender) {
            assert.ok(!await page.click({ action: "point", index, row, column }));
            assert.ok(!await page.click({ action: "handoff", index, row, column, token: "a".repeat(32) }));
          } else {
            assert.equal(await page.click(request), false);
            assert.match(state.warnings[0], /已判组合/);
          }
          noResult();
          assert.deepEqual([state.picks, state.actions, state.details], [[], [], []]);
          unknown++;
          continue;
        }
        const result = await transfer(codes, index, row, column, first);
        evidence.points.push({ folder, ...result });
        known++;
      }
    }
    evidence.counts.push([known, unknown]);
  }
}

async function transfer(codes, index, row, column, first, trust) {
  reset(sender ? undefined : codes.shift(), { trust });
  if (sender) {
    const n = writes.length;
    assert.ok(await page.click({ action: "point", index, row, column }), state.warnings.join(" "));
    assert.ok(await page.click(handoff()));
    assert.equal(writes.length, n + 1);
    assert.equal(state.details[0].detail, writes.at(-1));
  } else {
    assert.ok(await page.click(request), state.warnings.join(" "));
  }
  return checkPoint(index, row, column, first, trust);
}

function variant(name, change) {
  const folder = path.join(root, name);
  fs.mkdirSync(folder);
  for (const file of ["report.json", "before.v4", "after.v4"]) {
    const raw = fs.readFileSync(path.join(kits, folders[2], file));
    fs.writeFileSync(path.join(folder, file), change(file, raw));
  }
  return folder;
}

async function sendingControls() {
  reset();
  const point = { action: "point", index: 5, row: 3, column: 1 };
  assert.ok(await page.click(point));
  const previous = handoff(), n = writes.length;
  const dialog = expectedDialog(5, 3, 1);
  const notices = state.notices.slice();
  state.confirm = () => undefined;
  assert.equal(await page.click(previous), false);
  assert.deepEqual(state.details, [dialog]);
  assert.deepEqual(state.notices, notices);
  assert.equal(writes.length, n);
  state.confirm = async choice => {
    assert.ok(await page.click({ ...point, row: 2 }));
    return choice;
  };
  assert.equal(await page.click(previous), false);
  assert.equal(await page.click(previous), false);
  assert.equal(handoff().row, 2);
  assert.deepEqual(state.details, [dialog, dialog]);
  assert.equal(writes.length, n);
  evidence.controls.push("cancel export", "same cell reselection");

  reset();
  assert.ok(await page.click(point));
  const stale = handoff();
  const old = page;
  await open(path.join(kits, folders[2]));
  assert.ok(!await old.click(stale));
  assert.ok(!await page.click(stale));
  assert.equal(writes.length, n);
  evidence.controls.push("stale export across reopen");
}

async function refuse(name, code, options = {}, warning, preview) {
  reset(code, options);
  assert.equal(await page.click(request), false, name);
  noResult();
  assert.deepEqual(state.actions, preview ? ["pointPreview"] : [], name);
  assert.deepEqual(state.details, preview ? [preview] : [], name);
  assert.equal(state.posts.filter(m => m.action === "restorePoint").length, Number(!!options.late), name);
  if (warning) assert.match(state.warnings[0], warning, name);
  if (options.cancelPicker) assert.equal(state.picks.length, options.cancelPicker, name);
  evidence.controls.push(name);
}

async function receivingControls(wire, changed) {
  const selected = wire[14 + 13], representative = wire[14 + 9];
  const preview = expectedDialog(5, 3, 1);
  assert.notEqual(selected, representative);
  await refuse("cancel input", undefined);
  assert.deepEqual([state.inputs.length, state.picks.length], [1, 0]);
  for (const cancelPicker of [1, 2]) await refuse("cancel picker " + cancelPicker, selected, { cancelPicker });
  await refuse("invalid cell", locator(6, 3, 1), {}, /已判组合/);
  await refuse("same cell, stale tag", selected.replace(".3.", ".2."), {}, /定位码与本地/);
  await refuse("whole valid alternate, cancel", representative, { confirm: () => undefined }, undefined, expectedDialog(5, 2, 1));
  evidence.observations.cancelAlternate = state.details[0].detail;
  await refuse("cancel preview", selected, { confirm: () => undefined }, undefined, preview);
  evidence.observations.cancelSelected = state.details[0].detail;
  await refuse("late acknowledgement", selected, { late: true }, undefined, preview);
  const reversed = { left: state.right, right: state.left };
  const wrong = locator(5, 3, 1, [state.report, reversed.left, reversed.right]);
  await refuse("reversed pair", selected, reversed, /摘要不符/);
  await refuse("reversed pair with new code", wrong, reversed, /摘要不符/);
  await refuse("reversed pair, same DROP paths", wire[14 + 15], reversed, /摘要不符/);
  await open(path.join(kits, folders[1]));
  await refuse("07 code at completed 08 point", wire[0], {}, /定位码与本地/);
  await open(changed);
  await refuse("same JSON, old binding", wire.at(-1), { trust: "4aa811c0602d830d48183e2ece885ff7387bdb0c4c4dca9655ba2762b025d60e" }, /摘要不符/);
  await refuse("same JSON, old code", selected, { trust: external }, /定位码与本地/);
  await refuse("no trusted digest", wire.at(-1));
  assert.deepEqual([state.inputs.length, state.picks.length], [2, 0]);
  await refuse("code tag as trust", wire.at(-1), {
    trust: Buffer.from(wire.at(-1).split(".").at(-1), "base64url").toString("hex"),
  }, /摘要不符/);

  for (const side of ["before", "after"]) {
    const lf = variant(side + "-LF", (file, raw) =>
      file === side + ".v4" ? Buffer.from(raw.toString().replaceAll("\r\n", "\n")) : raw);
    await open(lf);
    const other = locator(5, 3, 1);
    assert.notEqual(selected, other);
    await refuse(side + " LF with matching code", other, {}, /摘要不符/);
  }
  for (const file of ["report.json", "before.v4", "after.v4"]) {
    const folder = variant("late-" + file, (_, raw) => raw);
    await open(folder);
    await refuse("late " + file, selected, { confirm(choice) {
      fs.appendFileSync(path.join(folder, file), " ");
      return choice;
    } }, undefined, preview);
  }

  await open(path.join(kits, folders[2]));
  const other = { uri: uri(path.join(root, "other.txt")) };
  fs.writeFileSync(other.uri.fsPath, "unrelated\n");
  for (const event of ["edit", "save"]) {
    await refuse("other file " + event, selected, { confirm(choice) {
      if (event === "edit") for (const fn of edits) fn({ document: other, contentChanges: [{}] });
      else save(other);
      return choice;
    } }, undefined, preview);
    assert.deepEqual(state.warnings, []);
    assert.ok(state.posts.some(m => m.action === "receiveDone"));
    evidence.observations[event] = { notices: state.notices, warnings: state.warnings, selections: state.selections };
  }
  reset(selected);
  assert.ok(await page.click(request));
  checkPoint(5, 3, 1, 2);
  evidence.controls.push("retry after unrelated edit");

  await open(path.join(kits, "05-budget-7"), "v6");
  reset(locator(1, 0, 1));
  assert.ok(await page.click(request), state.warnings.join(" "));
  assert.deepEqual(state.details, [expectedDialog(1, 0, 1)]);
  const text = state.notices.at(-1);
  assert.match(text, /第 7 行.*第 4 行/);
  const addresses = Array.from(text.matchAll(/\[([0-9a-f:]+)\]/g), m => m[1]);
  assert.deepEqual(addresses, ["2001:db8:1:0:0:0:0:10", "2001:db8:2:0:0:0:0:53", "2001:db8:1::10", "2001:db8:2::53"]);
  evidence.observations.ipv6 = text;
}

async function main() {
  const wire = sender ? [] : fs.readFileSync(0, "ascii").trimEnd().split("\n");
  const codes = wire.slice();
  await matrix(codes);
  if (sender) await sendingControls();
  const changed = variant("external", (file, raw) =>
    file === "report.json" ? Buffer.concat([raw, Buffer.from("\n")]) : raw);
  if (!sender) await receivingControls(wire, changed);
  await open(changed);
  evidence.external = await transfer(codes, 5, 3, 1, 2, external);
  assert.deepEqual(codes, []);
  assert.equal(writes.length, sender ? 47 : 0);
  if (sender) fs.writeFileSync("codes.txt", writes.join("\n") + "\n", { flag: "wx" });
  console.log(JSON.stringify(evidence, null, 2));
}

main().finally(() => context.subscriptions.forEach(item => item.dispose())).catch(error => {
  console.error(error, state?.warnings);
  process.exitCode = 1;
});
