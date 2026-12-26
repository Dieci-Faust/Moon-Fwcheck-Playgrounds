import { readFileSync, writeFileSync } from "node:fs";
import { project } from "../bridges/policy/_build/js/release/build/engine/engine.js";
import { projectReports } from "./policy-review.mjs";

const inputs = ["requirements.json", "before.verify.json", "after.verify.json"];
const files = Object.fromEntries(inputs.map(name => [name, readFileSync(name, "utf8")]));
try {
  const result = projectReports(files, project);
  writeFileSync("projection.json", JSON.stringify(result) + "\n", { flag: "wx" });
  writeFileSync("packets.json", JSON.stringify(result.packets) + "\n", { flag: "wx" });
} catch (error) {
  console.error("Policy: " + error.message);
  process.exitCode = 2;
}
