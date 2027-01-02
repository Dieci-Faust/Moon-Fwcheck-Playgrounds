"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const vscode = require("vscode");

const { commands, languages, window, workspace } = vscode;

function diagnostics(doc) {
  return languages.getDiagnostics(doc.uri).filter(d => d.source === "Moon-Fwcheck");
}

// Activation and background analysis can finish before or after the editor opens.
function waitForCode(doc, code) {
  return new Promise((resolve, reject) => {
    const listener = languages.onDidChangeDiagnostics(check);
    const timer = setTimeout(() => {
      listener.dispose();
      const seen = diagnostics(doc).map(d => d.code);
      reject(new Error("Waiting for " + code + " in " + doc.uri + ", observed " + JSON.stringify(seen)));
    }, 20_000);
    function check() {
      const finding = diagnostics(doc).find(d => d.code === code);
      if (finding) {
        clearTimeout(timer);
        listener.dispose();
        resolve(finding);
      }
    }
    check();
  });
}

function checkRange(doc, range, row, start, end, text) {
  assert.deepEqual(
    [range.start.line, range.start.character, range.end.line, range.end.character],
    [row, start, row, end],
  );
  assert.equal(doc.getText(range), text);
}

async function replaceAll(editor, text) {
  const doc = editor.document;
  const range = new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length));
  assert.ok(await editor.edit(edit => edit.replace(range, text)));
}

async function withDirtyAlias(file, opened, check) {
  const doc = await workspace.openTextDocument(vscode.Uri.file(file));
  opened.push(doc);
  const editor = await window.showTextDocument(doc, { preview: false });
  const original = doc.getText();
  await replaceAll(editor, original + "\n");
  try {
    assert.ok(doc.isDirty);
    await check();
  } finally {
    await window.showTextDocument(doc, { preview: false });
    await commands.executeCommand("workbench.action.files.revert");
    assert.ok(!doc.isDirty);
    assert.equal(doc.getText(), original);
  }
}

// Accept the first item regardless of worker startup time.
async function acceptFirst(command, ...args) {
  let timer;
  let timeout;
  try {
    const result = commands.executeCommand(command, ...args);
    const deadline = new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error(command + " input timed out")), 20000);
      timer = setInterval(() => {
        commands.executeCommand("workbench.action.acceptSelectedQuickOpenItem").then(undefined, reject);
      }, 200);
    });
    return await Promise.race([result, deadline]);
  } finally {
    clearInterval(timer);
    clearTimeout(timeout);
  }
}

async function tracePreset(doc) {
  // The command and editor selection events cross the host boundary separately.
  // Wait for this document's exact range without issuing the trace twice.
  const expected = new vscode.Range(3, 0, 3, 2);
  let listener, timer;
  const selected = new Promise((resolve, reject) => {
    listener = window.onDidChangeTextEditorSelection(({ textEditor, selections }) => {
      if (textEditor.document === doc && selections[0]?.isEqual(expected)) resolve();
    });
    timer = setTimeout(() => {
      const editor = window.activeTextEditor;
      reject(new Error(`Trace selection timed out at ${editor?.document.uri} v${editor?.document.version} ` +
        JSON.stringify(editor?.selection)));
    }, 20000);
  });
  try {
    await Promise.all([acceptFirst("moon-fwcheck.trace"), selected]);
    assert.equal(window.activeTextEditor?.document, doc);
    checkRange(doc, window.activeTextEditor.selection, 3, 0, 2, "-A");
  } finally {
    clearTimeout(timer);
    listener.dispose();
  }
}

async function checkPreviewEdges(dir, opened, column) {
  async function write(name, text) {
    const uri = vscode.Uri.file(path.join(dir, name));
    await fs.writeFile(uri.fsPath, text);
    return uri;
  }
  const drop = "*filter\n:INPUT DROP [0:0]\nCOMMIT\n";
  const nat = "*nat\n:PREROUTING ACCEPT [0:0]\nCOMMIT\n";
  const query = '[{"src":"192.0.2.10","dst":"198.51.100.20","proto":"tcp","sport":42000,"dport":443}]';
  const input = await write("bom.json", "\uFEFF" + query);
  const denied = await write("bom.v4", "\uFEFF" + drop);
  const missing = await write("missing.v4", nat);
  const compare = (a, b, q = input) => commands.executeCommand("moon-fwcheck.compare", a, b, q);
  const jump = (session, target) => commands.executeCommand("moon-fwcheck.previewJump", 0, target, 0, session.id);

  // A prior session left two selected rules visible. Missing locations must
  // never leave a different file masquerading as the new baseline.
  const one = await compare(missing, denied);
  assert.equal(one.summary.undecided, 1);
  for (const target of ["first", "stop"]) {
    assert.equal(await jump(one, target), true);
    assert.ok(column(1, missing).selection.isEmpty);
    const right = column(2, denied);
    checkRange(right.document, right.selection, 1, 0, 6, ":INPUT");
    assert.equal(window.activeTextEditor?.document, right.document);
  }
  const reversed = await commands.executeCommand("moon-fwcheck.swapPreview");
  assert.equal(await jump(reversed, "stop"), true);
  assert.equal(window.activeTextEditor?.document, column(1, denied).document);
  assert.ok(column(2, missing).selection.isEmpty);
  const none = await compare(missing, await write("also-missing.v4", nat));
  assert.equal(none.summary.undecided, 1);
  assert.equal(await jump(none, "stop"), false);

  const fragment = await write("fragment.v4", "-A INPUT -s 192.0.2.1 -j DROP");
  for (const [a, b] of [[fragment, denied], [denied, fragment]]) {
    assert.equal((await compare(a, b)).summary.verdictChanged, 1);
    for (const key of ["gained", "lost"]) {
      assert.deepEqual((await commands.executeCommand("moon-fwcheck.filterPreview", key)).indices, []);
    }
  }

  // An unrelated nat error must remain discoverable even for unchanged INPUT.
  const bad = await write("bad.v4", drop + nat.replace("COMMIT",
    "-A PREROUTING -p tcp --dport BAD🌙 -j ACCEPT\nCOMMIT"));
  const parsed = await compare(denied, bad);
  assert.equal(parsed.summary.same, 1);
  assert.equal(await jump(parsed, "stop"), true);
  const diagnostic = () => commands.executeCommand("moon-fwcheck.previewDiagnostic", "right", 0, parsed.id);
  assert.equal(await diagnostic(), true);
  const editor = column(2, bad);
  checkRange(editor.document, editor.selection, 5, 29, 34, "BAD🌙");
  assert.ok(await commands.executeCommand("moon-fwcheck.swapPreview"));
  const flipped = column(1, bad);
  checkRange(flipped.document, flipped.selection, 5, 29, 34, "BAD🌙");
  assert.equal(window.activeTextEditor?.document, flipped.document, "focus the selected diagnostic");
  assert.ok(column(2, denied).selection.isEmpty, "a diagnostic must not restore the prior packet");

  const doubleRule = await write("double.v4", "\uFEFF\uFEFF" + drop);
  const doubleQuery = await write("double.json", "\uFEFF\uFEFF" + query);
  for (const uri of [doubleRule, doubleQuery]) {
    const attempt = () => uri === doubleRule ? compare(doubleRule, fragment) : compare(denied, fragment, doubleQuery);
    assert.equal(await attempt(), false, "reject repeated BOM on disk");
    opened.push(await workspace.openTextDocument(uri));
    assert.equal(await attempt(), false, "reject repeated BOM with an open buffer");
  }
  assert.equal(await diagnostic(), false, "expired diagnostics cannot navigate");
  console.log("PASS preview: missing spans, implicit ACCEPT, parse locations and repeated BOM");
}

// Observe actual notifications from VS Code. A command that reads the files
// while they differ could invalidate the preview itself and hide a dead watcher.
async function externalChange(watcher, file, write) {
  const listeners = [];
  let timer;
  const notified = new Promise((resolve, reject) => {
    const observe = uri => { if (path.relative(file, uri.fsPath) === "") resolve(); };
    listeners.push(watcher.onDidCreate(observe), watcher.onDidChange(observe), watcher.onDidDelete(observe));
    timer = setTimeout(() => reject(new Error("No file notification for " + file)), 10000);
  });
  try {
    await Promise.all([notified, write()]);
  } finally {
    clearTimeout(timer);
    listeners.forEach(listener => listener.dispose());
  }
}

async function checkPreviewFiles(opened) {
  const dir = process.env.FWCHECK_WATCH_DIR;
  const alias = path.join(path.dirname(dir), "alias");
  await fs.symlink(dir, alias, "junction"); // Directory symlink on POSIX.
  const uri = name => vscode.Uri.file(path.join(dir, name));
  const before = uri("rules.v4"), after = uri("after.v4"), packets = uri("query.json");
  const deny = "*filter\n:INPUT DROP [0:0]\nCOMMIT\n", allow = deny.replace("DROP", "ACCEPT");
  const query = { src: "192.0.2.1", dst: "198.51.100.1", proto: "udp", sport: 42000, dport: 53 };
  await fs.writeFile(before.fsPath, deny);
  await fs.writeFile(after.fsPath, allow);
  await fs.writeFile(packets.fsPath, JSON.stringify(query));
  const compare = (b = after) => commands.executeCommand("moon-fwcheck.compare", before, b, packets);
  const jump = result => commands.executeCommand("moon-fwcheck.previewJump", 0, "stop", undefined, result.id);

  // The volume may be case-sensitive or insensitive on the same OS.
  const otherCase = uri("RULES.v4");
  let independent = true;
  try {
    await fs.writeFile(otherCase.fsPath, allow, { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    independent = false;
  }
  const byCase = await compare(otherCase);
  if (independent) assert.equal(byCase.summary.verdictChanged, 1);
  else assert.equal(byCase, false, "case aliases cannot act as different rule snapshots");
  await fs.link(before.fsPath, uri("linked.v4").fsPath);
  await fs.copyFile(before.fsPath, uri("copy.v4").fsPath);
  assert.equal((await compare(uri("copy.v4"))).summary.same, 1, "independent byte-identical files are valid");
  assert.equal(await compare(uri("linked.v4")), false, "same file through a hard link");
  const linked = path.join(alias, "rules.v4");
  assert.equal(await compare(vscode.Uri.file(linked)), false, "same file through a directory alias");
  const original = await compare();
  assert.equal(original.summary.verdictChanged, 1);
  await withDirtyAlias(linked, opened, async () => {
    assert.equal(await jump(original), false, "a dirty alias invalidates the previous pair");
    assert.equal(await compare(), false, "do not silently compare saved bytes under another name");
  });

  // Replace a closed input, then restore the original bytes AND file identity.
  // Wait for a second notification before restoring so the two writes cannot
  // be coalesced into a single notification for the already-restored file.
  const backup = uri("backup.json").fsPath, replacement = uri("replacement.json").fsPath;
  await fs.link(packets.fsPath, backup);
  await fs.writeFile(replacement, JSON.stringify([query, query]));
  const watcher = workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), "*"));
  try {
    const fresh = await compare();
    assert.equal(fresh.summary.verdictChanged, 1, "reverting an alias removes the conflict");
    // Establish that the directory is being observed before the one rename.
    const probe = uri("probe.txt").fsPath;
    await externalChange(watcher, probe, () => fs.writeFile(probe, "ready"));
    await externalChange(watcher, packets.fsPath, () => fs.rename(replacement, packets.fsPath));
    const marker = uri("barrier.txt").fsPath;
    await externalChange(watcher, marker, () => fs.writeFile(marker, "ready"));
    await fs.rename(backup, packets.fsPath);
    assert.equal(await jump(fresh), false, "a restored file must not revive a preview invalidated by the watcher");
    const refreshed = await commands.executeCommand("moon-fwcheck.refreshPreview");
    assert.equal(refreshed.summary.verdictChanged, 1);
    assert.equal(await jump(refreshed), true, "refresh restores navigation");
    await commands.executeCommand("moon-fwcheck.closePreview");
  } finally {
    watcher.dispose();
  }
  console.log("PASS installed preview: aliases, external replacement, refresh and " +
    (independent ? "case-sensitive" : "case-insensitive") + " volume");
}

async function checkPreview(opened, empty) {
  // Copy only the two rules and queries. No report or companion file is present.
  const dir = await fs.mkdtemp(path.join(process.env.FWCHECK_TEST_WORKSPACE, "预览 # "));
  async function copy(source, name) {
    const uri = vscode.Uri.file(path.join(dir, name));
    await fs.copyFile(path.join(process.env.FWCHECK_TEST_WORKSPACE, source, name), uri.fsPath);
    return uri;
  }
  const source = empty ? "双版 # 1" : "策略 # 2";
  const before = await copy(source, "before.v4"), after = await copy(source, "after.v4");
  const packets = await copy("双版 # 1", "packets.json");
  const compare = (input = packets) => commands.executeCommand("moon-fwcheck.compare", before, after, input);
  const filter = kind => commands.executeCommand("moon-fwcheck.filterPreview", kind);
  const jump = (session, index, target, step) =>
    commands.executeCommand("moon-fwcheck.previewJump", index, target, step, session.id);
  function column(number, uri) {
    const editor = window.visibleTextEditors.find(e => e.viewColumn === number);
    assert.ok(editor && path.relative(uri.fsPath, editor.document.fileName) === "", uri.fsPath);
    if (!opened.includes(editor.document)) opened.push(editor.document);
    return editor;
  }
  function selected(number, uri, line, text = "-A") {
    const editor = column(number, uri);
    checkRange(editor.document, editor.selection, line - 1, 0, text.length, text);
    return editor;
  }

  if (empty) {
    assert.equal(workspace.workspaceFolders, undefined);
    const session = await compare();
    assert.deepEqual(session.summary, { verdictChanged: 2, pathChanged: 1, same: 1, undecided: 0 });
    const paths = await filter("pathChanged");
    assert.equal(paths.id, session.id);
    assert.deepEqual(paths.indices, [3]);
    assert.equal(await jump(paths, 3, "first"), true);
    selected(1, before, 6);
    selected(2, after, 6);
    assert.equal(await jump(paths, 3, "right", 1), true);
    selected(2, after, 7);
    assert.equal(await jump(paths, 3, "stop"), true);
    selected(1, before, 6);
    selected(2, after, 8);
    const all = await acceptFirst("moon-fwcheck.filterPreview", { label: "停止位置" });
    assert.deepEqual(all.indices, [0, 1, 2, 3], "view title receives a focused row, not a filter key");
    assert.deepEqual((await filter("lost")).indices, [0, 2]);
    assert.equal(await jump(all, 0, "right", 1), true);
    selected(2, after, 7);
    const swapped = await commands.executeCommand("moon-fwcheck.swapPreview");
    assert.equal(window.activeTextEditor?.document, selected(1, after, 7).document, "focus the selected step");
    assert.ok(column(2, before).selection.isEmpty, "do not revive the hidden #4 after selecting a step of #1");
    assert.equal(await jump(swapped, 3, "stop"), true);
    assert.deepEqual((await filter("gained")).indices, [0, 2]);
    const reset = await commands.executeCommand("moon-fwcheck.swapPreview");
    assert.ok(column(1, before).selection.isEmpty && column(2, after).selection.isEmpty);
    await fs.appendFile(packets.fsPath, "\n");
    assert.equal(await jump(reset, 3, "first"), false, "on-disk JSON changes invalidate both sides");
    console.log("PASS empty window: preview activation, original index, divergence, step and both stops");
    return;
  }

  assert.equal(workspace.workspaceFolders?.length, 1);
  const rules = await workspace.openTextDocument(before);
  opened.push(rules);
  await window.showTextDocument(rules, { preview: false });
  assert.equal(await commands.executeCommand("moon-fwcheck.importPackets", packets), true);
  const four = await compare("imported");
  assert.deepEqual(four.summary, { verdictChanged: 0, pathChanged: 0, same: 4, undecided: 0 });
  const doc = await workspace.openTextDocument(packets);
  opened.push(doc);
  const input = await window.showTextDocument(doc, { preview: false });
  const queries = JSON.parse(doc.getText());
  const ssh = { ...queries[3], src: "192.0.2.128" };
  await replaceAll(input, JSON.stringify([...queries, ssh, ssh]));
  assert.ok(doc.isDirty);
  assert.equal(await jump(four, 3, "stop"), false, "editing imported JSON must invalidate the preview");
  const six = await commands.executeCommand("moon-fwcheck.refreshPreview");
  assert.notEqual(six.id, four.id);
  assert.deepEqual(six.summary, { verdictChanged: 2, pathChanged: 0, same: 4, undecided: 0 });
  assert.deepEqual((await filter("lost")).indices, [4, 5]);
  assert.equal(await jump(six, 4, "stop"), true);
  selected(1, before, 8);
  selected(2, after, 3, ":INPUT");

  const swapped = await commands.executeCommand("moon-fwcheck.swapPreview");
  assert.notEqual(swapped.id, six.id);
  selected(1, after, 3, ":INPUT");
  selected(2, before, 8);
  assert.equal(await jump(six, 4, "stop"), false, "rows from the previous direction must expire");
  assert.deepEqual((await filter("gained")).indices, [4, 5]);
  assert.equal(await jump(swapped, 5, "stop"), true);
  selected(1, after, 3, ":INPUT");
  const original = selected(2, before, 8);
  await replaceAll(original, "# unsaved\n" + original.document.getText());
  assert.equal(await jump(swapped, 5, "left", 0), false, "editing one side invalidates the other");
  const edited = await compare();
  assert.equal(await jump(edited, 4, "stop"), true);
  selected(1, before, 9);
  selected(2, after, 3, ":INPUT");
  await commands.executeCommand("moon-fwcheck.closePreview");
  assert.equal(await jump(edited, 4, "stop"), false);
  assert.deepEqual((await fs.readdir(dir)).sort(), ["after.v4", "before.v4", "packets.json"]);
  assert.deepEqual(JSON.parse(await fs.readFile(packets.fsPath, "utf8")), queries);
  assert.ok(doc.isDirty && rules.isDirty, "preview must not save any inputs");
  await checkPreviewEdges(dir, opened, column);

  const valid = await compare();
  assert.ok(valid);
  const tooMany = vscode.Uri.file(path.join(dir, "65.json"));
  await fs.writeFile(tooMany.fsPath, JSON.stringify(Array(65).fill(ssh)));
  assert.equal(await compare(tooMany), false, "no partial results for an oversized batch");
  assert.equal(await jump(valid, 4, "stop"), false, "a failed replacement must expire old rows");

  await window.showTextDocument(rules, { preview: false, viewColumn: 1 });
  const json = await window.showTextDocument(doc, { preview: false });
  await replaceAll(json, JSON.stringify([{ ...ssh, inIface: "lan0" }]));
  assert.equal(await commands.executeCommand("moon-fwcheck.importPackets", packets), true);
  assert.equal(await compare("imported"), false, "never drop an imported interface condition");
  console.log("PASS workspace: imported JSON, unsaved inputs, duplicate rows, swap and stale jumps");
}

async function checkReplay(opened) {
  const dir = path.join(process.env.FWCHECK_TEST_WORKSPACE, "双版 # 1");
  const manifest = vscode.Uri.file(path.join(dir, "replay.json"));
  const open = () => commands.executeCommand("moon-fwcheck.replay", manifest);
  const jump = (target, step) => commands.executeCommand("moon-fwcheck.replayJump", 3, target, step);
  const find = (name, column) => window.visibleTextEditors.find(e =>
    e.viewColumn === column && path.relative(path.join(dir, name), e.document.fileName) === "");
  assert.equal(await open(), true, "the installed engine must reproduce all three runs");
  assert.equal(await commands.executeCommand("moon-fwcheck.replayJump", 3, "first", 0, "stale"), false);
  assert.equal(await jump("first"), true);
  const left = find("before.v4", 1), right = find("after.v4", 2);
  assert.ok(left && right);
  opened.push(left.document, right.document);
  checkRange(left.document, left.selection, 5, 0, 2, "-A");
  checkRange(right.document, right.selection, 5, 0, 2, "-A");
  assert.equal(await jump("right", 1), true);
  checkRange(right.document, right.selection, 6, 0, 2, "-A");
  assert.equal(await jump("stop"), true);
  checkRange(left.document, left.selection, 5, 0, 2, "-A");
  checkRange(right.document, right.selection, 7, 0, 2, "-A");

  // The selected side is unchanged, but the other editor now contains new lines.
  const original = left.document.getText();
  await replaceAll(left, "# unsaved\n" + original);
  assert.equal(await jump("right", 0), false);
  checkRange(right.document, right.selection, 7, 0, 2, "-A");
  await replaceAll(left, original);
  if (left.document.isDirty) await left.document.save();
  const outside = await fs.mkdtemp(path.join(process.env.FWCHECK_TEST_WORKSPACE, "报告别名 # "));
  const hardLink = path.join(outside, "extra.json");
  const alias = path.join(outside, "report");
  await fs.link(path.join(dir, "packets.json"), hardLink);
  await fs.symlink(dir, alias, "junction");
  for (const file of [hardLink, path.join(alias, "packets.json")]) {
    assert.equal(await open(), true);
    await withDirtyAlias(file, opened, async () => {
      assert.equal(await jump("stop"), false, "dirty evidence outside the report directory blocks navigation");
      assert.equal(await open(), false, "a dirty alias must also block reopening the saved report");
    });
  }
  assert.equal(await open(), true);
  await fs.appendFile(path.join(dir, "after.v4"), "# changed on disk\n");
  assert.equal(await jump("first"), false);
  assert.equal(await open(), false, "changed snapshots must not load");
  console.log("PASS installed replay: both columns, first difference, steps, stops and stale snapshots");
}

async function checkPolicy(opened) {
  const dir = path.join(process.env.FWCHECK_TEST_WORKSPACE, "策略 # 2");
  const manifest = path.join(dir, "policy.json");
  const digest = text => createHash("sha256").update(text).digest("hex");
  const original = await fs.readFile(manifest);
  const open = () => commands.executeCommand("moon-fwcheck.replay", vscode.Uri.file(manifest));
  const jump = (target, fingerprint = digest(original)) =>
    commands.executeCommand("moon-fwcheck.replayJump", 0, target, undefined, fingerprint);
  const find = name => window.visibleTextEditors.find(e =>
    path.relative(path.join(dir, name), e.document.fileName) === "");

  assert.equal(await open(), true, "verify the policy and the representative traces");
  const nested = await fs.readFile(path.join(dir, "replay.json"));
  assert.equal(await jump("first", digest(nested)), false, "plain replay cannot target a policy session");
  assert.equal(await jump("first"), true);
  const left = find("before.v4"), right = find("after.v4");
  assert.ok(left && right && left.viewColumn !== right.viewColumn);
  opened.push(left.document, right.document);
  checkRange(left.document, left.selection, 7, 0, 2, "-A");
  checkRange(right.document, right.selection, 7, 0, 2, "-A");
  assert.equal(await jump("stop"), true);
  checkRange(left.document, left.selection, 7, 0, 2, "-A");
  checkRange(right.document, right.selection, 2, 0, 6, ":INPUT");

  const requirements = await workspace.openTextDocument(vscode.Uri.file(path.join(dir, "requirements.json")));
  opened.push(requirements);
  const editor = await window.showTextDocument(requirements, { preview: false });
  await replaceAll(editor, "[]");
  assert.equal(await jump("stop"), false, "an unsaved requirement invalidates navigation");
  await commands.executeCommand("workbench.action.files.revert");
  assert.equal(await open(), true);

  // Updating the manifest must not let a forged range conclusion pass.
  const file = path.join(dir, "projection.json");
  const projection = JSON.parse(await fs.readFile(file, "utf8"));
  assert.equal(projection.checks[0].src, "192.0.2.0/24");
  assert.equal(projection.checks[0].before.status, "PROVEN");
  assert.equal(projection.checks[0].after.status, "VIOLATED");
  assert.equal(projection.packets[0].src, "192.0.2.128");
  projection.checks[0].after.status = "PROVEN";
  const changed = JSON.stringify(projection) + "\n";
  await fs.writeFile(file, changed);
  assert.equal(await jump("first"), false, "a changed projection blocks stale navigation");
  const data = JSON.parse(original);
  data.sha256["projection.json"] = digest(changed);
  await fs.writeFile(manifest, JSON.stringify(data));
  assert.equal(await open(), false, "projected statuses must be reproduced independently");
  console.log("PASS installed policy: counterexample, default policy, dirty requirements and forged summary");
}

async function checkRegressions(opened) {
  const dir = path.join(process.env.FWCHECK_TEST_WORKSPACE, "回归 # 4");
  const file = name => path.join(dir, name);
  const digest = bytes => createHash("sha256").update(bytes).digest("hex");
  const root = await fs.readFile(file("regressions.json"));
  const original = await fs.readFile(file("policy.json"));
  const open = (name = "regressions.json") => commands.executeCommand("moon-fwcheck.replay", vscode.Uri.file(file(name)));
  const jump = (witness, fingerprint = digest(root), target = "stop") =>
    commands.executeCommand("moon-fwcheck.replayJump", 0, target, undefined, fingerprint, witness);
  const find = name => window.visibleTextEditors.find(e => path.relative(file(name), e.document.fileName) === "");

  assert.equal(await open(), true);
  assert.equal(await jump("regression", digest(original)), false, "v1 rows must not target a regression session");
  assert.equal(await jump("representative"), true);
  const left = find("before.v4"), right = find("after.v4");
  assert.ok(left && right && left.viewColumn !== right.viewColumn);
  opened.push(left.document, right.document);
  // .0 already failed. .2 was accepted by line 3 in the same snapshot.
  checkRange(left.document, left.selection, 1, 0, 6, ":INPUT");
  checkRange(right.document, right.selection, 1, 0, 6, ":INPUT");
  assert.equal(await jump("regression"), true);
  checkRange(left.document, left.selection, 2, 0, 2, "-A");
  checkRange(right.document, right.selection, 1, 0, 6, ":INPUT");
  assert.match(left.document.lineAt(2).text, /192\.0\.2\.2\/31.*ACCEPT/);
  assert.equal(await jump("regression", digest(root), "first"), true);
  checkRange(left.document, left.selection, 2, 0, 2, "-A");
  checkRange(right.document, right.selection, 1, 0, 6, ":INPUT");

  const nested = await workspace.openTextDocument(vscode.Uri.file(file("regression/packets.json")));
  opened.push(nested);
  const editor = await window.showTextDocument(nested, { preview: false });
  await replaceAll(editor, "[]");
  assert.equal(await jump("representative"), false, "dirty child evidence invalidates the entire report");
  await commands.executeCommand("workbench.action.files.revert");
  assert.equal(await open(), true);

  // Rehash a selection falsely attributing the existing failure to this change.
  const selection = JSON.parse(await fs.readFile(file("selection.json")));
  assert.equal(selection.packets[0].src, "192.0.2.2");
  selection.packets[0].src = "192.0.2.0";
  selection.selections[0].beforeRegionIndex = 0;
  const changed = JSON.stringify(selection) + "\n";
  await fs.writeFile(file("selection.json"), changed);
  assert.equal(await jump("regression"), false, "stale selection must block regression navigation");
  const data = JSON.parse(root);
  data.sha256["selection.json"] = digest(changed);
  await fs.writeFile(file("regressions.json"), JSON.stringify(data));
  assert.equal(await open(), false, "rehashing a wrong witness must not validate the report");
  assert.equal(await open("policy.json"), true, "the original v1 policy still opens independently");
  assert.equal(await jump("regression", digest(original)), false, "v1 cannot substitute the representative");
  assert.equal(await jump("representative", digest(original)), true);
  const old = find("before.v4");
  checkRange(old.document, old.selection, 1, 0, 6, ":INPUT");
  console.log("PASS installed regression: .0 and .2, both stops, stale files and independent policy v1");
}

async function checkCapture(opened) {
  const dir = path.join(process.env.FWCHECK_TEST_WORKSPACE, "记录 # 3");
  const file = path.join(dir, "capture.json");
  const fingerprint = createHash("sha256").update(await fs.readFile(file)).digest("hex");
  const open = (target = file) => commands.executeCommand("moon-fwcheck.replay", vscode.Uri.file(target));
  const jump = (number, target, hash) =>
    commands.executeCommand("moon-fwcheck.replayJump", number - 1, target, undefined, hash);
  const find = (batch, name) => {
    const editor = window.visibleTextEditors.find(e =>
      path.relative(path.join(dir, batch, name), e.document.fileName) === "");
    assert.ok(editor, "Expected " + batch + "/" + name);
    if (!opened.includes(editor.document)) opened.push(editor.document);
    return editor;
  };

  assert.equal(await open(), true);
  assert.equal(await jump(2, "first", fingerprint), true);
  const left6 = find("batch-03", "before.v6"), right6 = find("batch-03", "after.v6");
  checkRange(left6.document, left6.selection, 2, 0, 2, "-A");
  checkRange(right6.document, right6.selection, 2, 0, 2, "-A");
  assert.match(left6.document.lineAt(2).text, /udp.*53.*ACCEPT/);
  assert.match(right6.document.lineAt(2).text, /udp.*53.*DROP/);

  // The second IPv4 batch and the IPv6 batch both start with local index zero.
  assert.equal(await jump(66, "first", fingerprint), true);
  const left4 = find("batch-02", "before.v4"), right4 = find("batch-02", "after.v4");
  checkRange(left4.document, left4.selection, 5, 0, 2, "-A");
  checkRange(right4.document, right4.selection, 5, 0, 2, "-A");
  assert.equal(await jump(66, "stop", fingerprint), true);
  checkRange(left4.document, left4.selection, 5, 0, 2, "-A");
  checkRange(right4.document, right4.selection, 7, 0, 2, "-A");

  assert.equal(await open(path.join(dir, "batch-03", "replay.json")), true);
  assert.equal(await jump(1, "first", fingerprint), false, "root row must not target a batch");
  assert.equal(await jump(1, "stop"), true);
  const local = find("batch-03", "after.v6");
  checkRange(local.document, local.selection, 2, 0, 2, "-A");
  assert.equal(await jump(2, "stop"), false, "standalone batch uses local numbering");

  assert.equal(await open(), true);
  const edited = await window.showTextDocument(local.document, { viewColumn: local.viewColumn, preview: false });
  await replaceAll(edited, "# unsaved\n" + local.document.getText());
  assert.equal(await jump(66, "first", fingerprint), false, "a dirty sibling batch must invalidate the capture");
  await commands.executeCommand("workbench.action.files.revert");
  assert.equal(await open(), true);
  await fs.appendFile(path.join(dir, "batch-01", "analysis.sarif"), " ");
  assert.equal(await jump(2, "first", fingerprint), false, "a changed sibling report blocks navigation");
  assert.equal(await open(), false, "reject the entire capture when a batch is invalid");
  console.log("PASS installed capture: physical #2 and #66, standalone IPv6 and stale cross-batch evidence");
}

async function checkRangeReport(dir, opened) {
  // No companion files, CLI or workspace are needed. Observe the actual
  // webview tab instead of asking the extension to recheck its own state.
  const name = "范围 # 7.json";
  const file = path.join(dir, name);
  const fixtures = path.join(process.env.FWCHECK_BUILD, "test", "fixtures", "m18");
  const choose = (report = file) => commands.executeCommand("moon-fwcheck.openRangeReport", vscode.Uri.file(report));
  async function locate(sample, index, ext, leftLine, rightLine, declaration) {
    const before = vscode.Uri.file(path.join(dir, "原版." + ext));
    const after = vscode.Uri.file(path.join(dir, "候选." + ext));
    await fs.copyFile(path.join(fixtures, sample, "before." + ext), before.fsPath);
    await fs.copyFile(path.join(fixtures, sample, "after." + ext), after.fsPath);
    const digest = createHash("sha256").update(await fs.readFile(file)).digest("hex");
    const jump = (i = index, sha = digest, a = before, b = after) =>
      commands.executeCommand("moon-fwcheck.locateRangePacket", i, sha, a, b);
    assert.equal(await jump(index, "0".repeat(64)), false, "wrong report");
    assert.equal(await jump(index, digest, after, before), false, "swapped rules");
    if (ext === "v6") assert.equal(await jump(2), false, "unknown cell");
    assert.equal(await jump(), true, sample);
    const find = uri => window.visibleTextEditors.find(e => e.document.uri.toString() === uri.toString());
    const left = find(before), right = find(after);
    assert.ok(left && right);
    opened.push(left.document, right.document);
    assert.notEqual(left.viewColumn, right.viewColumn);
    checkRange(left.document, left.selection, leftLine - 1, 0, 2, "-A");
    checkRange(right.document, right.selection, rightLine - 1, 0, declaration.length, declaration);
    const alias = path.join(dir, "另一条路径." + ext);
    await fs.link(before.fsPath, alias);
    await withDirtyAlias(alias, opened, async () => {
      assert.equal(await jump(), false, "unsaved rule alias");
    });
    console.log("PASS installed M18", sample, "trusted pair and both selections", leftLine, rightLine);
  }
  async function waitForTab(label) {
    for (let i = 0; i < 100; i++) {
      const tab = window.tabGroups.all.flatMap(g => g.tabs).find(t =>
        t.input instanceof vscode.TabInputWebview && t.label === "范围比较 · " + label);
      if (tab) return tab;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail("Missing range report tab " + label);
  }
  await fs.copyFile(path.join(fixtures, "05-budget-7", "report.json"), file);
  const result = await choose();
  assert.deepEqual(result.counts, { gained: "0", lost: "1", sameVerdict: "1", unknown: "1" });
  await waitForTab(name);
  await locate("05-budget-7", 1, "v6", 7, 4, ":FORWARD");
  await fs.appendFile(file, "\n");
  await waitForTab("已过期");
  await fs.copyFile(path.join(fixtures, "10-ssh", "report.json"), file);
  assert.equal((await choose()).counts.lost, "255");
  await waitForTab(name);
  await locate("10-ssh", 0, "v4", 8, 3, ":INPUT");
  const alias = path.join(dir, "range-alias.json");
  await fs.link(file, alias);
  await withDirtyAlias(alias, opened, async () => {
    await waitForTab("已过期");
    assert.equal(await choose(), false);
  });
  assert.equal((await choose()).cells[0].kind, "lost");
  if (process.env.FWCHECK_WINDOW === "empty") {
    // Use the installed extension and the original report digests. Cell 3
    // occurs in all three documents, but only two can confirm a gain.
    const sample = budget => path.join(fixtures, budget, "report.json");
    const early = await choose(sample("07-ports-12"));
    assert.deepEqual([early.firstGained, early.firstLost], [null, null]);
    const partial = sample("08-ports-13");
    const some = await choose(partial);
    const gain = { index: 3, steps: 13 };
    assert.deepEqual([some.firstGained, some.firstLost], [gain, null]);
    const full = sample("09-ports-41");
    const [before, after] = ["before.v4", "after.v4"].map(f => vscode.Uri.file(path.join(path.dirname(full), f)));
    const locatePoint = async (report, index, row, column, a = before, b = after) =>
      commands.executeCommand("moon-fwcheck.locateRangePoint", index, row, column,
        createHash("sha256").update(await fs.readFile(report)).digest("hex"), a, b);
    assert.equal(await locatePoint(partial, 5, 3, 1), false, "no point replay for an unknown cell");
    const complete = await choose(full);
    assert.deepEqual([complete.firstGained, complete.firstLost], [gain, { index: 5, steps: 20 }]);
    const locateCell = async (index, report) => commands.executeCommand("moon-fwcheck.locateRangePacket", index,
      createHash("sha256").update(await fs.readFile(report)).digest("hex"), before, after);
    assert.equal(await locateCell(3, partial), false, "the same number cannot authorize another report");
    const { indices } = complete.matrix;
    assert.deepEqual([indices[0][3], indices[2][1], indices[2][3]], [3, 5, 7]);
    assert.equal(await locatePoint(partial, 3, 1, 3), false, "different report, same known cell");
    assert.equal(await locatePoint(full, 5, 2, 3), false, "coordinate belongs to cell 7");
    assert.equal(await locatePoint(full, 7, 2, 3, after, before), false, "reversed files despite identical paths");
    for (const [index, tokens, row, column] of [
      [indices[0][3], [":INPUT", "-A"]], [indices[2][1], ["-A", ":INPUT"]],
      [5, ["-A", ":INPUT"], 3, 1], [7, [":INPUT", ":INPUT"], 2, 3],
    ]) {
      assert.equal(row === undefined ? await locateCell(index, full) : await locatePoint(full, index, row, column), true);
      const editors = [before, after].map(uri =>
        window.visibleTextEditors.find(e => e.document.uri.toString() === uri.toString()));
      assert.notEqual(editors[0].viewColumn, editors[1].viewColumn);
      editors.forEach(({ document, selection }, i) => {
        opened.push(document);
        checkRange(document, selection, tokens[i] === "-A" ? 2 : 1, 0, tokens[i].length, tokens[i]);
      });
    }
    console.log("PASS installed P16: original cells 3 and 5, both verdicts, cross-report digest rejected");
    console.log("PASS installed P17: .3:22 and .2:24 both selections, unknown, order and membership checked");
  }
  const fixed = path.join(dir, "关联状态 # 1.json");
  await fs.copyFile(path.join(fixtures, "../m19/related-compact.json"), fixed);
  assert.equal(JSON.parse(await fs.readFile(fixed, "utf8")).format, "fwcheck-range-steps-v1");
  const related = await choose(fixed);
  assert.equal(related.ctstate, "RELATED");
  assert.equal(await commands.executeCommand("moon-fwcheck.locateRangePoint", 0, 0, 1,
    createHash("sha256").update(await fs.readFile(fixed)).digest("hex"), vscode.Uri.file(file), vscode.Uri.file(file)), false);
  assert.deepEqual(related.cells, [{ kind: "lost", count: "2" }]);
  await waitForTab(path.basename(fixed));
  await fs.appendFile(fixed, "\n");
  await waitForTab("已过期");
  assert.equal((await choose()).counts.lost, "255");
  await window.tabGroups.close(await waitForTab(name));
  console.log("PASS installed range reports: M18, compact M19, stale bytes and unsaved hard-link edit");
}

exports.run = async () => {
  const extension = vscode.extensions.getExtension("dieci-faust.moon-fwcheck");
  assert.ok(extension, "The installed Moon-Fwcheck extension was not found");
  // The runner removes the entire test workspace after the host releases its watchers.
  const dir = await fs.mkdtemp(path.join(process.env.FWCHECK_TEST_WORKSPACE, "Moon 标点 # "));
  const opened = [];
  async function open(family, text) {
    const file = path.join(dir, "同名 规则 # 1." + family);
    await fs.writeFile(file, text, "utf8");
    const doc = await workspace.openTextDocument(vscode.Uri.file(file));
    opened.push(doc);
    await window.showTextDocument(doc, { preview: false });
    assert.equal(doc.languageId, "moon-fwcheck-" + family);
    return doc;
  }

  try {
    if (process.env.FWCHECK_WINDOW === "empty") {
      await checkPreview(opened, true);
      await checkRangeReport(dir, opened);
      return;
    }
    const rules = rule => "*filter\r\n:INPUT DROP [0:0]\r\n" + rule + "\r\nCOMMIT\r\n";
    const ipv4 = await open("v4", "\uFEFF" + rules(
      '-A INPUT -m comment --comment "🌙" -p tcp --dport BAD🌙 -j DROP',
    ));
    assert.equal(ipv4.eol, vscode.EndOfLine.CRLF);
    // No command or explicit activation. Opening a file must trigger analysis.
    const badPort = await waitForCode(ipv4, "PARSE006");
    assert.ok(extension.isActive);
    assert.ok((await commands.getCommands()).includes("moon-fwcheck.compareRange"));
    assert.equal(await commands.executeCommand("moon-fwcheck.compareRange", { executable: "other.exe" }), false);
    assert.equal(badPort.severity, vscode.DiagnosticSeverity.Error);
    // The first emoji shifts the start, and the second changes the length.
    checkRange(ipv4, badPort.range, 2, 50, 55, "BAD🌙");
    const partial = await waitForCode(ipv4, "FW008");
    const bom = ipv4.getText().startsWith("\uFEFF") ? 1 : 0;
    checkRange(ipv4, partial.range, 0, bom, bom + 7, "*filter");

    const ipv6 = await open("v6", rules(
      "-A INPUT -s 2001:db8::/32 -p tcp --dport 80 -j ACCEPT\r\n" +
      "\t-A INPUT -s 2001:db8:1::/48 -p tcp --dport 80 -j DROP",
    ));
    const shadow = await waitForCode(ipv6, "FW001");
    assert.equal(shadow.severity, vscode.DiagnosticSeverity.Warning);
    assert.match(shadow.message, /第 4 行不会生效.*第 3 行/);
    assert.deepEqual(diagnostics(ipv6).map(d => d.code), ["FW001"]);
    checkRange(ipv6, shadow.range, 3, 1, 3, "-A");
    assert.equal(shadow.relatedInformation?.length, 1);
    const related = shadow.relatedInformation[0].location;
    assert.equal(related.uri.toString(), ipv6.uri.toString());
    checkRange(ipv6, related.range, 2, 0, 2, "-A");
    const active = window.activeTextEditor;
    assert.equal(active.document, ipv6);
    active.selection = new vscode.Selection(shadow.range.start, shadow.range.start);
    await commands.executeCommand("moon-fwcheck.related");
    assert.equal(window.activeTextEditor.document, ipv6);
    checkRange(ipv6, window.activeTextEditor.selection, 2, 0, 2, "-A");
    await commands.executeCommand("moon-fwcheck.related");
    checkRange(ipv6, active.selection, 3, 1, 3, "-A");
    for (const line of [2, 3]) {
      const providers = await commands.executeCommand("vscode.executeHoverProvider", ipv6.uri,
        new vscode.Position(line, 20));
      const md = providers.flatMap(hover => hover.contents).find(content =>
        content.value?.includes("command:moon-fwcheck.locate"));
      assert.ok(md, "both whole rule lines should offer direct navigation");
      assert.match(md.value, /2001:db8::\/32.*ACCEPT/);
      assert.match(md.value, /2001:db8:1::\/48.*DROP/);
    }
    const lenses = await commands.executeCommand("vscode.executeCodeLensProvider", ipv6.uri);
    const lens = lenses.find(l => l.command?.command === "moon-fwcheck.locate");
    assert.ok(lens?.command.title.includes("第 3 行"));
    const locate = () => commands.executeCommand(lens.command.command, ...lens.command.arguments);
    assert.equal(await locate(), true);
    checkRange(ipv6, active.selection, 2, 0, 2, "-A");
    await commands.executeCommand("moon-fwcheck.inspect");
    const packets = vscode.Uri.file(path.join(dir, "数据包.json"));
    const one = { src: "2001:db8:1::10", dst: "2001:db8:2::20", proto: "tcp", sport: 49152, dport: 80 };
    const load = () => commands.executeCommand("moon-fwcheck.importPackets", packets);
    await fs.writeFile(packets.fsPath, JSON.stringify([one, { ...one, dport: 53 }, one]));
    assert.equal(await load(), true);
    await fs.writeFile(packets.fsPath, JSON.stringify([one, { ...one, dport: -1 }]));
    assert.equal(await load(), false);
    assert.deepEqual(diagnostics(ipv6).map(d => d.code), ["FW001"]);
    console.log("PASS installed inspector: warning, hover, code lens, two-way navigation and JSON batches");

    assert.deepEqual(diagnostics(ipv4).map(d => d.code).sort(), ["FW008", "PARSE006"]);
    const editor = await window.showTextDocument(ipv4, { preview: false });
    await replaceAll(editor, rules("\t-A INPUT -p tcp --dport STALE -j ACCEPT"));
    await replaceAll(editor, rules("-A INPUT -p tcp --dport 80 -j DROP\r\n-A INPUT -p tcp --dport 443 -j ACCEPT"));
    assert.ok(ipv4.isDirty);
    await commands.executeCommand("moon-fwcheck.check");
    assert.deepEqual(diagnostics(ipv4), []);
    editor.selection = new vscode.Selection(0, 0, 0, 0);
    assert.equal(await locate(), false, "a link from another document must not jump");
    await tracePreset(ipv4);

    // Wait for a fresh edit-driven result, then verify that neither the old
    // positions nor diagnostics from the other file have been restored.
    await replaceAll(editor, rules("-A INPUT -p tcp --dport NEW -j DROP"));
    const current = await waitForCode(ipv4, "PARSE006");
    checkRange(ipv4, current.range, 2, 24, 27, "NEW");
    assert.deepEqual(diagnostics(ipv4).map(d => d.code).sort(), ["FW008", "PARSE006"]);
    assert.deepEqual(diagnostics(ipv6).map(d => d.code), ["FW001"]);
    checkRange(ipv6, diagnostics(ipv6)[0].range, 3, 1, 3, "-A");
    console.log("PASS Moon-Fwcheck host: automatic checks, ranges, related rule and edits");
    await checkPreview(opened, false);
    await checkPreviewFiles(opened);
    await checkReplay(opened);
    await checkPolicy(opened);
    await checkCapture(opened);
    await checkRegressions(opened);
    await checkRangeReport(dir, opened);
  } finally {
    for (const doc of opened) {
      if (doc.isClosed) continue;
      if (doc.isDirty) await doc.save();
      await window.showTextDocument(doc, { preview: false });
      if (window.activeTextEditor?.document === doc) {
        await commands.executeCommand("workbench.action.closeActiveEditor");
      }
    }
  }
};
