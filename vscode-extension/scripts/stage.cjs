"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const bridge = "../bridges/vscode";
const core = path.join(process.env.MOON_HOME || path.join(os.homedir(), ".moon"), "lib/core");
const fw = bridge + "/.mooncakes/Dieci-Faust/moon_fwcheck";
const read = file => fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");

fs.mkdirSync("_build", { recursive: true });
fs.copyFileSync(bridge + "/_build/js/release/build/engine/engine.js", "dist/engine.mjs");
fs.copyFileSync("src/worker.mjs", "dist/worker.mjs");
fs.writeFileSync("dist/LICENSE.txt", read("../LICENSE"));
fs.writeFileSync("dist/NOTICE.txt", [
  "Moon-Fwcheck 0.3.0 (Apache-2.0) https://github.com/Dieci-Faust/Moon-Fwcheck",
  read(path.join(fw, "LICENSE")),
  "MoonBit core https://github.com/moonbitlang/core",
  read(path.join(core, "LICENSE")),
  read(path.join(core, "NOTICE")),
].join("\n"));
