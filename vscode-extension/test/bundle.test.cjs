"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { bundleFiles, loadBundle, loadCapture, loadRegressions, sameBuffer } = require("../dist/bundle.js");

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
    { summary: { ...data.summary, same: -1 } },
  ]) {
    await fs.writeFile(manifest, JSON.stringify({ ...data, ...bad }));
    await assert.rejects(loadBundle(manifest), { message: "回放清单格式不正确" });
  }
  await fs.writeFile(manifest, "secret {");
  await assert.rejects(loadBundle(manifest), { message: "replay.json 不是有效的 JSON 或含重复字段" });
});

test("reject ambiguous manifest counts and rehashed SARIF tokens without restricting whitespace", async t => {
  const { manifest, data, files, save } = await fixture(t);
  const pretty = JSON.stringify(data, null, "\t").replaceAll("\n", "\r\n");
  await fs.writeFile(manifest, pretty.replace('"same"', '"\\u0073ame"'));
  assert.deepEqual((await loadBundle(manifest)).summary, data.summary);
  for (const change of ['"same": 999,"\\u0073ame": 0', '"same": 1.5', '"same": 1e-600',
    '"same": 9007199254740993']) {
    await fs.writeFile(manifest, pretty.replace('"same": 0', change));
    await assert.rejects(loadBundle(manifest), /replay\.json.*(重复字段|精确整数)/);
  }
  const original = files["compare.sarif"];
  for (const change of ['"packetIndex":999,"packetIndex":0', '"packetIndex":1e-600',
    '"packetIndex":0.0000000000000000001e-999']) {
    files["compare.sarif"] = original.replace('"packetIndex":0', change);
    await save();
    await assert.rejects(loadBundle(manifest), /compare\.sarif.*(重复字段|精确整数)/);
  }
  // Key-like substrings, delimiters and numeric spellings inside text are data.
  const message = JSON.stringify('{"packetIndex":3,"packetIndex":1e-600}\\🌙');
  for (const name of ["compare.sarif", "merged.sarif"]) {
    files[name] = (name === "compare.sarif" ? original : files[name]).replace('"合成 🌙"', message);
  }
  await save();
  assert.ok(await loadBundle(manifest));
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

async function policyFixture(t) {
  const replay = await fixture(t);
  replay.files["packets.json"] = "\uFEFF[]";
  await replay.save();
  const manifest = path.join(replay.dir, "policy.json");
  const files = {
    "requirements.json": "\uFEFF[]", "before.verify.json": "{}", "after.verify.json": "{}",
    "projection.json": "{}",
  };
  const data = { format: "moon-fwcheck-policy/v1", sha256: {} };
  async function save() {
    data.sha256["replay.json"] = sha(await fs.readFile(replay.manifest));
    for (const [name, text] of Object.entries(files)) {
      await fs.writeFile(path.join(replay.dir, name), text);
      data.sha256[name] = sha(text);
    }
    await fs.writeFile(manifest, JSON.stringify(data));
  }
  await save();
  return { replay, files, manifest, data, save };
}

test("policy binds the nested replay and preserves BOMs for both MoonBit readers", async t => {
  const { replay, files, manifest, data } = await policyFixture(t);
  const nested = await loadBundle(replay.manifest);
  assert.equal(nested.policy, undefined);
  const result = await loadBundle(manifest);
  assert.deepEqual(result, {
    ...nested, fingerprint: sha(JSON.stringify(data)), policy: { ...files, "packets.json": "\uFEFF[]" },
  });
  await fs.appendFile(path.join(replay.dir, "before.v4"), "# changed");
  await assert.rejects(loadBundle(manifest), /before\.v4.*SHA-256/);
});

test("a policy rejects changes in any nested file or replay manifest", async t => {
  const { replay, manifest, data } = await policyFixture(t);
  for (const name of Object.keys(data.sha256)) {
    const file = path.join(replay.dir, name);
    const original = await fs.readFile(file);
    await fs.appendFile(file, "\n");
    await assert.rejects(loadBundle(manifest), /SHA-256/);
    await fs.writeFile(file, original);
  }
  await fs.unlink(path.join(replay.dir, "projection.json"));
  await assert.rejects(loadBundle(manifest), /projection\.json/);
  assert.ok(await loadBundle(replay.manifest), "a plain replay is independent of policy files");
});

test("reject rehashed, rounded coordinates inside a policy trace", async t => {
  const { manifest, files, save } = await policyFixture(t);
  files["after.verify.json"] = '{"checks":[{"regions":[{"trace":{"stopSpan":{"line":8.0000000000000001}}}]}]}';
  await save();
  await assert.rejects(loadBundle(manifest), /after\.verify\.json.*精确整数/);
});

test("policy allows only the fixed layout, exact version, and lowercase digests", async t => {
  const { manifest, data } = await policyFixture(t);
  const { ["projection.json"]: removed, ...rest } = data.sha256;
  for (const bad of [
    { format: "moon-fwcheck-policy/v2" }, { extra: true }, { sha256: rest },
    { sha256: { ...rest, "../projection.json": removed } },
    { sha256: { ...rest, "projection.json": "B".repeat(64) } },
  ]) {
    await fs.writeFile(manifest, JSON.stringify({ ...data, ...bad }));
    await assert.rejects(loadBundle(manifest), { message: "策略清单格式不正确" });
  }
});

test("policy file limits are byte-based and reject malformed UTF-8", async t => {
  const { replay, files, manifest, save } = await policyFixture(t);
  files["requirements.json"] = Buffer.from([0x80]);
  await save();
  await assert.rejects(loadBundle(manifest), /requirements\.json.*UTF-8/);
  files["requirements.json"] = " ".repeat(256 * 1024);
  files["projection.json"] = " ".repeat(1 << 20);
  await save();
  assert.ok(await loadBundle(manifest));
  for (const [name, max] of [
    ["requirements.json", 256 * 1024], ["projection.json", 1 << 20],
    ["after.verify.json", 16 << 20], ["before.verify.json", 16 << 20], ["policy.json", 16 * 1024],
  ]) {
    const file = path.join(replay.dir, name);
    const original = await fs.readFile(file);
    await fs.truncate(file, max + 1);
    await assert.rejects(loadBundle(manifest), /大小/);
    await fs.writeFile(file, original);
  }
});

const tcp = { src: "192.0.2.1", dst: "198.51.100.2", proto: "tcp", sport: 12000, dport: 22 };
const udp = { src: "2001:db8::1", dst: "2001:db8::2", proto: "udp", sport: 12001, dport: 53 };

async function regressionFixture(t, withChild = true) {
  const policy = await policyFixture(t);
  const { dir, files } = policy.replay;
  const manifest = path.join(dir, "regressions.json");
  const selection = JSON.stringify({
    packets: withChild ? [tcp] : [],
    selections: withChild ? [{ index: 3, beforeRegionIndex: 0, regionIndex: 1 }] : [],
  }) + "\n";
  const data = {
    format: "moon-fwcheck-regressions/v1",
    sha256: { "policy.json": sha(await fs.readFile(policy.manifest)), "selection.json": sha(selection) },
  };
  const child = path.join(dir, "regression");
  const replay = structuredClone(policy.replay.data);
  const save = async () => {
    if (withChild) {
      const json = JSON.stringify(replay);
      await fs.writeFile(path.join(child, "replay.json"), json);
      data.sha256["regression/replay.json"] = sha(json);
    }
    await fs.writeFile(manifest, JSON.stringify(data));
  };
  await fs.writeFile(path.join(dir, "selection.json"), selection);
  if (withChild) {
    await fs.mkdir(child);
    for (const [name, text] of Object.entries({ ...files, "packets.json": JSON.stringify([tcp]) })) {
      await fs.writeFile(path.join(child, name), text);
      replay.sha256[name] = sha(text);
    }
  }
  await save();
  return { dir, manifest, child, policy, selection, data, replay, save };
}

test("regression navigation checks every file in both v1 bundles", async t => {
  const { dir, manifest, policy, selection, data } = await regressionFixture(t);
  const loaded = await loadRegressions(manifest);
  assert.equal(loaded.fingerprint, sha(JSON.stringify(data)));
  assert.equal(loaded.selection, selection);
  assert.deepEqual(loaded.bundle, await loadBundle(policy.manifest));
  assert.deepEqual(JSON.parse(loaded.regression.packets), [tcp]);
  const names = bundleFiles(manifest);
  assert.equal(new Set(names).size, 12 + 2 + 7);
  for (const name of names) {
    if (name === "regressions.json") continue;
    const file = path.join(dir, name);
    const original = await fs.readFile(file);
    await fs.appendFile(file, " ");
    await assert.rejects(loadRegressions(manifest));
    await fs.writeFile(file, original);
  }
  await fs.truncate(path.join(dir, "selection.json"), (1 << 20) + 1);
  await assert.rejects(loadRegressions(manifest), /大小/);
  assert.ok(await loadBundle(policy.manifest), "v1 policy is still independent");
});

test("empty selections still require a bound policy and never accept an undeclared child", async t => {
  const { child, manifest, data, save } = await regressionFixture(t, false);
  assert.equal((await loadRegressions(manifest)).regression, undefined);
  for (const bad of [
    { format: "moon-fwcheck-regressions/v2" }, { extra: true },
    { sha256: { "policy.json": data.sha256["policy.json"] } },
    { sha256: { ...data.sha256, "../replay.json": sha("") } },
    { sha256: { ...data.sha256, "selection.json": "A".repeat(64) } },
  ]) {
    await fs.writeFile(manifest, JSON.stringify({ ...data, ...bad }));
    await assert.rejects(loadRegressions(manifest), /清单格式/);
  }
  await save();
  await fs.mkdir(child);
  await assert.rejects(loadRegressions(manifest), /未绑定/);
});

test("a rehashed regression replay cannot switch rule bytes or use v2", async t => {
  const { child, manifest, replay, save } = await regressionFixture(t);
  for (const name of ["before.v4", "after.v4"]) {
    const pathName = path.join(child, name);
    const old = await fs.readFile(pathName, "utf8");
    const changed = old.slice(1); // remove BOM while keeping rule behavior unchanged
    await fs.writeFile(pathName, changed);
    replay.sha256[name] = sha(changed);
    await save();
    await assert.rejects(loadRegressions(manifest), /规则快照/);
    await fs.writeFile(pathName, old);
    replay.sha256[name] = sha(old);
  }
  replay.format = "moon-fwcheck-replay/v2";
  replay.family = "ipv4";
  await save();
  await assert.rejects(loadRegressions(manifest), /回放清单/);
});

async function captureFixture(t, packets = [tcp, udp, ...Array(64).fill(tcp)]) {
  const { temp, files } = await fixture(t);
  const manifest = path.join(temp, "capture.json");
  const summary = same => ({ same, verdictChanged: 0, pathChanged: 0, undecided: 0 });
  const data = {
    format: "moon-fwcheck-capture/v1", sha256: { "packets.json": sha(JSON.stringify(packets)) },
    summary: summary(packets.length), batches: [],
  };
  await fs.writeFile(path.join(temp, "packets.json"), JSON.stringify(packets));
  const children = [];
  for (const [family, ext, ip] of [["ipv4", "v4", tcp.src], ["ipv6", "v6", udp.src]]) {
    const numbers = packets.flatMap((q, i) => q.src === ip ? [i + 1] : []);
    while (numbers.length) {
      const records = numbers.splice(0, 64);
      data.batches.push({ family, records });
      const name = "batch-0" + data.batches.length;
      const dir = path.join(temp, name);
      const batch = {
        format: "moon-fwcheck-replay/v2", family, sha256: {}, summary: summary(records.length),
      };
      const payload = {
        ...files, "packets.json": JSON.stringify(records.map(n => packets[n - 1])),
      };
      await fs.mkdir(dir);
      for (const [key, text] of Object.entries(payload)) {
        const filename = key.replace(".v4", "." + ext);
        await fs.writeFile(path.join(dir, filename), text);
        batch.sha256[filename] = sha(text);
      }
      children.push({ dir, batch, name });
    }
  }
  const save = async () => {
    for (const { dir, batch, name } of children) {
      const json = JSON.stringify(batch);
      await fs.writeFile(path.join(dir, "replay.json"), json);
      data.sha256[name + "/replay.json"] = sha(json);
    }
    await fs.writeFile(manifest, JSON.stringify(data));
  };
  await save();
  return { temp, manifest, data, save, children };
}

test("mixed physical records survive duplicate queries and local numbering restarts", async t => {
  const { manifest, children, data } = await captureFixture(t);
  const mapping = [];
  const loaded = await loadCapture(manifest, (bundle, i, records) => {
    assert.ok(bundle.before.startsWith("\uFEFF"));
    const local = JSON.parse(bundle.packets);
    for (const [j, record] of records.entries()) mapping[record - 1] = [i, j, local[j]];
  });
  assert.deepEqual(loaded, { summary: data.summary, fingerprint: sha(JSON.stringify(data)) });
  assert.deepEqual(mapping[0], [0, 0, tcp]);
  assert.deepEqual(mapping[1], [2, 0, udp]);
  assert.deepEqual(mapping[64], [0, 63, tcp]);
  assert.deepEqual(mapping[65], [1, 0, tcp]);
  const batch = await loadBundle(path.join(children[2].dir, "replay.json"));
  assert.equal(batch.family, "ipv6");
  assert.deepEqual(JSON.parse(batch.packets), [udp]);
  const names = bundleFiles(manifest, children.map(c => c.batch.family));
  assert.equal(names.length, 2 + 3 * 7);
  assert.ok(names.includes(path.join("batch-03", "after.v6")));
});

test("256 records fit five batches and an extra record is rejected", async t => {
  const { manifest, temp } = await captureFixture(t, [...Array(193).fill(tcp), ...Array(63).fill(udp)]);
  const sizes = [];
  await loadCapture(manifest, (_, i, records) => { sizes[i] = records.length; });
  assert.deepEqual(sizes, [64, 64, 64, 1, 63]);
  await fs.writeFile(path.join(temp, "packets.json"), JSON.stringify(Array(257).fill(tcp)));
  await assert.rejects(loadCapture(manifest), /查询数量/);
});

test("reject noncanonical order, duplicate indexes, changed hashes and wrong totals", async t => {
  const { manifest, temp, data, save } = await captureFixture(t);
  for (const alter of [
    d => d.batches.reverse(),
    d => d.batches[0].records.reverse(),
    d => d.batches[1].records[0] = 1,
    d => d.batches[2].family = "ipv4",
    d => d.sha256["../replay.json"] = sha(""),
    d => d.sha256["batch-03/replay.json"] = sha(""),
    d => d.sha256["packets.json"] = sha(""),
    d => d.summary.same = 65,
  ]) {
    const changed = structuredClone(data);
    alter(changed);
    await fs.writeFile(manifest, JSON.stringify(changed));
    await assert.rejects(loadCapture(manifest), /抓包/);
  }
  const file = path.join(temp, "packets.json");
  const original = await fs.readFile(file, "utf8");
  const duplicate = original.replace('"sport":12000', '"sport":42,"sport":12000');
  assert.notEqual(duplicate, original);
  await fs.writeFile(file, duplicate);
  data.sha256["packets.json"] = sha(duplicate);
  await save();
  await assert.rejects(loadCapture(manifest), /五元组/);
});

test("rehashing a different query or a changed same-family snapshot does not validate it", async t => {
  const { manifest, save, children } = await captureFixture(t);
  const { batch, dir } = children[1];
  for (const [name, text] of [
    ["packets.json", JSON.stringify([{ ...tcp, sport: 99 }])],
    ["before.v4", "# changed"], ["after.v4", "# also changed"],
  ]) {
    const file = path.join(dir, name);
    const old = await fs.readFile(file);
    await fs.writeFile(file, text);
    batch.sha256[name] = sha(text);
    await save();
    await assert.rejects(loadCapture(manifest), /batch-02/);
    await fs.writeFile(file, old);
    batch.sha256[name] = sha(old);
  }
  await save();
  await fs.appendFile(path.join(children[2].dir, "merged.sarif"), " ");
  await assert.rejects(loadCapture(manifest), /SHA-256/);
});

test("a policy cannot be attached to a v2 batch, and v1 cannot stand in for a batch", async t => {
  const { manifest, save, children } = await captureFixture(t, [tcp]);
  const { batch, dir } = children[0];
  await assert.rejects(loadBundle(path.join(dir, "policy.json")), /v1/);
  delete batch.family;
  batch.format = "moon-fwcheck-replay/v1";
  await save();
  await assert.rejects(loadCapture(manifest), /batch-01/);
});
