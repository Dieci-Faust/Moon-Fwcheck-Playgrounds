// Exercise the editor's MoonBit engine without requiring npm or VS Code.
import { readFileSync } from "node:fs";
import { replay } from "../bridges/vscode/_build/js/release/build/engine/engine.js";

const input = ["before.v4", "after.v4", "packets.json", "merged.sarif"];
const output = JSON.parse(replay(...input.map(file => readFileSync(file, "utf8"))));
if (output.error) {
  console.error("Replay: " + output.error);
  process.exitCode = 1;
} else {
  if (process.argv[2] === "--policy") {
    const { project } = await import("../bridges/policy/_build/js/release/build/engine/engine.js");
    const { verifyPolicy } = await import("./policy-review.mjs");
    const files = ["requirements.json", "before.verify.json", "after.verify.json",
      "projection.json", "packets.json"];
    try {
      verifyPolicy(Object.fromEntries(files.map(name => [name, readFileSync(name, "utf8")])), output, project);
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
    return "#" + (index + 1) + " " + classification + "  " + stop(left) + " -> " + stop(right) + first;
  });
  console.log(JSON.stringify({ summary: output.summary, rows }));
}
