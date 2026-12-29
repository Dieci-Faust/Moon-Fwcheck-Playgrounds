"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { bindingDigest, knownReport, verifyBinding } = require("../dist/rangeTrust.js");

const samples = path.join(__dirname, "fixtures/m18");
const script = path.join(__dirname, "../../scripts/range_binding.py");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const hashes = paths => paths.map(p => sha(fs.readFileSync(p)));
function files(folder, ext) {
  return ["report.json", "before." + ext, "after." + ext].map(name => path.join(folder, name));
}

function producer(paths, valid = true) {
  const result = spawnSync("python", ["-I", "-B", "-X", "utf8", script, ...paths], {
    encoding: "utf8", windowsHide: true, timeout: 15000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, valid ? 0 : 2, result.stderr);
  if (!valid) {
    assert.equal(result.stdout, "");
    return;
  }
  assert.match(result.stderr, /独立可信渠道/);
  assert.match(result.stdout, /^[0-9a-f]{64}\r?\n$/);
  return result.stdout.trim();
}

function temp(t) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "范围 # "));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const paths = files(dir, "v4");
  const source = files(path.join(samples, "10-ssh"), "v4");
  paths.forEach((target, i) => fs.copyFileSync(source[i], target));
  return paths;
}

test("all eleven pinned reports require their exact ordered source bytes", () => {
  const { cases } = require("./fixtures/m18/expected.json");
  assert.equal(cases.length, 11);
  for (const { folder } of cases) {
    const dir = path.join(samples, folder);
    const paths = files(dir, fs.existsSync(path.join(dir, "before.v4")) ? "v4" : "v6");
    const [report, left, right] = hashes(paths);
    assert.equal(knownReport(report), true, folder);
    assert.equal(verifyBinding(report, left, right), true, folder);
    assert.equal(verifyBinding(report, right, left, bindingDigest(report, right, left)), false, folder);
    assert.equal(verifyBinding(report, left, left), false, folder);
    assert.equal(bindingDigest(report, left, right), producer(paths), folder);
  }
});

test("a narrower SSH rule preserves the three lower-bound paths but cannot override the pin", () => {
  const paths = files(path.join(samples, "10-ssh"), "v4");
  const [report, left, right] = hashes(paths);
  const altered = fs.readFileSync(paths[1], "utf8").replace("192.0.2.0/24", "192.0.2.0/28");
  // .0, .10 and .11 still match. The last cell also contains .128, which no longer matches.
  assert.notEqual(sha(altered), left);
  assert.equal(verifyBinding(report, sha(altered), right), false);
  assert.equal(verifyBinding(report, sha(altered), right, bindingDigest(report, sha(altered), right)), false);
});

test("external bindings use the producer's original bytes, independent of paths or reported URIs", t => {
  const paths = temp(t);
  const [report, left, right] = paths;
  const json = JSON.parse(fs.readFileSync(report));
  json.leftUri = "file:///missing/v4";
  json.rightUri = "https://example.invalid/missing";
  fs.writeFileSync(report, JSON.stringify(json, null, 2));
  fs.writeFileSync(left, "\uFEFF" + fs.readFileSync(left, "utf8"));
  const [r, l, a] = hashes(paths);
  const expected = producer(paths);
  assert.equal(knownReport(r), false);
  assert.equal(expected, bindingDigest(r, l, a));
  assert.equal(verifyBinding(r, l, a, expected), true);
  assert.equal(verifyBinding(r, l, a, expected.toUpperCase()), true);
  assert.equal(verifyBinding(r, a, l, expected), false);
  assert.equal(verifyBinding(r, l, a), false);
  assert.equal(verifyBinding(sha(JSON.stringify(json)), l, a, expected), false);
  assert.equal(verifyBinding(r, sha(fs.readFileSync(left, "utf8").slice(1)), a, expected), false);
  assert.equal(verifyBinding(r, l, sha(fs.readFileSync(right, "utf8").replaceAll("\r\n", "\n")), expected), false);
});

test("binding v1 uses lowercase file hashes, fixed ASCII separators and a final LF", () => {
  const [r, l, a] = hashes(files(path.join(samples, "05-budget-7"), "v6"));
  assert.equal(bindingDigest(r, l, a), "48b5b1e4b1f851c3ffe2615d81a170a346ccd1cedc908d7b7705cecf5e405b92");
  const other = sha("external");
  const expected = bindingDigest(other, l, a);
  for (const invalid of ["", expected.slice(1), expected + "\n", " " + expected, "g".repeat(64), [expected], null]) {
    assert.equal(verifyBinding(other, l, a, invalid), false);
  }
  for (const invalid of [other.toUpperCase(), other + "\n", {}, null]) {
    assert.equal(knownReport(invalid), false);
    assert.equal(verifyBinding(invalid, l, a, expected), false);
    assert.throws(() => bindingDigest(invalid, l, a), /摘要/);
  }
});

test("the producer rejects ambiguous, oversized and invalid inputs without a partial digest", t => {
  const paths = temp(t);
  const [report, left, right] = paths;
  const [, v6left, v6right] = files(path.join(samples, "01-forward"), "v6");
  producer([left, report, right], false);
  producer([report, left, v6right], false);
  producer([report, v6left, v6right], false);
  const alias = path.join(path.dirname(left), "alias.v4");
  fs.linkSync(left, alias);
  producer([report, left, alias], false);
  const linked = path.join(path.dirname(left), "linked");
  fs.symlinkSync(path.join(samples, "10-ssh"), linked, "junction");
  producer(files(linked, "v4"), false);
  const original = fs.readFileSync(report, "utf8");
  for (const text of ["\uFEFF\uFEFF" + original, original.replace("{", '{"cells":[],'),
    original.replace('"firstDifference":0', '"firstDifference":0.0')]) {
    fs.writeFileSync(report, text);
    producer(paths, false);
  }
  fs.writeFileSync(report, original);
  fs.writeFileSync(right, Buffer.from([0xff]));
  producer(paths, false);
  fs.copyFileSync(left, right);
  fs.appendFileSync(right, " ".repeat((256 << 10) + 1 - fs.statSync(right).size));
  producer(paths, false);
  fs.copyFileSync(left, right);
  fs.appendFileSync(report, " ".repeat((16 << 20) + 1 - fs.statSync(report).size));
  producer(paths, false);
  fs.writeFileSync(report, "{");
  producer(paths, false);
});
