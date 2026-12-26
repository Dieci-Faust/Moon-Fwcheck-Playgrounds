"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const bridge = "../bridges/vscode";
const policy = "../bridges/policy";
const ipset = policy + "/.mooncakes/tc-adventureking/ipset";
const core = path.join(process.env.MOON_HOME || path.join(os.homedir(), ".moon"), "lib/core");
const fw = bridge + "/.mooncakes/Dieci-Faust/moon_fwcheck";
const read = file => fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");

fs.mkdirSync("_build", { recursive: true });
fs.copyFileSync(bridge + "/_build/js/release/build/engine/engine.js", "dist/engine.mjs");
fs.copyFileSync(policy + "/_build/js/release/build/engine/engine.js", "dist/policy.mjs");
fs.copyFileSync("../scripts/policy-review.mjs", "dist/policy-review.mjs");
fs.copyFileSync("src/worker.mjs", "dist/worker.mjs");
fs.copyFileSync("src/shield.svg", "dist/shield.svg");
fs.copyFileSync(bridge + "/fixtures/https.v4", "dist/https.v4");
fs.writeFileSync("dist/LICENSE.txt", read("../LICENSE"));
fs.writeFileSync("dist/NOTICE.txt", [
  "Moon-Fwcheck 0.3.0 (Apache-2.0) https://github.com/Dieci-Faust/Moon-Fwcheck",
  read(path.join(fw, "LICENSE")),
  "tc-adventureking/ipset 0.3.4 (MIT) https://github.com/tc-adventureking/moon-ipset",
  read(path.join(ipset, "LICENSE")),
  "ipset reference material: CPython ipaddress, Copyright 2007 Google Inc.",
  read(path.join(ipset, "third_party/python/LICENSE")),
  "MoonBit core https://github.com/moonbitlang/core",
  read(path.join(core, "LICENSE")),
  read(path.join(core, "NOTICE")),
].join("\n"));
