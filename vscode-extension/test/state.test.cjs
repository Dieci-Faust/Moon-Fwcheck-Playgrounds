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
  onDidChangeTextDocument() {}, onDidCloseTextDocument() {}, onDidSaveTextDocument() {},
  async openTextDocument(uri) {
    const text = await fs.readFile(uri.fsPath, "utf8");
    const lines = text.split(/\r?\n/);
    return { uri, isDirty: false, isClosed: false, getText: () => text,
      lineCount: lines.length, lineAt: i => ({ text: lines[i] }) };
  },
};
const window = {
  createTreeView: () => ({}), withProgress: (_, run) => run(), showWarningMessage() {}, showTextDocument() {},
};
module.exports = {
  __esModule: true, workspace, window, Uri: { file }, FileType: { File: 1 }, FileSystemError: class {},
  EventEmitter: class { fire() {} }, RelativePattern: class {}, Selection: class {},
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
    registerPreview({ subscriptions: [] }, async data => run(data), () => undefined);
    close = command.closePreview;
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
