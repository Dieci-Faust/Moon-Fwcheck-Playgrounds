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

// Accept the preset packet. The result should land directly at the decision,
// even if a different rule was visited first.
// Trigger acceptance until the command settles, regardless of worker startup time.
async function tracePreset() {
  let timer;
  let timeout;
  try {
    const trace = commands.executeCommand("moon-fwcheck.trace");
    const deadline = new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error("Trace input timed out")), 20000);
      timer = setInterval(() => {
        commands.executeCommand("workbench.action.acceptSelectedQuickOpenItem").then(undefined, reject);
      }, 200);
    });
    await Promise.race([trace, deadline]);
  } finally {
    clearInterval(timer);
    clearTimeout(timeout);
  }
}

async function checkReplay(opened) {
  const dir = path.join(process.env.FWCHECK_TEST_WORKSPACE, "双版 # 1");
  const manifest = vscode.Uri.file(path.join(dir, "replay.json"));
  const open = () => commands.executeCommand("moon-fwcheck.replay", manifest);
  const jump = (target, step) => commands.executeCommand("moon-fwcheck.replayJump", 3, target, step);
  const find = name => window.visibleTextEditors.find(e => path.basename(e.document.fileName) === name);
  assert.equal(await open(), true, "the installed engine must reproduce all three runs");
  assert.equal(await commands.executeCommand("moon-fwcheck.replayJump", 3, "first", 0, "stale"), false);
  assert.equal(await jump("first"), true);
  const left = find("before.v4"), right = find("after.v4");
  assert.ok(left && right && left.viewColumn !== right.viewColumn);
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
    const rules = rule => "*filter\r\n:INPUT DROP [0:0]\r\n" + rule + "\r\nCOMMIT\r\n";
    const ipv4 = await open("v4", "\uFEFF" + rules(
      '-A INPUT -m comment --comment "🌙" -p tcp --dport BAD🌙 -j DROP',
    ));
    assert.equal(ipv4.eol, vscode.EndOfLine.CRLF);
    // No command or explicit activation. Opening a file must trigger analysis.
    const badPort = await waitForCode(ipv4, "PARSE006");
    assert.ok(extension.isActive);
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
    await tracePreset();
    checkRange(ipv4, window.activeTextEditor.selection, 3, 0, 2, "-A");

    // Wait for a fresh edit-driven result, then verify that neither the old
    // positions nor diagnostics from the other file have been restored.
    await replaceAll(editor, rules("-A INPUT -p tcp --dport NEW -j DROP"));
    const current = await waitForCode(ipv4, "PARSE006");
    checkRange(ipv4, current.range, 2, 24, 27, "NEW");
    assert.deepEqual(diagnostics(ipv4).map(d => d.code).sort(), ["FW008", "PARSE006"]);
    assert.deepEqual(diagnostics(ipv6).map(d => d.code), ["FW001"]);
    checkRange(ipv6, diagnostics(ipv6)[0].range, 3, 1, 3, "-A");
    console.log("PASS Moon-Fwcheck host: automatic checks, ranges, related rule and edits");
    await checkReplay(opened);
    await checkPolicy(opened);
    await checkCapture(opened);
    await checkRegressions(opened);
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
