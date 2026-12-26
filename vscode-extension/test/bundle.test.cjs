"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { loadBundle, sameBuffer } = require("../dist/bundle.js");

const sha = data => createHash("sha256").update(data).digest("hex");
const runs = ["left", "right", "analysis"].map(side => ({
  tool: { driver: { name: "test" } },
  properties: { side },
  results: [{ message: { text: "合成 🌙" }, properties: { packetIndex: 0 } }],
}));
const report = items => JSON.stringify({ version: "2.1.0", runs: items });

async function fixture(t) {
  const temp = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "回放 # "));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const dir = path.join(temp, "files");
  await fs.mkdir(dir);
  const manifest = path.join(dir, "replay.json");
  const files = {
    "before.v4": "\uFEFF*filter\r\nCOMMIT\r\n", "after.v4": "\uFEFF*filter\nCOMMIT\n",
    "packets.json": "[]", "compare.sarif": report(runs.slice(0, 2)),
    "analysis.sarif": report(runs.slice(2)), "merged.sarif": report(runs),
  };
  const data = {
    format: "moon-fwcheck-replay/v1", sha256: {},
    summary: { verdictChanged: 1, pathChanged: 0, same: 0, undecided: 0 },
  };
  async function save() {
    for (const [name, text] of Object.entries(files)) {
      await fs.writeFile(path.join(dir, name), text);
      data.sha256[name] = sha(text);
    }
    await fs.writeFile(manifest, JSON.stringify(data));
  }
  await save();
  return { temp, dir, files, data, save, manifest };
}

test("verify raw bytes and retain both BOMs, line endings and all three runs", async t => {
  const { manifest, data, files } = await fixture(t);
  assert.deepEqual(await loadBundle(manifest), {
    before: files["before.v4"], after: files["after.v4"], packets: files["packets.json"],
    sarif: files["merged.sarif"], fingerprint: sha(JSON.stringify(data)), summary: data.summary,
  });
});

test("every file is covered, including the two reports not returned to the caller", async t => {
  const { manifest, dir, files } = await fixture(t);
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, name);
    await fs.appendFile(file, "\n");
    await assert.rejects(loadBundle(manifest), /SHA-256/);
    await fs.writeFile(file, text);
  }
});

test("rehashed, reordered runs and altered nested evidence still fail", async t => {
  const { manifest, files, save } = await fixture(t);
  const altered = structuredClone(runs);
  delete altered[0].results[0].properties;
  for (const items of [[runs[1], runs[0], runs[2]], altered, runs.slice(0, 2)]) {
    files["merged.sarif"] = report(items);
    await save();
    await assert.rejects(loadBundle(manifest), /报告|SARIF/);
  }
});

test("reject unsupported paths, manifest fields and counts without echoing input", async t => {
  const { manifest, dir, data } = await fixture(t);
  for (const file of ["replay.json", path.join(dir, "other.json"), dir + "/../files/replay.json"]) {
    await assert.rejects(loadBundle(file), /请选择/);
  }
  const sha256 = { ...data.sha256 };
  delete sha256["before.v4"];
  for (const bad of [
    { format: "unknown" }, { sha256 }, { sha256: { ...sha256, "../secret": sha("x") } },
    { sha256: { ...sha256, "before.v4": "A".repeat(64) } },
    { summary: { ...data.summary, same: -1 } }, { summary: { ...data.summary, same: 1.5 } },
  ]) {
    await fs.writeFile(manifest, JSON.stringify({ ...data, ...bad }));
    await assert.rejects(loadBundle(manifest), { message: "回放清单格式不正确" });
  }
  await fs.writeFile(manifest, "secret {");
  await assert.rejects(loadBundle(manifest), { message: "replay.json 不是有效的 JSON" });
});

test("reject non-files, out-of-directory links and linked directories", async t => {
  const { dir, temp, manifest, files } = await fixture(t);
  const file = path.join(dir, "packets.json");
  await fs.unlink(file);
  await fs.mkdir(file);
  await assert.rejects(loadBundle(manifest), /文件类型/);
  await fs.rmdir(file);
  const alias = path.join(temp, "alias");
  await fs.symlink(dir, alias, "junction");
  await assert.rejects(loadBundle(path.join(alias, "replay.json")), /链接/);
  const target = path.join(temp, "outside.json");
  await fs.writeFile(target, files["packets.json"]);
  try {
    await fs.symlink(target, file, "file");
  } catch (e) {
    if (process.platform !== "win32" || e.code !== "EPERM") throw e;
    t.diagnostic("Creating file symlinks requires developer mode on Windows. Junction checked.");
    return;
  }
  await assert.rejects(loadBundle(manifest), /文件类型/);
});

test("invalid UTF-8 and oversized inputs fail even when digests match", async t => {
  const { manifest, files, save } = await fixture(t);
  files["packets.json"] = Buffer.from([0xff]);
  await save();
  await assert.rejects(loadBundle(manifest), /UTF-8/);
  files["packets.json"] = "x".repeat(256 * 1024 + 1);
  await save();
  await assert.rejects(loadBundle(manifest), /大小/);
  await fs.truncate(manifest, 16 * 1024 + 1);
  await assert.rejects(loadBundle(manifest), /replay\.json.*大小/);
});

test("editor normalization permits only a removed initial BOM and LF or CRLF conversion", () => {
  const raw = "\uFEFF甲🌙\r\nB\n";
  assert.ok(sameBuffer(raw, raw));
  assert.ok(sameBuffer(raw, "甲🌙\nB\n"));
  assert.ok(sameBuffer(raw, "\uFEFF甲🌙\r\nB\r\n"));
  for (const changed of ["甲🌙\rB\n", "甲🌙\nB", "甲🌙 \nB\n", "甲🌙\nC\n", "\uFEFF" + raw]) {
    assert.equal(sameBuffer(raw, changed), false);
  }
  assert.equal(sameBuffer("abc", "\uFEFFabc"), false);
  assert.equal(sameBuffer("\uFEFF\uFEFFabc", "abc"), false);
});
