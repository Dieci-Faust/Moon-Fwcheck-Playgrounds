// Exercise the editor's MoonBit engine without requiring npm or VS Code.
import { readFileSync } from "node:fs";
import { replay, replayBatch } from "../bridges/vscode/_build/js/release/build/engine/engine.js";

const family = process.argv[2] === "--batch" ? process.argv[3] : undefined;
const ext = family === "ipv6" ? "v6" : "v4";
const input = ["before." + ext, "after." + ext, "packets.json", "merged.sarif"];
const args = input.map(file => readFileSync(file, "utf8"));
const output = JSON.parse(family ? replayBatch(...args, family) : replay(...args));
if (output.error) {
  console.error("Replay: " + output.error);
  process.exitCode = 1;
} else {
  const regressions = process.argv[2] === "--regressions";
  if (regressions || process.argv[2] === "--policy") {
    const { projectForEditor, selectRegressions } = await import("../bridges/policy/_build/js/release/build/engine/engine.js");
    const { verifyPolicy, verifyRegressions } = await import("./policy-review.mjs");
    const read = name => readFileSync((regressions ? "../" : "") + name, "utf8");
    const names = ["requirements.json", "before.verify.json", "after.verify.json"];
    try {
      const files = Object.fromEntries(names.map(name => [name, read(name)]));
      if (regressions) {
        if (args[0] !== read("before.v4") || args[1] !== read("after.v4")) {
          throw new Error("新增回归与策略报告的规则快照不一致");
        }
        verifyRegressions(files, read("selection.json"), args[2], output, selectRegressions);
      } else {
        verifyPolicy({ ...files, "projection.json": read("projection.json"), "packets.json": args[2] },
          output, projectForEditor, args[0], args[1]);
      }
    } catch (error) {
      console.error("Replay: " + error.message);
      process.exit(1);
    }
  }
  // Keep addresses and rule text out of the terminal and CI logs.
  const line = range => range ? "L" + (range.line + 1) : "-";
  const stop = trace => (trace.outcome.verdict ?? trace.outcome.kind) + " " + line(trace.stopRange);
  const rows = output.packets.map(({index, classification, left, right, firstDifference: diff}) => {
    const first = diff ? "  first " + line(diff.left.range) + "/" + line(diff.right.range) : "";
    const transport = family ? family + " " + left.packet.protocol + " " : "";
    return "#" + (index + 1) + " " + transport + classification + "  " + stop(left) + " -> " + stop(right) + first;
  });
  console.log(JSON.stringify({ summary: output.summary, rows }));
}
