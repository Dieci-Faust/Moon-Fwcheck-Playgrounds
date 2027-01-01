"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const { registerHooks } = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
const { loadBundle } = require("../dist/bundle.js");

// Stand in for VS Code only during module loading. Commands run the built
// controllers against real files. Inject events at a known await boundary.
const file = fsPath => ({ scheme: "file", fsPath });
const command = {};
function watcher(subscribe = () => {}) {
  const disposable = { dispose() {} };
  return {
    ...disposable, onDidChange(fn) { subscribe(fn); return disposable; },
    onDidCreate: () => disposable, onDidDelete: () => disposable,
  };
}
const workspace = {
  textDocuments: [],
  createFileSystemWatcher: () => watcher(),
  fs: {
    stat: async uri => ({ type: 1, size: (await fs.stat(uri.fsPath)).size }),
    readFile: uri => fs.readFile(uri.fsPath),
  },
  onDidChangeTextDocument() {}, onDidCloseTextDocument() { return { dispose() {} }; }, onDidSaveTextDocument() {},
  async openTextDocument(uri) {
    const text = await fs.readFile(uri.fsPath, "utf8");
    const lines = text.split(/\r?\n/);
    return { uri, isDirty: false, isClosed: false, getText: () => text,
      lineCount: lines.length, lineAt: i => ({ text: lines[i] }) };
  },
};
const window = {
  createTreeView: () => ({}), withProgress: (_, run) => run(), showWarningMessage() {}, showTextDocument() {},
  showInformationMessage() {}, showInputBox() {}, showOpenDialog() {}, showQuickPick() {},
};
const clipboard = { async writeText() {} };
module.exports = {
  __esModule: true, workspace, window, env: { clipboard }, Uri: { file }, FileType: { File: 1 }, FileSystemError: class {},
  EventEmitter: class { fire() {} }, RelativePattern: class {}, Selection: class {},
  TreeItem: class { constructor(label) { this.label = label; } },
  ThemeIcon: class { constructor(id) { this.id = id; } },
  TreeItemCollapsibleState: { Collapsed: 1, Expanded: 2 },
  ProgressLocation: {}, ViewColumn: { One: 1, Two: 2 }, TextEditorRevealType: {},
  commands: {
    registerCommand(name, fn) { command[name.slice("moon-fwcheck.".length)] = fn; },
    async executeCommand() {},
  },
};
const hooks = registerHooks({
  resolve(name, context, next) {
    return name === "vscode" ? { url: pathToFileURL(__filename).href, shortCircuit: true } : next(name, context);
  },
});
const input = require("../dist/input.js");
const { registerPreview } = require("../dist/preview.js");
const { registerReplay } = require("../dist/replay.js");
const { registerRange } = require("../dist/range.js");
hooks.deregister();

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "state # "));
  let close;
  t.after(() => close?.());
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const at = name => file(path.join(dir, name));
  const before = "-A INPUT -j DROP", after = "-A INPUT -j ACCEPT";
  const packets = '[{"src":"192.0.2.10","dst":"198.51.100.20","proto":"tcp","sport":42000,"dport":443}]';
  const { preview } = await import("../dist/engine.mjs");
  const compare = data => JSON.parse(preview(data.before, data.after, data.packets, "ipv4"));
  const files = { "before.v4": before, "after.v4": after, "packets.json": packets };
  for (const [name, text] of Object.entries(files)) await fs.writeFile(at(name).fsPath, text);
  function openPreview(run = compare) {
    const query = registerPreview({ subscriptions: [] }, async data => run(data), () => undefined);
    close = command.closePreview;
    return query;
  }
  return { at, files, compare, openPreview };
}

test("partially registered watchers are released if a subscription fails", t => {
  let live = 0;
  function acquire() {
    live++;
    return { dispose() { live--; } };
  }
  t.mock.method(workspace, "createFileSystemWatcher", () => ({
    ...acquire(), onDidChange: acquire, onDidCreate: acquire,
    onDidDelete() { throw new Error("subscription failed"); },
  }));
  const uri = file(path.join(os.tmpdir(), "input.v4"));
  assert.throws(() => input.watchInputs([{ uri, resolved: uri }], () => {}), /subscription failed/);
  assert.equal(live, 0);
});

test("only the current range report can publish, including during the final fingerprint check", async t => {
  const { at } = await fixture(t);
  const report = at("packets.json");
  let changed;
  const panels = [];
  const listener = () => ({ dispose() {} });
  t.mock.method(workspace, "createFileSystemWatcher", () => watcher(fn => { changed = fn; }));
  t.mock.method(workspace, "onDidChangeTextDocument", listener);
  t.mock.method(workspace, "onDidSaveTextDocument", listener);
  window.createWebviewPanel = (_type, _title, _column, options) => {
    const panel = { options, webview: {}, onDidDispose: listener, onDidChangeViewState: listener, dispose() {} };
    panels.push(panel);
    return panel;
  };
  const context = { subscriptions: [] };
  t.after(() => {
    context.subscriptions.forEach(d => d?.dispose());
    delete window.createWebviewPanel;
  });
  const late = Promise.withResolvers();
  const started = Promise.withResolvers();
  let order = 0, delayed = 0, continuous = 0;
  registerRange(context, async ({ fingerprint }) => {
    if (fingerprint) {
      if (fingerprint === "2") {
        continuous++;
        changed(report);
      }
      if (fingerprint === "3" && ++delayed === 1) changed(report);
      return { verified: true };
    }
    const id = String(++order);
    if (id === "1") {
      started.resolve();
      await late.promise;
    }
    return { fingerprint: id, html: id, projection: { inputError: true } };
  });
  const first = command.openRangeReport(report);
  await started.promise;
  assert.equal(await command.openRangeReport(report), false);
  assert.equal(panels.length, 0, "continued writes must block the view");
  assert.equal(continuous, 3, "the validation loop must be bounded");
  assert.deepEqual(await command.openRangeReport(report), { inputError: true });
  assert.equal(delayed, 2, "a late create event rechecks the same fingerprint once");
  late.resolve();
  assert.equal(await first, false);
  assert.deepEqual(panels.map(p => p.webview.html), ["3"]);
  assert.deepEqual(panels[0].options, { enableScripts: false, enableCommandUris: false, localResourceRoots: [] });
});

async function rangeFixture(t, external = false, ports = false) {
  const { at } = await fixture(t);
  const sample = path.join(__dirname, "fixtures/m18", ports ? "09-ports-41" : "05-budget-7");
  const ext = ports ? "v4" : "v6";
  const [report, left, right] = ["report.json", "before." + ext, "after." + ext].map(at);
  for (const uri of [report, left, right]) {
    await fs.copyFile(path.join(sample, path.basename(uri.fsPath)), uri.fsPath);
  }
  if (external) await fs.appendFile(report.fsPath, "\n");
  const { readRangeReport } = require("../dist/bundle.js");
  const { rangePacket, rangeReplay, rangePointPreview, rangePointReplay, rangeReport } = await import("../dist/engine.mjs");
  const listener = () => ({ dispose() {} });
  const commands = [], writes = [], selections = [], warnings = [];
  const state = { report, left, right, commands, writes, selections, warnings, showing: 0, notices: [], posts: [] };
  state.previews = [];
  t.mock.method(window, "showInformationMessage", (text, options, choice) => {
    if (!options?.modal) return state.notices.push(text);
    state.previews.push(options.detail);
    return state.confirm?.(choice);
  });
  t.mock.method(workspace, "onDidChangeTextDocument", fn => {
    state.edit ??= fn;
    return listener();
  });
  t.mock.method(workspace, "onDidSaveTextDocument", listener);
  t.mock.method(workspace, "createFileSystemWatcher", () => watcher(fn => {
    state.reportEvent ??= fn;
    state.diskChange = fn;
  }));
  t.mock.method(window, "showWarningMessage", text => warnings.push(text));
  t.mock.method(clipboard, "writeText", text => writes.push(text));
  t.mock.method(window, "showQuickPick", choices => choices.at(-1));
  t.mock.method(window, "showTextDocument", async doc => {
    state.showing++;
    return { document: doc, set selection(value) { selections.push(value); }, revealRange() {} };
  });
  window.createWebviewPanel = (_, title, column, options) => {
    assert.deepEqual(options, { enableScripts: !state.readOnly, enableCommandUris: false, localResourceRoots: [] });
    state.panel = { active: true, visible: true, webview: {
      onDidReceiveMessage: fn => { state.click = fn; return listener(); },
      postMessage: message => {
        state.posts.push(structuredClone(message));
        if (message.action === "restorePoint") return state.restore?.(message);
        return true;
      },
    }, onDidDispose: listener, onDidChangeViewState: fn => {
      state.switchTab = visible => {
        state.panel.visible = state.panel.active = visible;
        fn({ webviewPanel: state.panel });
      };
      return listener();
    }, dispose() {} };
    return state.panel;
  };
  const context = { subscriptions: [] };
  t.after(() => {
    for (const item of context.subscriptions) item?.dispose();
    workspace.textDocuments.length = 0;
    delete window.createWebviewPanel;
  });
  registerRange(context, async data => {
    const { raw, fingerprint } = await readRangeReport(data.rangeReport);
    if (data.display) {
      const projection = JSON.parse(rangeReport(raw));
      const { packetLabels } = require("../dist/rangeView.js");
      return { html: "test", projection, family: ports ? "ipv4" : "ipv6",
        labels: packetLabels(JSON.parse(raw), projection), fingerprint };
    }
    assert.equal(data.fingerprint, fingerprint);
    if (!data.action) {
      await state.onVerify?.();
      return { verified: true };
    }
    commands.push(data.action);
    const result = JSON.parse(data.action === "copy" ? rangePacket(raw, data.index)
      : data.action === "pointPreview" ? rangePointPreview(raw, data.index, data.row, data.column)
      : data.action === "point" ? rangePointReplay(raw, data.index, data.row, data.column, data.before, data.after)
      : rangeReplay(raw, data.index, data.before, data.after));
    if (result.error) throw new Error(result.error);
    if (data.action === "point") state.onPoint?.(result);
    return result;
  });
  assert.equal((await command.openRangeReport(report)).counts.lost, ports ? "2" : "1");
  const { fingerprint } = await readRangeReport(report.fsPath);
  state.locate = () => command.locateRangePacket(1, fingerprint, left, right);
  state.point = () => command.locateRangePoint(5, 3, 1, fingerprint, left, right);
  return state;
}

function copyRequest(s) {
  const { token, index, row, column } = s.posts.findLast(m => m.action === "lastCheck");
  assert.match(token, /^[a-f0-9]{32}$/);
  return { action: "copyCheck", index, row, column, token };
}

const receive = { action: "receive", request: "c".repeat(32) };
const handoff = s => ({ ...copyRequest(s), action: "handoff" });

async function receiver(t, external = false) {
  const s = await rangeFixture(t, external, true);
  const sha = bytes => createHash("sha256").update(bytes);
  s.binding = async () => {
    const hashes = await Promise.all([s.report, s.left, s.right].map(async uri =>
      sha(await fs.readFile(uri.fsPath)).digest("hex")));
    return sha(["moon-fwcheck-range/v1", ...hashes, ""].join("\n")).digest("hex");
  };
  s.locator = (binding, index = 5, row = 3, column = 1) => {
    const header = ["FWP1", index, row, column].join(".");
    return header + "." + sha(header + "\n" + binding + "\n").digest("base64url");
  };
  s.code = s.locator(await s.binding());
  s.inputs = [];
  s.picks = [];
  t.mock.method(window, "showInputBox", options => {
    s.inputs.push(options.title);
    return options.title.includes("定位码") ? s.code : s.trust;
  });
  t.mock.method(window, "showOpenDialog", ({ title }) => {
    s.picks.push(title);
    return s.choose ? s.choose(title) : [title.startsWith("1") ? s.left : s.right];
  });
  s.restore = ({ index, row, column, token }) => {
    s.click({ action: "restored", index, row, column, token });
    return true;
  };
  s.confirm = choice => choice;
  return s;
}

test("P21 only the verified selection can emit the exact preview and receipt always replays locally", async t => {
  const s = await receiver(t);
  assert.ok(!await s.click({ action: "handoff", index: 5, row: 3, column: 1, token: "e".repeat(32) }));
  assert.ok(await s.point());
  const request = handoff(s);
  for (const extra of [{ row: 2 }, { index: 6 }, { token: "x" }, { text: s.code }, { path: s.left }]) {
    assert.ok(!await s.click({ ...request, ...extra }));
  }
  assert.deepEqual(s.previews, []);
  s.confirm = () => undefined;
  assert.equal(await s.click(request), false);
  assert.deepEqual(s.writes, []);
  s.confirm = choice => choice;
  assert.ok(await s.click(request));
  assert.deepEqual(s.previews, [s.code, s.code]);
  assert.deepEqual(s.writes, [s.code]);
  assert.match(s.code, /^FWP1\.5\.3\.1\.[a-zA-Z0-9_-]{43}$/);
  assert.ok(!s.code.includes(await s.binding()));
  const old = s.click;
  await command.openRangeReport(s.report);
  for (const extra of [{ text: s.code }, { request: 17 }, { digest: await s.binding() }, { left: s.left }]) {
    assert.ok(!await s.click({ ...receive, ...extra }));
  }
  assert.ok(!await old(receive));
  assert.deepEqual(s.inputs, []);
  assert.ok(await s.click(receive));
  assert.deepEqual(s.commands, ["point", "pointPreview", "point"]);
  assert.equal(s.inputs.length, 1);
  assert.equal(s.picks.length, 2);
  assert.match(s.previews.at(-1), /格 5.*所选包.*\.3:42000 .*:22.*报告代表包.*\.2:42000 .*:22.*尚未复算/s);
  assert.doesNotMatch(s.previews.at(-1), /ACCEPT|DROP|\.v4|eth1/);
  assert.match(s.notices.at(-1), /已复算所选包.*\.3:42000.*ACCEPT 第 3 行.*默认 DROP 第 2 行.*未核实整格.*代表包.*\.2:42000/);
  assert.equal(s.selections.length, 4);
  assert.deepEqual(s.writes, [s.code]);
  assert.ok(!JSON.stringify(s.posts).includes(s.code));
  assert.ok(!await s.click(request));
  assert.ok(await s.click(copyRequest(s)));
  assert.equal(s.writes[1].split("\n").length, 2);
});

test("P21 external reports require independent trust even with a self-consistent locator", async t => {
  const s = await receiver(t, true);
  const digest = await s.binding();
  for (const bad of [undefined, s.code, Buffer.from(s.code.split(".").at(-1), "base64url").toString("hex"), "0".repeat(64)]) {
    s.trust = bad;
    assert.equal(await s.click(receive), false);
  }
  assert.deepEqual(s.commands, []);
  s.trust = digest;
  assert.ok(await s.click(receive));
  assert.ok(await s.click(handoff(s)));
  assert.deepEqual(s.writes, [s.code]);
  await fs.appendFile(s.report.fsPath, " ");
  await command.openRangeReport(s.report);
  s.trust = await s.binding();
  assert.equal(await s.click(receive), false);
  assert.match(s.warnings.at(-1), /定位码与本地/);
  assert.equal(s.selections.length, 2);
});

test("P21 reject wrong version, bounds, same-cell substitution, reordered originals and cancellation", async t => {
  const s = await receiver(t);
  const code = s.code;
  for (const bad of [undefined, code + "\n", " " + code, "X".repeat(20000), code + ".ACCEPT",
    ...["FWP0.5.3.1", "FWP1.05.3.1", "FWP1.6.3.1", "FWP1.5.-1.1", "FWP1.5.8.1",
      "FWP1.5.3.4", "FWP1.260.3.1", "FWP1.5.16.1"].map(v => code.replace("FWP1.5.3.1", v))]) {
    s.code = bad;
    assert.equal(await s.click(receive), false);
  }
  assert.deepEqual(s.picks, []);
  s.code = code.replace(".3.", ".2.");
  assert.equal(await s.click(receive), false);
  s.code = code;
  for (const pair of [[], [s.left], [s.right, s.left]]) {
    s.choose = () => [pair.shift()];
    assert.equal(await s.click(receive), false);
  }
  assert.deepEqual(s.previews, []);
  s.choose = undefined;
  s.confirm = () => undefined;
  assert.equal(await s.click(receive), false);
  assert.deepEqual(s.commands, ["pointPreview"]);
  assert.equal(s.showing, 0);
  assert.deepEqual(s.writes, []);
  assert.ok(!s.posts.some(m => m.token));
  s.readOnly = true;
  await fs.copyFile(path.join(__dirname, "fixtures/m19/related.json"), s.report.fsPath);
  await command.openRangeReport(s.report);
  const n = s.inputs.length;
  assert.ok(!await s.click(receive));
  assert.equal(s.inputs.length, n);
});

for (const race of ["change selection", "reopen", "hide", "replace report", "replace rule", "late ack", "point revoked"]) {
  test("P21 receipt stops at " + race, async t => {
    const s = await receiver(t);
    s.confirm = async choice => {
      if (race === "change selection") await s.click({ action: "forget" });
      if (race === "reopen") await command.openRangeReport(s.report);
      if (race === "hide") { s.switchTab(false); s.switchTab(true); }
      if (race === "replace report") await fs.appendFile(s.report.fsPath, "\n");
      if (race === "replace rule") await fs.appendFile(s.right.fsPath, "\n");
      return choice;
    };
    if (race === "late ack") s.restore = async ({ index, row, column, token }) => {
      await s.click({ action: "restored", index, row: 2, column, token });
      await s.click({ action: "restored", index, row, column, token: "a".repeat(32) });
      await s.click({ action: "forget" });
      await s.click({ action: "restored", index, row, column, token });
      return true;
    };
    if (race === "point revoked") s.onPoint = () => s.click({ action: "forget" });
    assert.equal(await s.click(receive), false);
    assert.equal(s.previews.length, 1);
    assert.deepEqual(s.commands, race === "point revoked" ? ["pointPreview", "point"] : ["pointPreview"]);
    assert.deepEqual([s.notices, s.selections, s.writes], [[], [], []]);
    assert.ok(!s.posts.some(m => m.action === "lastCheck" && m.token));
  });
}

for (const key of ["report", "left", "right"]) {
  test("P21 reject a late disk write before a watcher event for " + key, async t => {
    const s = await receiver(t);
    const scan = input.dirtyAliases;
    let calls = 0;
    t.mock.method(input, "dirtyAliases", async (...args) => {
      const result = await scan(...args);
      if (s.showing === 2 && ++calls === 2) await fs.appendFile(s[key].fsPath, "\n");
      return result;
    });
    assert.equal(await s.click(receive), false);
    assert.ok(calls >= 2);
    assert.deepEqual([s.notices, s.selections, s.writes], [[], [], []]);
  });
}

test("P21 keep rule watchers active through the last asynchronous metadata check", async t => {
  const s = await receiver(t);
  const live = new Set();
  t.mock.method(workspace, "createFileSystemWatcher", () => ({
    ...watcher(),
    onDidChange(fn) {
      live.add(fn);
      return { dispose() { live.delete(fn); } };
    },
  }));
  const metadata = input.sameMetadata;
  let reads = 0, delivered = 0;
  t.mock.method(input, "sameMetadata", async source => {
    const result = await metadata(source);
    if (s.showing === 2 && ++reads === 3) {
      await fs.appendFile(s.left.fsPath, "\n");
      for (const notify of live) { notify(s.left); delivered++; }
    }
    return result;
  });
  assert.equal(await s.click(receive), false);
  assert.ok(delivered > 0);
  assert.equal(live.size, 0);
  assert.deepEqual([s.selections, s.notices], [[], []]);
});

test("P21 a tab switch while opening documents cancels receipt before either editor appears", async t => {
  const s = await receiver(t);
  const open = workspace.openTextDocument;
  t.mock.method(workspace, "openTextDocument", async uri => {
    const doc = await open(uri);
    s.switchTab(false);
    return doc;
  });
  assert.equal(await s.click(receive), false);
  assert.equal(s.showing, 0);
  assert.deepEqual(s.notices, []);
});

for (const stage of ["copy picker", "locate picker", "final copy check"]) {
  test("P21 receipt cancels a pending representative action at the " + stage, async t => {
    const s = await receiver(t);
    const interrupt = async () => {
      assert.equal(await s.click(receive), false);
      assert.match(s.warnings.at(-1), /已取消/);
      assert.deepEqual(s.writes, []);
    };
    if (stage === "final copy check") {
      s.onVerify = async () => {
        if (s.commands.at(-1) !== "copy") return;
        s.onVerify = undefined;
        await interrupt();
      };
      assert.equal(await s.click({ action: "copy", index: 5 }), false);
    } else {
      t.mock.method(window, "showQuickPick", async choices => {
        await interrupt();
        return choices.find(item => item.index === 5);
      });
      const run = stage === "copy picker" ? command.copyRangePacket : command.locateRangePacket;
      assert.equal(await run(), false);
    }
    assert.deepEqual(s.commands, stage === "final copy check" ? ["copy"] : []);
    assert.deepEqual([s.inputs, s.picks, s.writes, s.notices, s.showing], [[], [], [], [], 0]);
    assert.equal(s.warnings.length, 1);
    assert.ok(await s.click({ ...receive, request: "d".repeat(32) }));
    assert.equal(s.selections.length, 2);
  });
}

test("P21 receipt cannot cancel a representative write already sent to the clipboard", async t => {
  const s = await receiver(t);
  t.mock.method(clipboard, "writeText", async text => {
    s.writes.push(text);
    assert.equal(await s.click(receive), false);
  });
  assert.ok(await s.click({ action: "copy", index: 5 }));
  assert.equal(s.writes.length, 1);
  assert.match(s.warnings.at(-1), /已开始写入/);
  assert.deepEqual(s.inputs, []);
});

test("P21 a retry in the same cell revokes the pending handoff and changes the locator", async t => {
  const s = await receiver(t);
  assert.ok(await s.point());
  const request = handoff(s);
  s.confirm = async choice => {
    assert.ok(await s.click({ action: "point", index: 5, row: 2, column: 1 }));
    return choice;
  };
  assert.equal(await s.click(request), false);
  assert.deepEqual(s.writes, []);
  s.confirm = choice => choice;
  assert.ok(!await s.click(request));
  assert.ok(await s.click(handoff(s)));
  assert.deepEqual(s.writes, [s.locator(await s.binding(), 5, 2, 1)]);
  s.confirm = async choice => { await fs.appendFile(s.left.fsPath, " "); return choice; };
  assert.equal(await s.click(handoff(s)), false);
  assert.equal(s.writes.length, 1);
});

test("P21 46 handoffs and receipts, 50 unknowns blocked even with consistent codes", async t => {
  const s = await receiver(t);
  let refused = 0;
  for (const [folder, completed] of [["07-ports-12", 3], ["08-ports-13", 4], ["09-ports-41", 12]]) {
    await fs.copyFile(path.join(__dirname, "fixtures/m18", folder, "report.json"), s.report.fsPath);
    await command.openRangeReport(s.report);
    const digest = await s.binding();
    for (let row = 0; row < 8; row++) {
      const first = row < 2 ? 0 : row < 4 ? 2 : 4;
      for (let column = 0; column < 4; column++) {
        const index = 2 * first + column;
        s.code = s.locator(digest, index, row, column);
        if (index >= completed) {
          assert.ok(!await s.click({ action: "handoff", index, row, column, token: "f".repeat(32) }));
          assert.equal(await s.click(receive), false);
          refused++;
          continue;
        }
        assert.ok(await s.click({ action: "point", index, row, column }));
        assert.ok(await s.click(handoff(s)));
        assert.equal(s.writes.at(-1), s.code);
        assert.ok(await s.click(receive));
        const port = column + 21, line = ok => ok ? "ACCEPT 第 3 行" : "默认 DROP 第 2 行";
        const msg = s.notices.at(-1);
        assert.ok(msg.includes("格 " + index + " · 已复算所选包 TCP 192.0.2." + row + ":42000 → 198.51.100.20:" + port));
        assert.ok(msg.includes("报告代表包 TCP 192.0.2." + first + ":42000 → 198.51.100.20:" + port));
        assert.ok(msg.includes("左侧旧版 " + line(port === 22) + "，右侧新版 " +
          line(first !== 2 && (port === 22 || port === 24))));
      }
    }
  }
  assert.deepEqual([s.picks.length, s.commands.length, s.selections.length, s.writes.length, refused],
    [184, 138, 184, 46, 50]);
});

test("P20 the host previews only the checked pair and writes exactly that text after confirmation", async t => {
  const s = await rangeFixture(t, false, true);
  const point = { index: 5, row: 3, column: 1 };
  assert.ok(!await s.click({ action: "copyCheck", ...point, token: "b".repeat(32) }));
  assert.ok(await s.point());
  const request = copyRequest(s);
  for (const diff of [{ index: 6 }, { row: 2 }, { row: "3" }, { column: 2 }, { token: undefined },
    { token: "other" }, { token: [request.token] }, { text: "fake" }, { path: s.left.fsPath }]) {
    assert.ok(!await s.click({ ...request, ...diff }));
  }
  assert.deepEqual(s.previews, []);
  assert.ok(!await s.click(request), "cancel");
  assert.deepEqual(s.writes, []);
  s.confirm = choice => choice;
  assert.ok(await s.click(request));
  const expected = "格 5 · 已复算所选包 TCP 192.0.2.3:42000 → 198.51.100.20:22。" +
    "左侧旧版 ACCEPT 第 3 行，右侧新版 默认 DROP 第 2 行。仅核对该包和代表包，未核实整格。\n" +
    "报告代表包 TCP 192.0.2.2:42000 → 198.51.100.20:22 · 左第 3 行，右第 2 行";
  assert.deepEqual(s.previews, [expected, expected]);
  assert.deepEqual(s.writes, [expected]);
  assert.deepEqual(s.commands, ["point"], "copying must not run a new query");
});

test("P20 stale messages cannot copy after retry, tab switch, reselection, reopen or a read-only report", async t => {
  const s = await rangeFixture(t, false, true);
  s.confirm = choice => choice;
  assert.ok(await s.point());
  const stale = copyRequest(s), old = s.click;
  assert.ok(await s.point());
  assert.ok(!await s.click(stale));
  const previous = copyRequest(s);
  s.switchTab(false);
  assert.ok(!await s.click(previous));
  s.posts.length = 0;
  s.switchTab(true);
  await waitFor(() => s.posts.length);
  assert.ok(!await s.click(previous));
  const restored = copyRequest(s);
  await s.click({ action: "forget" });
  assert.ok(!await s.click(restored));
  await command.openRangeReport(s.report);
  assert.ok(await s.point());
  assert.ok(!await old(stale));
  assert.ok(!await s.click(stale));
  const verified = copyRequest(s);
  await fs.copyFile(path.join(__dirname, "fixtures/m18/08-ports-13/report.json"), s.report.fsPath);
  await command.openRangeReport(s.report);
  assert.ok(!await s.click(verified));
  s.readOnly = true;
  await fs.copyFile(path.join(__dirname, "fixtures/m19/related.json"), s.report.fsPath);
  await command.openRangeReport(s.report);
  assert.ok(!await s.click(verified));
  assert.deepEqual([s.previews, s.writes], [[], []]);
});

test("P20 starting a new check during the preview cancels the old copy even at the same point", async t => {
  const s = await rangeFixture(t, false, true);
  assert.ok(await s.point());
  const request = copyRequest(s);
  let retried = false;
  s.confirm = async choice => {
    assert.ok(!await s.click(request), "a second preview cannot overlap");
    retried = await s.point();
    return choice;
  };
  assert.ok(!await s.click(request));
  assert.ok(retried);
  assert.notEqual(copyRequest(s).token, request.token);
  assert.deepEqual(s.writes, []);
});

for (const change of ["forget", "hide and return", "reopen", "report", "original", "replace", "alias", "edit"]) {
  test("P20 no write when verification races with " + change, async t => {
    const s = await rangeFixture(t, false, true);
    assert.ok(await s.point());
    const request = copyRequest(s);
    s.confirm = choice => choice;
    let reached = false;
    s.onVerify = async () => {
      if (!s.previews.length) return;
      reached = true;
      s.onVerify = undefined;
      if (change === "forget") await s.click({ action: "forget" });
      if (change === "hide and return") { s.switchTab(false); s.switchTab(true); }
      if (change === "reopen") await command.openRangeReport(s.report);
      if (change === "report") await fs.appendFile(s.report.fsPath, "\n");
      if (change === "original") await fs.appendFile(s.right.fsPath, "\n");
      if (change === "replace") {
        await fs.copyFile(s.left.fsPath, s.left.fsPath + ".new");
        await fs.rename(s.left.fsPath + ".new", s.left.fsPath);
      }
      if (change === "alias") {
        const alias = file(s.right.fsPath + ".alias");
        await fs.link(s.right.fsPath, alias.fsPath);
        workspace.textDocuments.push({ uri: alias, isDirty: true });
      }
      if (change === "edit") s.edit({ document: { uri: s.left }, contentChanges: [{}] });
    };
    assert.ok(!await s.click(request));
    assert.ok(reached);
    assert.deepEqual(s.writes, []);
  });
}

test("P20 a late hard-link edit stops copying even before its disk identity resolves", async t => {
  const s = await rangeFixture(t, false, true);
  const alias = file(s.left.fsPath + ".alias");
  await fs.link(s.left.fsPath, alias.fsPath);
  assert.ok(await s.point());
  const request = copyRequest(s);
  s.confirm = choice => choice;
  const metadata = input.sameMetadata;
  let edited = false;
  t.mock.method(input, "sameMetadata", async source => {
    const ok = await metadata(source);
    if (s.previews.length && source.uri === s.left) {
      const document = { uri: alias, isDirty: true };
      workspace.textDocuments.push(document);
      s.edit({ document, contentChanges: [{}] });
      edited = true;
    }
    return ok;
  });
  assert.ok(!await s.click(request));
  assert.ok(edited);
  assert.deepEqual(s.writes, []);
});

test("P20 a report notification at the end of validation stops the pending write", async t => {
  const s = await rangeFixture(t, false, true);
  assert.ok(await s.point());
  const request = copyRequest(s);
  s.confirm = choice => choice;
  const metadata = input.sameMetadata;
  let reads = 0;
  t.mock.method(input, "sameMetadata", async source => {
    const ok = await metadata(source);
    if (s.previews.length && ++reads === 3) {
      await fs.appendFile(s.report.fsPath, " ");
      s.reportEvent(s.report);
    }
    return ok;
  });
  assert.ok(!await s.click(request));
  assert.equal(reads, 3);
  await waitFor(() => s.panel.title?.includes("已过期"));
  assert.deepEqual(s.writes, []);
});

test("P20 the original report keeps its resolved path for metadata checks", async t => {
  const s = await rangeFixture(t, false, true);
  const name = process.platform === "win32" ? s.report.fsPath.replace("report.json", "REPORT.json") : s.report.fsPath;
  assert.ok(await command.openRangeReport(file(name)));
  assert.ok(await s.point());
  s.confirm = choice => choice;
  assert.ok(await s.click(copyRequest(s)));
  assert.equal(s.writes.length, 1);
});

test("P20 the three budgets allow 46 checked copies and reject 50 unknown points", async t => {
  const s = await rangeFixture(t, false, true);
  s.confirm = choice => choice;
  let picks = 0, unknown = 0;
  t.mock.method(window, "showOpenDialog", () => [picks++ % 2 ? s.right : s.left]);
  const stop = allowed => allowed ? "ACCEPT 第 3 行" : "默认 DROP 第 2 行";
  for (const [folder, completed] of [["07-ports-12", 3], ["08-ports-13", 4], ["09-ports-41", 12]]) {
    await fs.copyFile(path.join(__dirname, "fixtures/m18", folder, "report.json"), s.report.fsPath);
    await command.openRangeReport(s.report);
    for (let row = 0; row < 8; row++) {
      const first = row < 2 ? 0 : row < 4 ? 2 : 4;
      for (let column = 0; column < 4; column++) {
        const index = 2 * first + column, port = 21 + column;
        const p = { index, row, column };
        await s.click({ action: "forget" });
        assert.equal(await s.click({ action: "point", ...p }), index < completed);
        if (index >= completed) {
          assert.ok(!await s.click({ action: "copyCheck", ...p, token: "f".repeat(32) }));
          unknown++;
          continue;
        }
        assert.ok(await s.click(copyRequest(s)));
        const text = s.writes.at(-1);
        const packet = n => "TCP 192.0.2." + n + ":42000 → 198.51.100.20:" + port;
        assert.ok(text.startsWith("格 " + index + " · 已复算所选包 " + packet(row) + "。"));
        assert.ok(text.includes("报告代表包 " + packet(first) + " ·"));
        assert.ok(text.includes("左侧旧版 " + stop(port === 22) + "，右侧新版 " +
          stop(first !== 2 && (port === 22 || port === 24))));
        assert.doesNotMatch(text, /eth1|[\\/]|\.v4|INPUT|:INPUT|-A |#|report\.json/);
      }
    }
  }
  assert.deepEqual([picks, s.previews.length, s.writes.length, unknown], [92, 46, 46, 50]);
});

test("P18 only the exact point in the live panel can recall a prior check without performing an action", async t => {
  const s = await rangeFixture(t, false, true);
  const recall = { action: "recall", index: 5, row: 3, column: 1 };
  const old = s.click;
  await old(recall);
  assert.deepEqual(s.posts, []);
  s.switchTab(false);
  assert.equal(await s.point(), true);
  assert.deepEqual(s.posts, []);
  s.switchTab(true);
  await waitFor(() => s.posts.length === 1);
  const [result] = s.posts.splice(0);
  assert.deepEqual(result, { ...recall, action: "lastCheck", text: result.text, token: result.token });
  assert.match(result.text, /上次核对.*未重新复算[\s\S]+192\.0\.2\.3:42000.*ACCEPT 第 3 行.*DROP 第 2 行.*未核实整格/);
  assert.ok(!result.text.includes(s.left.fsPath));
  for (const diff of [{ row: 2 }, { index: 7 }, { row: -1 }, { column: "1" }, { path: s.left.fsPath }, { text: "ok" }]) {
    await old({ ...recall, ...diff });
  }
  assert.deepEqual(s.posts, []);
  await old(recall);
  assert.deepEqual(s.posts.splice(0), [result]);
  assert.equal(s.showing, 2);
  assert.deepEqual(s.commands, ["point"]);
  assert.deepEqual(s.writes, []);
  await command.openRangeReport(s.report);
  await old(recall);
  await s.click(recall);
  assert.deepEqual(s.posts, []);
});

test("P18 cancel, retry, selection change, edits and source replacement discard the last check", async t => {
  const s = await rangeFixture(t, false, true);
  const recall = { action: "recall", index: 5, row: 3, column: 1 };
  const picks = [s.left, undefined, s.left, s.right];
  t.mock.method(window, "showOpenDialog", () => [picks.shift()]);
  assert.equal(await s.point(), true);
  assert.equal(await s.click({ ...recall, action: "point" }), false);
  assert.equal(s.posts.at(-1).text, "");
  const count = s.posts.length;
  await s.click(recall);
  assert.equal(s.posts.length, count);
  assert.equal(await s.click({ ...recall, action: "point" }), true);
  assert.equal(picks.length, 0);
  s.edit({ document: { uri: s.left }, contentChanges: [{}] });
  assert.match(s.posts.at(-1).text, /失效/);
  assert.equal(await s.point(), true);
  await s.click({ action: "forget" });
  assert.equal(s.posts.at(-1).text, "");
  assert.equal(await s.point(), true);
  await fs.appendFile(s.right.fsPath, "\n");
  s.diskChange(s.right);
  assert.match(s.posts.at(-1).text, /失效/);
  const n = s.posts.length;
  await s.click(recall);
  assert.equal(s.posts.length, n);
  assert.equal(await s.point(), false);
});

test("P18 returning before a disk event cannot republish a superseded rule snapshot", async t => {
  const s = await rangeFixture(t, false, true);
  for (const change of ["dirty alias", "replace", "write"]) {
    assert.equal(await s.point(), true);
    s.switchTab(false);
    s.posts.length = 0;
    const alias = file(s.left.fsPath + ".alias");
    if (change === "dirty alias") {
      await fs.link(s.left.fsPath, alias.fsPath);
      workspace.textDocuments.push({ uri: alias, isDirty: true });
    } else if (change === "replace") {
      await fs.copyFile(s.left.fsPath, s.left.fsPath + ".new");
      await fs.rename(s.left.fsPath + ".new", s.left.fsPath);
    } else {
      await fs.appendFile(s.right.fsPath, "\n");
    }
    s.switchTab(true);
    await s.click({ action: "recall", index: 5, row: 3, column: 1 });
    await waitFor(() => s.posts.length > 0);
    assert.ok(s.posts.every(p => p.text.includes("失效")), change);
    workspace.textDocuments.length = 0;
  }
});

test("P18 changing the selection during the first picker stops before the second file", async t => {
  const s = await rangeFixture(t, false, true);
  let dialogs = 0;
  t.mock.method(window, "showOpenDialog", () => {
    dialogs++;
    s.click({ action: "forget" });
    return [s.left];
  });
  assert.equal(await s.click({ action: "point", index: 5, row: 3, column: 1 }), false);
  assert.equal(dialogs, 1);
  assert.deepEqual([s.commands, s.selections, s.posts], [[], [], []]);
});

test("P18 a late point result cannot refill a changed selection or a replaced report", async t => {
  const s = await rangeFixture(t, false, true);
  s.onPoint = () => s.click({ action: "forget" });
  assert.equal(await s.point(), false);
  assert.deepEqual([s.posts, s.notices, s.selections], [[], [], []]);
  s.onPoint = undefined;
  assert.equal(await s.point(), true);
  s.switchTab(false);
  await fs.appendFile(s.report.fsPath, "\n");
  s.posts.length = 0;
  s.switchTab(true);
  await waitFor(() => s.panel.title?.includes("已过期"));
  await s.click({ action: "recall", index: 5, row: 3, column: 1 });
  assert.deepEqual(s.posts, []);
});

async function waitFor(check) {
  for (let i = 0; i < 200 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(check());
}

test("switching to a fixed-state report disables scripts, earlier buttons and both palette actions", async t => {
  const state = await rangeFixture(t);
  const { click, report, writes, commands } = state;
  state.readOnly = true;
  await fs.copyFile(path.join(__dirname, "fixtures/m19/related-compact.json"), report.fsPath);
  assert.equal((await command.openRangeReport(report)).ctstate, "RELATED");
  assert.equal(state.click, click, "the read-only panel must not register an action handler");
  assert.equal(await click({ action: "copy", index: 1 }), false);
  assert.equal(await click({ action: "point", index: 1, row: 0, column: 1 }), false);
  assert.equal(await state.point(), false);
  assert.equal(await command.copyRangePacket(), false);
  assert.equal(await command.locateRangePacket(), false);
  assert.deepEqual(commands, []);
  assert.deepEqual(writes, []);
});

test("matching matrix indices in two reports cannot authorize a stale button or fill unknowns", async t => {
  const state = await rangeFixture(t);
  const open = async folder => {
    await fs.copyFile(path.join(__dirname, "fixtures/m18", folder, "report.json"), state.report.fsPath);
    return command.openRangeReport(state.report);
  };
  const full = await open("09-ports-41");
  const oldButton = state.click;
  const limited = await open("08-ports-13");
  assert.equal(full.matrix.indices[2][1], 5);
  assert.equal(limited.matrix.indices[2][1], 5);
  assert.equal(full.cells[5].kind, "lost");
  assert.equal(limited.cells[5].kind, "unknown");
  assert.equal(await oldButton({ action: "copy", index: 5 }), false);
  assert.equal(await oldButton({ action: "copy", index: 3 }), false); // complete in both
  assert.equal(await oldButton({ action: "point", index: 3, row: 1, column: 3 }), false);
  assert.equal(await state.click({ action: "point", index: 5, row: 3, column: 1 }), false);
  assert.equal(await state.click({ action: "copy", index: 5 }), false);
  assert.ok(!await state.click({ action: "copy", index: 3, cell: 5 }));
  assert.ok(!await state.click({ action: "reveal", index: 3 }));
  assert.deepEqual(state.commands, []);
  assert.equal(await state.click({ action: "copy", index: 3 }), true);
  assert.deepEqual(state.writes.map(text => JSON.parse(text)).map(([p]) => [p.src, p.dport]), [["192.0.2.0", 24]]);
});

test("point requests require the exact cell, coordinates, current panel and ordered pair", async t => {
  const state = await rangeFixture(t, false, true);
  const { click, left, right, notices, selections } = state;
  const point = { action: "point", index: 5, row: 3, column: 1 };
  const dialogs = [];
  let picks = [right, left, left, right];
  t.mock.method(window, "showOpenDialog", opts => { dialogs.push(opts); return [picks.shift()]; });
  for (const invalid of [
    { action: "point", index: 5 }, { ...point, src: "192.0.2.3" }, { ...point, before: left },
    { ...point, path: left.fsPath }, { ...point, action: "locate" }, { ...point, action: "copy" },
    { ...point, index: 7 }, { ...point, index: 5.1 }, { ...point, row: 1 }, { ...point, column: 3 },
    ...[NaN, Infinity, 3.2, -1, 16, 2 ** 32 + 3, "3", null, undefined, [3]].map(row => ({ ...point, row })),
    ...[false, "1", -1, 4, 1.01, 16, 2 ** 32 + 1].map(column => ({ ...point, column })),
  ]) assert.ok(!await click(invalid));
  assert.equal(dialogs.length, 0);
  assert.equal(await click(point), false, "reversed files");
  assert.match(state.warnings.at(-1), /摘要/);
  assert.deepEqual(state.commands, []);
  assert.equal(await click(point), true);
  assert.deepEqual(state.commands, ["point"]);
  assert.deepEqual(state.writes, []);
  assert.equal(selections.length, 2);
  assert.match(notices[0], /格 5.*所选包.*192\.0\.2\.3:42000.*198\.51\.100\.20:22.*ACCEPT 第 3 行.*DROP 第 2 行.*未核实整格/);
  state.onPoint = result => { result.query.src = "192.0.2.2"; };
  assert.equal(await state.point(), false, "a representative cannot substitute for the requested source");
  assert.equal(selections.length, 2);
  assert.equal(notices.length, 1);
});

test("a point in an external report needs independent trust and an unchanged report and rule pair", async t => {
  const state = await rangeFixture(t, true, true);
  const { bindingDigest } = require("../dist/rangeTrust.js");
  const hashes = await Promise.all([state.report, state.left, state.right].map(async uri =>
    createHash("sha256").update(await fs.readFile(uri.fsPath)).digest("hex")));
  const answers = [undefined, bindingDigest(...hashes), "0".repeat(64), bindingDigest(...hashes)];
  t.mock.method(window, "showInputBox", () => answers.shift());
  assert.equal(await state.point(), false);
  assert.equal(await state.point(), true);
  assert.equal(await state.point(), false);
  state.onVerify = async () => {
    if (state.showing === 4) await fs.appendFile(state.right.fsPath, "\n");
  };
  assert.equal(await state.point(), false);
  assert.equal(state.showing, 4);
  assert.equal(state.selections.length, 2);
  assert.equal(state.notices.length, 1);
  await fs.appendFile(state.report.fsPath, "\n");
  assert.equal(await state.point(), false);
  assert.equal(state.notices.length, 1);
});

test("only a successful picker choice remembers a folder for sibling reports", async t => {
  const { report } = await rangeFixture(t);
  const dialogs = [];
  t.mock.method(window, "showOpenDialog", opts => {
    dialogs.push(opts.defaultUri?.fsPath);
    if (dialogs.length === 1) return [file(path.join(path.dirname(report.fsPath), "absent", "unknown.json"))];
    if (dialogs.length === 2) return [report];
  });
  assert.equal(await command.openRangeReport(), false);
  assert.equal((await command.openRangeReport()).cells[1].kind, "lost");
  assert.equal(await command.openRangeReport(), false);
  assert.deepEqual(dialogs, [undefined, undefined, path.dirname(report.fsPath)]);
});

test("range buttons, palette and aborted panels use only the current complete cell", async t => {
  const state = await rangeFixture(t);
  const { click, writes, commands, report, left, right } = state;
  for (const message of [null, {}, { action: "copy" }, { action: "copy", index: 2 },
    { action: "copy", index: 0, path: "file:///etc" }, { action: "locate", index: 1, before: left },
    { action: "open", index: 1 }, { action: "copy", index: 1.1 }]) {
    assert.ok(!await click(message));
  }
  assert.deepEqual(commands, []);
  assert.equal(await click({ action: "copy", index: 1 }), true);
  assert.deepEqual(JSON.parse(writes[0]), [{ src: "2001:db8:1:0:0:0:0:10", dst: "2001:db8:2:0:0:0:0:53",
    sport: 42000, dport: 53, proto: "udp", chain: "FORWARD", inIface: "lan0", outIface: "wan0", maxSteps: 2 }]);
  assert.equal(await command.copyRangePacket(), true);
  assert.deepEqual(writes[1], writes[0]);
  const choices = [[left], undefined, [left], [right]];
  t.mock.method(window, "showOpenDialog", () => choices.shift());
  assert.equal(await click({ action: "locate", index: 1 }), false);
  assert.equal(await click({ action: "locate", index: 1 }), true);
  assert.equal(state.selections.length, 2);
  const pause = Promise.withResolvers(), ready = Promise.withResolvers();
  state.onVerify = () => { ready.resolve(); return pause.promise; };
  const copying = click({ action: "copy", index: 1 });
  await ready.promise;
  state.onVerify = undefined;
  await command.openRangeReport(report);
  pause.resolve();
  assert.equal(await copying, false);
  assert.equal(await click({ action: "copy", index: 0 }), false);
  assert.equal(writes.length, 2);
});

test("a new hard-link edit during the last report check prevents both range selections", async t => {
  const state = await rangeFixture(t);
  const other = file(state.left.fsPath + ".alias.v6");
  await fs.link(state.left.fsPath, other.fsPath);
  let edited = false;
  state.onVerify = async () => {
    if (state.showing === 2 && !edited) {
      await new Promise(resolve => setTimeout(resolve, 30));
      workspace.textDocuments.push({ isDirty: true, uri: other });
      edited = true;
    }
  };
  assert.equal(await state.locate(), false);
  assert.ok(edited);
  assert.deepEqual(state.selections, []);
  assert.match(state.warnings.at(-1), /未保存/);
});

test("an external range report needs a fresh independent digest and unchanged source snapshots", async t => {
  const state = await rangeFixture(t, true);
  const { bindingDigest } = require("../dist/rangeTrust.js");
  const hashes = await Promise.all([state.report, state.left, state.right].map(async uri =>
    createHash("sha256").update(await fs.readFile(uri.fsPath)).digest("hex")));
  const digest = bindingDigest(...hashes);
  const trusted = [undefined, "0".repeat(64), digest, undefined, digest];
  t.mock.method(window, "showInputBox", () => trusted.shift());
  assert.equal(await state.locate(), false);
  assert.equal(await state.locate(), false);
  assert.equal(state.showing, 0);
  assert.equal(await state.locate(), true);
  assert.equal(await state.locate(), false, "no trust cached between actions");
  state.onVerify = async () => {
    if (state.showing === 4) await fs.appendFile(state.right.fsPath, "\n");
  };
  assert.equal(await state.locate(), false);
  assert.equal(state.selections.length, 2, "only the first trusted pair should be selected");
});

test("report picker starts beside the preview query and never selects a report automatically", async t => {
  const { at, openPreview } = await fixture(t);
  const context = { subscriptions: [] };
  const query = at("packets.json");
  const selected = openPreview();
  await command.compare(at("before.v4"), at("after.v4"), query);
  const dialogs = [];
  t.mock.method(window, "showOpenDialog", opts => { dialogs.push(opts); });
  registerRange(context, () => assert.fail("no file chosen"), selected);
  assert.equal(await command.openRangeReport(), false);
  assert.equal(dialogs[0].defaultUri.fsPath, path.dirname(query.fsPath));
  assert.match(dialogs[0].title, /report\.json/);
  await command.closePreview();
  assert.equal(await command.openRangeReport(), false);
  assert.equal(dialogs[1].defaultUri, undefined);
});

test("a watcher event during final preview validation cannot publish an outdated verdict", async t => {
  const { at, compare, openPreview } = await fixture(t);
  const before = at("before.v4"), after = at("after.v4"), queries = at("packets.json");
  let changed, validating = false, injected = false;
  t.mock.method(workspace, "createFileSystemWatcher", () => watcher(fn => { changed = fn; }));
  const read = input.readInput;
  t.mock.method(input, "readInput", async (...args) => {
    const snapshot = await read(...args);
    if (validating && !injected && snapshot.uri.fsPath === before.fsPath) {
      await fs.copyFile(after.fsPath, before.fsPath);
      changed(before);
      injected = true;
    }
    return snapshot;
  });
  openPreview(data => {
    validating = true;
    return compare(data);
  });
  const result = await command.compare(before, after, queries);
  assert.ok(injected);
  assert.equal(result, false);
  assert.equal(await command.filterPreview("all"), false);
  assert.equal((await command.refreshPreview()).summary.same, 1);
});

test("an external hard-link edit invalidates the idle preview without VS Code file events", async t => {
  const { at, files, openPreview } = await fixture(t);
  const before = at("before.v4"), link = at("other/linked.v4");
  await fs.mkdir(path.dirname(link.fsPath));
  await fs.link(before.fsPath, link.fsPath);
  const view = {};
  t.mock.method(window, "createTreeView", () => view);
  openPreview();
  const result = await command.compare(before, at("after.v4"), at("packets.json"));
  assert.equal(result.summary.verdictChanged, 1);
  assert.ok(view.description);

  // The VS Code watcher stub emits nothing. Observe only the displayed state:
  // filtering, jumping or refreshing would independently re-read the inputs.
  execFileSync(process.execPath, ["-e", "require('node:fs').writeFileSync(process.argv[1], process.argv[2])",
    link.fsPath, files["after.v4"]]);
  assert.equal(await fs.readFile(before.fsPath, "utf8"), files["after.v4"]);
  await t.waitFor(() => {
    assert.equal(view.description, undefined);
    assert.match(view.message, /已失效/);
  }, { timeout: 8000 });
  assert.equal((await command.refreshPreview()).summary.same, 1);
});

test("a clean editor returned through the canonical path must still match the preview", async t => {
  const { at, openPreview } = await fixture(t);
  await fs.mkdir(at("rules").fsPath);
  await fs.symlink(at("rules").fsPath, at("alias").fsPath, "junction");
  const canonical = at("rules/before.v4"), alias = at("alias/before.v4");
  // The canonical editor still displays ACCEPT after an external edit to DROP.
  // Both lines start with -A, so checking only the range cannot catch this.
  await fs.copyFile(at("after.v4").fsPath, canonical.fsPath);
  const open = workspace.openTextDocument;
  const stale = await open(canonical);
  await fs.copyFile(at("before.v4").fsPath, canonical.fsPath);
  let doc = await open(canonical), selected = 0;
  t.mock.method(workspace, "openTextDocument", uri => uri.fsPath === alias.fsPath ? doc : open(uri));
  t.mock.method(window, "showTextDocument", async document =>
    ({ document, set selection(_) { selected++; }, revealRange() {} }));
  openPreview();
  const result = await command.compare(alias, at("after.v4"), at("packets.json"));
  assert.equal(result.summary.verdictChanged, 1);
  const jump = () => command.previewJump(0, "stop", undefined, result.id);
  assert.equal(await jump(), true, "the canonical editor is allowed when its contents match");
  assert.equal(selected, 2);
  doc = stale;
  workspace.textDocuments.push(stale);
  t.after(() => workspace.textDocuments.pop());
  assert.equal(await jump(), false, "reject the stale buffer even though the disk bytes still match");
  assert.equal(selected, 2, "do not select either rule");
});

test("replay checks a changed companion after showing editors and before selecting text", async t => {
  const { at, files, compare } = await fixture(t);
  const manifest = at("replay.json");
  const report = count => JSON.stringify({ version: "2.1.0", runs: Array(count).fill({}) });
  const sha256 = {};
  for (const [name, count] of [["compare.sarif", 2], ["analysis.sarif", 1], ["merged.sarif", 3]]) {
    files[name] = report(count);
    await fs.writeFile(at(name).fsPath, files[name]);
  }
  for (const [name, text] of Object.entries(files)) sha256[name] = createHash("sha256").update(text).digest("hex");
  const summary = { verdictChanged: 1, pathChanged: 0, same: 0, undecided: 0 };
  await fs.writeFile(manifest.fsPath, JSON.stringify({ format: "moon-fwcheck-replay/v1", sha256, summary }));
  registerReplay({ subscriptions: [] }, async request => {
    const source = await loadBundle(request.manifest);
    if (request.fingerprint) return { verified: true };
    return { ...compare(source), mode: "replay", sources: [{ ...source, family: "ipv4" }], fingerprint: source.fingerprint };
  });
  let mutate = false, injected = false, selected = 0;
  t.mock.method(window, "showTextDocument", async document => {
    if (mutate && !injected) {
      await fs.appendFile(at("packets.json").fsPath, "\n");
      injected = true;
    }
    return { document, set selection(_) { selected++; }, revealRange() {} };
  });
  assert.equal(await command.replay(manifest), true);
  assert.equal(await command.replayJump(0, "stop"), true);
  assert.equal(selected, 2);
  mutate = true;
  assert.equal(await command.replayJump(0, "stop"), false);
  assert.ok(injected);
  assert.equal(selected, 2, "neither selection may change");
});

// Supply independent worker results, then inspect the same rows and command
// arguments that the compiled provider hands to VS Code.
function policyTree(t) {
  const view = {};
  let children, result;
  t.mock.method(window, "createTreeView", (_, { treeDataProvider }) => {
    children = treeDataProvider.getChildren;
    return view;
  });
  const rule = ":INPUT DROP";
  t.mock.method(workspace, "openTextDocument", async uri => ({
    uri, getText: () => rule, lineCount: 1, lineAt: () => ({ text: rule }),
  }));
  t.mock.method(window, "showTextDocument", async document => ({ document, revealRange() {} }));
  registerReplay({ subscriptions: [] }, async ({ fingerprint }) => fingerprint ? { verified: true } : result);
  async function open(checks, packets, summary, regressions) {
    const fingerprint = regressions ? "p9" : "p7";
    result = { fingerprint, packets, sources: [{ before: rule, after: rule, family: "ipv4" }],
      policy: { checks, summary, regressions } };
    assert.equal(await command.replay(file(path.resolve(regressions ? "regressions.json" : "policy.json"))), true);
    return children();
  }
  return { view, open, children };
}

const low = "192.0.2.0/31", high = "192.0.2.2/31", all = "192.0.2.0/30";
const bounds = (violated = [], undecided = []) => ({
  status: violated.length ? "VIOLATED" : undecided.length ? "UNKNOWN" : "PROVEN", violated, undecided,
});
const access = (index, changes = {}) => ({
  index, granted: [], revoked: [], changedDenial: [], beforeImplicit: [], afterImplicit: [], ...changes,
});
const four = index => ({
  index, src: all, expect: "ACCEPT", before: bounds([low]), after: bounds([all]),
  origins: { index, existing: [low], regressed: [high], previouslyUnknown: [] },
  access: access(index, { revoked: [high] }),
  beforeRegionIndex: 0, regionIndex: 0,
});
function pair(index, regression = false) {
  const trace = verdict => ({ outcome: { verdict, message: verdict }, steps: [], stopRange: { line: 0, start: 0, end: 6 } });
  const packet = { sourceIp: regression ? "192.0.2.2" : "192.0.2.0", sourcePort: 42000,
    destinationIp: "198.51.100.20", destinationPort: 22 };
  return { index, left: { ...trace(regression ? "ACCEPT" : "DROP"), packet }, right: trace("DROP"),
    beforeRegionIndex: regression ? 1 : 0, regionIndex: 0 };
}

test("one violation expands into two origins, with independent representative and regression paths", async t => {
  const { open, children, view } = policyTree(t);
  const summary = { proven: 0, violated: 1, unknown: 0 };
  const [root] = await open([four(0)], [pair(0)], summary, [pair(0, true)]);
  assert.equal(root.collapsibleState, module.exports.TreeItemCollapsibleState.Expanded);
  assert.equal(view.message, "新版要求 · 符合 0 · 违反 1 · 未知 0");
  assert.equal(view.description, "回归路径 1 条");
  assert.match(root.description, /有新增回归/);
  const [added, existing, revoked, first, regression] = children(root);
  assert.deepEqual([added.label, existing.label], ["新增回归 · " + high, "既有违反 · " + low]);
  assert.equal(revoked.label, "收回放行 · " + high);
  assert.ok(!added.command && !existing.command && !revoked.command);
  assert.equal(first.label, "新版首个反例 · 192.0.2.0");
  assert.equal(regression.label, "回归代表包 · 192.0.2.2");
  assert.equal(regression.description, "ACCEPT → DROP");
  assert.match(regression.tooltip, /旧版区域 #2 → 新版区域 #1/);
  for (const [row, witness] of [[first, "representative"], [regression, "regression"]]) {
    assert.deepEqual(row.command.arguments, [0, "stop", undefined, "p9", witness]);
    assert.deepEqual(children(row)[0].command, row.command);
    assert.equal(await command.replayJump(...row.command.arguments), true);
  }
  const [plain] = await open([four(0)], [pair(0)], summary);
  assert.equal(view.description, "仅回放代表包");
  assert.deepEqual(children(root), []);
  assert.equal(await command.replayJump(...first.command.arguments), false);
  assert.equal(await command.replayJump(0, "stop", undefined, "p7", "regression"), false);
  assert.equal(children(plain)[0].label, added.label);
  assert.equal(children(plain)[2].label, revoked.label);
  assert.ok(!children(plain).some(row => row.witness === "regression"));
});

test("requirements can disagree on violations while describing the same access changes", async t => {
  const { open, children, view } = policyTree(t);
  const checks = [all, high].map((regressed, index) => ({
    ...four(index), expect: index ? "NO_ACCEPT" : "DROP",
    before: bounds(), after: bounds([regressed]),
    origins: { index, existing: [], regressed: [regressed], previouslyUnknown: [] },
    access: access(index, { changedDenial: [low], granted: [high] }),
  }));
  const packets = [pair(0), pair(1, true)];
  packets[0].right.outcome = { verdict: "REJECT", message: "REJECT" };
  packets[1].left.outcome = { verdict: "DROP", message: "DROP" };
  packets[1].right.outcome = { verdict: "ACCEPT", message: "ACCEPT" };
  const roots = await open(checks, packets, { proven: 0, violated: 2, unknown: 0 });
  assert.equal(view.message, "新版要求 · 符合 0 · 违反 2 · 未知 0");
  for (const [index, root] of roots.entries()) {
    const [added, granted, denial, witness] = children(root);
    assert.equal(added.label, "新增回归 · " + (index ? high : all));
    assert.equal(granted.label, "新增放行 · " + high);
    assert.equal(denial.label, "拒绝方式变化 · " + low);
    assert.match(denial.description, /DROP ↔ REJECT/);
    assert.ok(!granted.command && !denial.command);
    assert.equal(witness.description, index ? "DROP → ACCEPT" : "DROP → REJECT");
    assert.ok(root.tooltip.includes("新增放行  " + high));
    assert.doesNotMatch(root.tooltip, /收回放行|放行不变/);
  }
});

test("a change in denial alone leaves access unchanged even for a proven check", async t => {
  const { open, children } = policyTree(t);
  const check = { ...four(0), expect: "NO_ACCEPT", before: bounds(), after: bounds(),
    origins: { index: 0, existing: [], regressed: [], previouslyUnknown: [] },
    access: access(0, { changedDenial: [all] }) };
  const packet = pair(0);
  packet.right.outcome = { verdict: "REJECT", message: "REJECT" };
  const [root] = await open([check], [packet], { proven: 1, violated: 0, unknown: 0 }, []);
  const rows = children(root);
  assert.deepEqual(rows.slice(0, 2).map(r => r.label), ["拒绝方式变化 · " + all, "放行不变"]);
  assert.ok(!rows.slice(0, 2).some(r => r.command));
  assert.doesNotMatch(root.description, /新增回归/);
  assert.doesNotMatch(root.tooltip, /未确认放行变化/);
});

test("old uncertainty is distinct from new undecided addresses and missing coordinates never link", async t => {
  const { open, children, view } = policyTree(t);
  const mixed = { ...four(0), before: bounds([], [low]), access: access(0),
    after: { ...bounds([low], [high]), reasons: ["missingInputInterface"] },
    origins: { index: 0, existing: [], regressed: [], previouslyUnknown: [low] } };
  const absent = { ...four(1), before: bounds([], [all]), after: bounds([], [all]), access: access(1),
    origins: { index: 1, existing: [], regressed: [], previouslyUnknown: [] } };
  const uncertain = pair(0), missing = pair(1);
  uncertain.left.outcome = { kind: "uncertainMatch", message: "缺少入站接口" };
  for (const trace of [missing.left, missing.right]) {
    trace.outcome = { kind: "missingTable", message: "缺表" };
    delete trace.stopRange;
  }
  const [a, b] = await open([mixed, absent], [uncertain, missing], { proven: 0, violated: 1, unknown: 1 }, []);
  assert.equal(view.description, "回归路径 0 条");
  assert.equal(children(a).find(r => r.witness === "representative").description, "未裁决 → DROP");
  assert.deepEqual(children(a).slice(0, 4).map(r => r.label),
    ["无法归因 · " + low, "新版未裁决 · " + high, "旧版未裁决 · " + low, "未确认放行变化"]);
  assert.doesNotMatch(a.tooltip, /放行不变/);
  assert.match(children(a).find(r => r.label === "新版未裁决原因").description, /缺少入站接口 .*missingInputInterface/);
  const witness = children(b).find(r => r.witness === "representative");
  assert.ok(!witness.command && !children(witness).some(r => r.command));
});

test("duplicate checks keep sparse requirement indices and multi-range rows cannot jump", async t => {
  const { open, children } = policyTree(t);
  const ranges = ["192.0.2.2/32", "192.0.2.10/32"];
  const checks = [ranges, [], [], ranges].map((regressed, index) => ({
    ...four(index), src: "192.0.2.0/28", expect: regressed.length ? "ACCEPT" : "NO_ACCEPT",
    access: access(index, { revoked: regressed }),
    before: bounds(), after: bounds(regressed), origins: { index, existing: [], regressed, previouslyUnknown: [] },
  }));
  const regressions = [0, 3].map((i, localIndex) => ({ ...pair(i, true), localIndex }));
  const packets = checks.map(c => pair(c.index, !!c.origins.regressed.length));
  const roots = await open(checks, packets, { proven: 2, violated: 2, unknown: 0 }, regressions);
  assert.ok(roots.every(r => r.collapsibleState === module.exports.TreeItemCollapsibleState.Collapsed));
  const rows = roots.map(r => children(r).find(item => item.witness === "regression"));
  assert.deepEqual(rows.map(r => r?.command.arguments[0]), [0, undefined, undefined, 3]);
  assert.deepEqual(children(rows[3])[0].command.arguments, [3, "stop", undefined, "p9", "regression"]);
  const group = children(roots[3])[0];
  assert.equal(group.label, "新增回归 · 2 段");
  assert.deepEqual(children(group).map(r => r.label), ranges);
  assert.ok(!group.command && !children(group).some(r => r.command));
  const revoked = children(roots[3])[1];
  assert.equal(revoked.label, "收回放行 · 2 段");
  assert.deepEqual(children(revoked).map(r => r.label), ranges);
  assert.ok(!revoked.command && !children(revoked).some(r => r.command));
  await open([four(0)], [pair(0)], { proven: 0, violated: 1, unknown: 0 });
  assert.deepEqual(children(revoked), []);
});

test("only inferred INPUT defaults mark witness stops and chain ends as reference locations", async t => {
  const { open, children } = policyTree(t);
  for (const implicit of [true, false]) {
    const check = { ...four(0), before: bounds(), after: bounds([high]),
      origins: { index: 0, existing: [], regressed: [high], previouslyUnknown: [] } };
    const witness = pair(0, true);
    if (implicit) {
      check.before.assumptions = ["implicitDefaultAccept"];
      check.access = access(0, { beforeImplicit: [high] });
      witness.left.implicitDefaultAccept = true;
    }
    witness.left.outcome.kind = "defaultPolicy";
    // The skipped rule can share the reference line with the inferred default.
    witness.left.steps = ["skipped", "endOfChain"].map(kind => ({
      chain: "INPUT", range: witness.left.stopRange, event: { kind },
    }));
    const [root] = await open([check], [witness], { proven: 0, violated: 1, unknown: 0 }, [structuredClone(witness)]);
    if (implicit) {
      assert.ok(children(root).some(row => row.label === "旧版推定默认放行 · " + high));
      assert.match(root.tooltip, /未确认放行变化/);
      assert.doesNotMatch(root.tooltip, /收回放行|放行不变/);
    } else {
      assert.match(root.tooltip, /收回放行/);
    }
    const rows = children(root).filter(row => row.witness);
    assert.deepEqual(rows.map(row => row.witness), ["representative", "regression"]);
    for (const row of rows) {
      assert.equal(row.description, implicit ? "推定放行 → DROP" : "ACCEPT → DROP");
      assert.match(row.tooltip, implicit ? /旧版 推定默认放行 · 参考 L1/ : /旧版 ACCEPT · L1/);
      const steps = children(row);
      const stop = steps.find(step => step.label === "停止位置");
      assert.equal(stop.description, implicit ? "参考 L1 → L1" : "L1 → L1");
      const [skip, end] = steps.filter(step => step.command?.arguments[1] === "left");
      assert.doesNotMatch(skip.label, /参考/);
      assert.equal(end.label, implicit ? "旧版 2 · 参考 L1 · INPUT" : "旧版 2 · L1 · INPUT");
    }
  }
});
