import { readFileSync, writeFileSync } from "node:fs";
import { project, reviewSummary, selectRegressions } from "../bridges/policy/_build/js/release/build/engine/engine.js";
import { projectReports } from "./policy-review.mjs";

const inputs = ["requirements.json", "before.verify.json", "after.verify.json"];
const files = Object.fromEntries(inputs.map(name => [name, readFileSync(name, "utf8")]));
try {
  if (process.argv[2] === "--review") {
    console.log(JSON.stringify(projectReports(files, reviewSummary)));
  } else {
    const regressions = process.argv[2] === "--regressions";
    const result = projectReports(files, regressions ? selectRegressions : project);
    writeFileSync(regressions ? "selection.json" : "projection.json", JSON.stringify(result) + "\n", { flag: "wx" });
    if (!regressions) writeFileSync("packets.json", JSON.stringify(result.packets) + "\n", { flag: "wx" });
  }
} catch (error) {
  console.error("Policy: " + error.message);
  process.exitCode = 2;
}
