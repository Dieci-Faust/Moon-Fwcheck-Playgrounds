"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");

const bridge = "../bridges/vscode";
const policy = "../bridges/policy";
const core = path.join(process.env.MOON_HOME || path.join(os.homedir(), ".moon"), "lib/core");
const read = file => fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");

// moon.work relocates both JS artifacts and registry dependencies. Never fall
// back to an earlier standalone build or its cached license in a workspace.
function layout(dir) {
  const { root, modules, edges } = JSON.parse(execFileSync("moon", ["tree", "--json"], { cwd: dir }));
  const member = modules[root];
  let base = path.resolve(dir);
  if (member.workspace_member) {
    while (!fs.existsSync(path.join(base, "moon.work"))) {
      if (base === path.dirname(base)) throw new Error("Cannot locate moon.work");
      base = path.dirname(base);
    }
  }
  const engine = path.join(base, "_build/js/release/build", member.workspace_member ? member.name : "", "engine/engine.js");
  function dependency(name, version) {
    const edge = edges.find(e => e.from === root && e.name === name);
    const dep = edge && modules[edge.to];
    if (dep?.version !== version) throw new Error(`Expected ${name}@${version} in ${dir}`);
    if (dep.source.kind === "registry") return path.join(base, ".mooncakes", name);
    if (dep.workspace_member && dep.source.kind === "local") return dep.source.path;
    throw new Error(`Unexpected source for ${name}`);
  }
  return { engine, dependency };
}

const editor = layout(bridge);
const projection = layout(policy);
const fw = editor.dependency("Dieci-Faust/moon_fwcheck", "0.5.0");
const policyFw = projection.dependency("Dieci-Faust/moon_fwcheck", "0.5.0");
const fwLicense = read(path.join(fw, "LICENSE"));
if (fwLicense !== read(path.join(policyFw, "LICENSE"))) throw new Error("Moon-Fwcheck licenses differ");
const ipset = projection.dependency("tc-adventureking/ipset", "0.3.4");

fs.mkdirSync("_build", { recursive: true });
fs.copyFileSync(editor.engine, "dist/engine.mjs");
fs.copyFileSync(projection.engine, "dist/policy.mjs");
fs.copyFileSync("../scripts/policy-review.mjs", "dist/policy-review.mjs");
fs.copyFileSync("src/worker.mjs", "dist/worker.mjs");
fs.copyFileSync("src/shield.svg", "dist/shield.svg");
fs.copyFileSync(bridge + "/fixtures/https.v4", "dist/https.v4");
fs.writeFileSync("LICENSE.txt", read("../LICENSE"));
fs.writeFileSync("dist/NOTICE.txt", [
  "Moon-Fwcheck 0.5.0 (Apache-2.0) https://github.com/Dieci-Faust/Moon-Fwcheck",
  fwLicense,
  "tc-adventureking/ipset 0.3.4 (MIT) https://github.com/tc-adventureking/moon-ipset",
  read(path.join(ipset, "LICENSE")),
  "ipset reference material: CPython ipaddress, Copyright 2007 Google Inc.",
  read(path.join(ipset, "third_party/python/LICENSE")),
  "MoonBit core https://github.com/moonbitlang/core",
  read(path.join(core, "LICENSE")),
  read(path.join(core, "NOTICE")),
].join("\n"));
