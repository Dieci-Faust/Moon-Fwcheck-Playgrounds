"use strict";

// VS Code dialogs/events/editors are simulated. The controller, worker,
// report validator, replay engine and filesystem are real. Only the tests
// explicitly enabled by FWCHECK_RANGE_WASM launch the pinned local candidate.
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const { registerHooks } = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
const { Worker } = require("node:worker_threads");
const local = require("../dist/localRange.js");
const wasm = process.env.FWCHECK_RANGE_WASM;
const query = "198.51.100.40/29 192.0.2.8 tcp 42000 8443";
const before = "*filter\n:INPUT DROP [0:0]\n-A INPUT -s 198.51.100.40/29 -p tcp --dport 8443 -j ACCEPT\nCOMMIT\n";
const after = before.replace("40/29", "44/30");
const file = fsPath => ({ scheme: "file", fsPath });
const disposable = () => ({ dispose() {} });
const command = {}, workspace = {}, window = {};
module.exports = {
  __esModule: true, workspace, window, env: {}, Uri: { file }, RelativePattern: class {},
  ProgressLocation: {}, ViewColumn: { One: 1, Two: 2 }, TextEditorRevealType: {},
  Selection: class { constructor(line, start, endLine, end) { this.range = [line, start, endLine, end]; } },
  TreeItem: class {}, commands: {
    registerCommand(name, fn) { command[name.slice("moon-fwcheck.".length)] = fn; return disposable(); },
    async executeCommand() {},
  },
};
const hooks = registerHooks({
  resolve(name, context, next) {
    return name === "vscode" ? { url: pathToFileURL(__filename).href, shortCircuit: true } : next(name, context);
  },
});
const { registerRange } = require("../dist/range.js");
hooks.deregister();

async function worker(workerData) {
  const w = new Worker(path.join(__dirname, "../dist/worker.mjs"), { workerData, execArgv: [] });
  try {
    const [result] = await once(w, "message", { signal: AbortSignal.timeout(15000) });
    if (result.error) throw new Error(result.error);
    return result;
  } finally {
    await w.terminate();
  }
}

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "fw range # "));
  const at = name => file(path.join(dir, name));
  const a = at("-old & 1.v4"), b = at("新规则.v4"), fake = at("fake.wasm");
  await fs.writeFile(a.fsPath, before);
  await fs.writeFile(b.fsPath, after);
  await fs.writeFile(fake.fsPath, "not an executable");
  const s = { a, b, fake, picks: [a, b, wasm ? file(wasm) : fake], values: [query, "3"],
    warnings: [], notices: [], selections: [], dialogs: [], prompts: [], tasks: [] };
  Object.assign(workspace, {
    isTrusted: true, textDocuments: [],
    onDidSaveTextDocument(fn) { s.save = fn; return disposable(); },
    onDidCloseTextDocument(fn) { s.close = fn; return disposable(); },
    onDidChangeTextDocument(fn) { s.edit = fn; return disposable(); },
    createFileSystemWatcher: () => ({ ...disposable(), onDidChange: disposable, onDidCreate: disposable, onDidDelete: disposable }),
    async openTextDocument(uri) {
      const text = await fs.readFile(uri.fsPath, "utf8");
      const lines = text.split(/\r?\n/);
      return { uri, isDirty: false, isClosed: false, version: 1, getText: () => text,
        offsetAt: () => text.length, lineCount: lines.length, lineAt: i => ({ text: lines[i], range: { end: {} } }) };
    },
  });
  Object.assign(window, {
    showWarningMessage(msg) { s.warnings.push(msg); },
    showOpenDialog(opts) { s.dialogs.push(opts.title); return s.picks.length ? [s.picks.shift()] : undefined; },
    showInputBox(opts) { s.prompts.push(opts.prompt); return s.values.shift(); },
    showInformationMessage(msg, opts, accept) {
      if (!opts?.modal) return s.notices.push(msg);
      s.confirm = opts.detail;
      return s.cancel ? undefined : accept;
    },
    withProgress(opts, work) {
      assert.equal(opts.cancellable, true);
      return work({}, { onCancellationRequested(fn) { s.cancelProgress = fn; return disposable(); } });
    },
    showQuickPick(choices) { s.choices = choices; return choices[0]; },
    showTextDocument(doc, opts) {
      return { document: doc, set selection(value) { s.selections.push([opts.viewColumn, ...value.range]); }, revealRange() {} };
    },
    createWebviewPanel(_, title, column, options) {
      s.panel = { active: true, visible: true, title, options, ...disposable(), onDidDispose: disposable,
        onDidChangeViewState: disposable, webview: {
          onDidReceiveMessage(fn) { s.click = fn; return disposable(); }, postMessage() {},
        } };
      return s.panel;
    },
  });
  const context = { subscriptions: [] };
  t.after(async () => {
    context.subscriptions.forEach(d => d.dispose());
    await fs.rm(dir, { recursive: true, force: true });
  });
  registerRange(context, async data => {
    s.tasks.push(data.action ?? "display");
    const result = await worker(data);
    await s.afterWorker?.(data);
    return result;
  });
  return s;
}

test("range accepts bounded address/port queries and exact decimal shared budgets", () => {
  assert.deepEqual(local.parseRange(query, "ipv4"), { src: "198.51.100.40/29", dst: "192.0.2.8", proto: "tcp", sport: 42000, dport: 8443 });
  assert.deepEqual(local.parseRange("::1/128 :: UDP 0 1-65535", "ipv6").dport, [1, 65535]);
  for (const bad of [query + " --help", query + ";", query.replace("/29", "/33"), ":: :: tcp 1 2",
    query.replace("8443", "65536"), query.replace("8443", "2-1")]) assert.equal(local.parseRange(bad, "ipv4"), undefined);
  for (const bad of ["", "-1", "3.1", "50001", "5e2", " 3", "000"]) assert.equal(local.validSteps(bad), false);
  for (const ok of ["0", "3", "50000"]) assert.equal(local.validSteps(ok), true);
});

test("command rejects arguments, untrusted workspaces and remote hosts before any picker", async t => {
  const s = await setup(t);
  assert.ok(require("../package.json").contributes.commands.some(c => c.command === "moon-fwcheck.compareRange"));
  assert.equal(await command.compareRange({ wasm: "other.exe" }), false);
  workspace.isTrusted = false;
  assert.equal(await command.compareRange(), false);
  workspace.isTrusted = true;
  module.exports.env.remoteName = "ssh-remote";
  try { assert.equal(await command.compareRange(), false); } finally { delete module.exports.env.remoteName; }
  assert.deepEqual(s.dialogs, []);
});

if (process.platform === "win32") {
  test("dirty remote documents never cause stat during selection, cancellation, edits or replay", async t => {
    const s = await setup(t);
    const remote = [
      { ...file("\\\\invalid\\fake\\a.v4"), authority: "invalid" },
      file("\\\\invalid\\fake\\b.v4"),
      { ...file(s.fake.fsPath), authority: "remote" },
    ];
    workspace.textDocuments = remote.map(uri => ({ uri, isDirty: true }));
    const probes = [], stat = fs.stat;
    t.mock.method(fs, "stat", async (p, ...args) => {
      if (!remote.some(uri => uri.fsPath === p)) return stat(p, ...args);
      probes.push(p);
      throw Error("remote stat intercepted");
    });
    s.picks = [s.a];
    assert.equal(await command.compareRange(), false);
    assert.equal(s.dialogs.length, 2);
    assert.deepEqual(probes, []);

    // Use an existing report here so the network guard runs even without
    // the optional Windows candidate. No fake path ever reaches the OS.
    const dir = path.join(__dirname, "fixtures/m18/10-ssh");
    const [report, left, right] = ["report.json", "before.v4", "after.v4"].map(n => file(path.join(dir, n)));
    assert.equal((await command.openRangeReport(report)).counts.lost, "255");
    for (const doc of workspace.textDocuments) {
      s.edit({ document: doc, contentChanges: [{}] });
      s.save(doc);
    }
    s.picks = [left, right];
    assert.equal(await command.locateRangePacket(), true, s.warnings.join());
    assert.deepEqual(probes, []);

    const alias = file(s.a.fsPath + ".alias");
    await fs.link(s.a.fsPath, alias.fsPath);
    workspace.textDocuments.push({ uri: alias, isDirty: true });
    s.picks = [s.a];
    assert.equal(await command.compareRange(), false);
    assert.match(s.warnings.at(-1), /其他路径下有未保存/);
    assert.deepEqual(probes, []);
  });

  test("cancellation, invalid inputs, hard links and a wrong Wasm never launch a process", async t => {
    const s = await setup(t);
    const spawn = t.mock.method(cp, "spawn", () => { throw Error("unexpected launch"); });
    const alias = file(s.a.fsPath + ".v4");
    await fs.link(s.a.fsPath, alias.fsPath);
    for (const picks of [[], [s.a], [s.a, alias], [{ ...s.a, authority: "remote" }], [s.a, s.b, s.fake]]) {
      s.picks = picks;
      s.cancel = true;
      assert.equal(await command.compareRange(), false);
    }
    assert.match(s.confirm, /共享 3 步/);
    s.cancel = false;
    s.values = [query, "5"];
    s.picks = [s.a, s.b, s.fake];
    assert.equal(await command.compareRange(), false);
    assert.match(s.dialogs.at(-1), /0\.5\.0.*main\.wasm/);
    assert.match(s.warnings.at(-1), /大小/);
    // An equal-length substitute must still fail the independent digest check.
    await fs.writeFile(s.fake.fsPath, Buffer.alloc(749631));
    s.values = [query, "5"];
    s.picks = [s.a, s.b, s.fake];
    assert.equal(await command.compareRange(), false);
    assert.match(s.warnings.at(-1), /SHA-256/);
    assert.equal(spawn.mock.callCount(), 0);
    assert.equal(s.panel, undefined);
  });

  test("local display uses the original validator and rejects wrong exit status or duplicate keys", async () => {
    const raw = await fs.readFile(path.join(__dirname, "fixtures/m18/10-ssh/report.json"), "utf8");
    const display = (raw, code) => worker({ rangeReport: { raw, code }, display: true });
    assert.match((await display(raw, 4)).html, /本机计算/);
    await assert.rejects(display(raw, 0), /退出码/);
    await assert.rejects(display(raw.replace("{", '{"verdict":"DIFFERENT",'), 4));
  });
}

if (wasm) {
  test("real 10-ssh local run owns its binding even when the report matches a pinned sample", async t => {
    const s = await setup(t);
    const dir = path.join(__dirname, "fixtures/m18/10-ssh");
    const sample = file(path.join(dir, "report.json"));
    const original = await fs.readFile(path.join(dir, "before.v4"), "utf8");
    const edited = original.replace("Simulated", "Updated");
    assert.notEqual(edited, original);
    await fs.writeFile(s.a.fsPath, edited);
    await fs.copyFile(path.join(dir, "after.v4"), s.b.fsPath);
    s.values = ["192.0.2.0/24 198.51.100.20 tcp 42000 22", "50000"];
    let report;
    s.afterWorker = data => { if (data.display) report = data.rangeReport.raw; };
    assert.equal((await command.compareRange()).counts.lost, "255");
    assert.equal(report, await fs.readFile(sample.fsPath, "utf8"));
    assert.equal(await command.locateRangePacket(), true, s.warnings.join());
    assert.deepEqual(s.selections, [[1, 7, 0, 7, 2], [2, 2, 0, 2, 6]]);
    assert.equal(s.dialogs.length, 3);

    // The same bytes opened externally still require the pinned originals.
    assert.equal((await command.openRangeReport(sample)).counts.lost, "255");
    s.picks = [s.a, s.b];
    assert.equal(await command.locateRangePacket(), false);
    assert.match(s.warnings.at(-1), /摘要不符/);
    assert.equal(s.selections.length, 2);
  });

  test("a clean close and reopen permit replay, while edits expire the local report", async t => {
    const s = await setup(t);
    const clean = await workspace.openTextDocument(s.a);
    clean.version = 9;
    workspace.textDocuments = [clean];
    assert.equal((await command.compareRange()).counts.lost, "4");
    clean.isClosed = true;
    workspace.textDocuments = [];
    s.close(clean);
    assert.equal(await command.locateRangePacket(), true, s.warnings.join());
    workspace.textDocuments = [await workspace.openTextDocument(s.a)];
    assert.equal(await command.locateRangePacket(), true, s.warnings.join());
    assert.equal(s.selections.length, 4);
    s.edit({ document: workspace.textDocuments[0], contentChanges: [{}] });
    assert.match(s.panel.title, /已过期/);
    assert.equal(await command.locateRangePacket(), false);
  });

  test("local receipt reuses the ordered inputs, external receipt asks for both files", async t => {
    const s = await setup(t);
    const receive = { action: "receive", request: "a".repeat(32) };
    assert.equal((await command.compareRange()).counts.lost, "4");
    assert.equal(await s.click(receive), false);
    assert.match(s.prompts.at(-1), /沿用本次比较的两份规则/);
    assert.doesNotMatch(s.prompts.at(-1), /选择/);
    assert.equal(s.dialogs.length, 3);
    await command.openRangeReport(file(path.join(__dirname, "fixtures/m18/09-ports-41/report.json")));
    assert.equal(await s.click(receive), false);
    assert.match(s.prompts.at(-1), /按旧、新顺序选择本地规则/);
  });

  for (const [name, change] of [
    ["trust", async () => { workspace.isTrusted = false; }],
    ["rules", async s => { await fs.appendFile(s.b.fsPath, "\n"); }],
  ]) {
    test("no child launches after a " + name + " change at the end of staging", async t => {
      const s = await setup(t);
      const readdir = fs.readdir;
      let changed = false;
      t.mock.method(fs, "readdir", async (...args) => {
        const entries = await readdir(...args);
        if (!changed && entries.includes("moonrun.exe")) {
          await change(s);
          changed = true;
        }
        return entries;
      });
      const spawn = t.mock.method(cp, "spawn", () => { throw Error("unexpected launch"); });
      assert.equal(await command.compareRange(), false);
      assert.ok(changed);
      assert.equal(spawn.mock.callCount(), 0);
      assert.equal(s.panel, undefined);
    });
  }

  test("trust is rechecked synchronously after the last asynchronous source read", async t => {
    const s = await setup(t);
    const { realpath, readdir } = fs;
    let staged = false;
    t.mock.method(fs, "readdir", async (...args) => {
      const entries = await readdir(...args);
      if (entries.includes("moonrun.exe")) staged = true;
      return entries;
    });
    t.mock.method(fs, "realpath", async (name, ...args) => {
      const resolved = await realpath(name, ...args);
      if (staged && name === s.a.fsPath) workspace.isTrusted = false;
      return resolved;
    });
    const spawn = t.mock.method(cp, "spawn", () => { throw Error("unexpected launch"); });
    assert.equal(await command.compareRange(), false);
    assert.equal(workspace.isTrusted, false);
    assert.match(s.warnings.at(-1), /受信任/);
    assert.equal(spawn.mock.callCount(), 0);
  });

  for (const [field, folder, prefix, text] of [
    ["ctstate", "m19/examples/compare", "ufw-", "192.0.2.10 198.51.100.20 tcp 42000 80-81"],
    ["inIface", "m18/09-ports-41", "", "192.0.2.0/29 198.51.100.20 tcp 42000 21-24"],
  ]) {
    test("real missing " + field + " stays unknown and explains CLI report import", async t => {
      const s = await setup(t);
      const dir = path.join(__dirname, "fixtures", folder);
      await fs.copyFile(path.join(dir, prefix + "before.v4"), s.a.fsPath);
      await fs.copyFile(path.join(dir, prefix + "after.v4"), s.b.fsPath);
      s.values = [text, "50000"];
      const result = await command.compareRange();
      assert.equal(result.counts.unknown, field === "ctstate" ? "2" : "32", s.warnings.join());
      assert.equal(s.panel.options.enableScripts, false);
      assert.match(s.panel.webview.html, new RegExp("CLI.*" + field + ".*compare-range.*打开范围比较报告.*完整的 JSON"));
      if (field === "ctstate") assert.match(s.panel.webview.html, /NEW、ESTABLISHED 或 RELATED/);
      assert.equal(await command.locateRangePacket(), false);
    });
  }

  test("real Wasm and registered command preserve unknown, select both stops and expire on edits", async t => {
    const s = await setup(t);
    const result = await command.compareRange();
    assert.deepEqual(result.counts, { gained: "0", lost: "4", sameVerdict: "0", unknown: "4" }, s.warnings.join());
    assert.match(s.panel.webview.html, /仍有 4 个组合未知/);
    assert.doesNotMatch(s.panel.webview.html, /外部报告|新规则\.v4/);
    assert.equal(await s.click({ action: "point", index: 1, row: 4, column: 0 }), false);
    assert.equal(await s.click({ action: "point", index: 0, row: 1, column: 0 }), true, s.warnings.join());
    assert.match(s.notices.at(-1), /198\.51\.100\.41:42000/);
    assert.deepEqual(s.selections, [[1, 2, 0, 2, 2], [2, 1, 0, 1, 6]]);
    assert.equal(await command.locateRangePacket(), true);
    assert.deepEqual(s.choices.map(c => c.index), [0]);
    assert.deepEqual(s.tasks, ["display", "point", "locate"]);
    assert.equal(s.dialogs.length, 3);
    s.edit({ document: { uri: s.b }, contentChanges: [{}] });
    assert.match(s.panel.title, /已过期/);
    assert.equal(await command.locateRangePacket(), false);
  });

  test("real Wasm at five steps, late rule replacement and no stale selection", async t => {
    const s = await setup(t);
    s.values = [query, "5"];
    const result = await command.compareRange();
    assert.deepEqual(result.counts, { gained: "0", lost: "4", sameVerdict: "4", unknown: "0" }, s.warnings.join());
    s.afterWorker = async () => fs.appendFile(s.b.fsPath, "\n");
    assert.equal(await command.locateRangePacket(), false);
    assert.equal(s.selections.length, 0);
    assert.match(s.panel.title, /已过期/);
  });

  test("real Wasm rejects malformed policy as diagnostics and keeps all unknown read-only", async t => {
    const s = await setup(t);
    s.values = [query, "1"];
    assert.equal((await command.compareRange()).counts.unknown, "8");
    assert.equal(s.panel.options.enableScripts, false);
    await fs.writeFile(s.b.fsPath, "*filter\n!!!\nCOMMIT\n");
    s.picks = [s.a, s.b];
    s.values = [query, "5"];
    assert.deepEqual(await command.compareRange(), { inputError: true });
    assert.match(s.panel.webview.html, /策略输入错误/);
    assert.equal(s.panel.options.enableScripts, false);
  });

  test("real child is cancelled and the private directory disappears before return", async t => {
    const s = await setup(t);
    const spawn = cp.spawn;
    let cwd;
    t.mock.method(cp, "spawn", (exe, args, opts) => {
      cwd = opts.cwd;
      assert.equal(exe, path.join(cwd, "moonrun.exe"));
      assert.equal(opts.shell, false);
      assert.deepEqual(Object.keys(opts.env), ["SystemRoot"]);
      assert.deepEqual(args, ["main.wasm", "--", "compare-range", "before.v4", "after.v4", "query.json", "--family", "ipv4"]);
      const child = spawn(exe, args, opts);
      queueMicrotask(() => s.cancelProgress());
      return child;
    });
    assert.equal(await command.compareRange(), false);
    assert.ok(cwd);
    await assert.rejects(fs.stat(cwd), { code: "ENOENT" });
    assert.equal(s.panel, undefined);
    assert.deepEqual(s.warnings, []);
  });
}
