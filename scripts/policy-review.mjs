// Used by the generator and the installed editor. The two engines are built
// separately so the policy module needs neither VS Code nor its coordinates.
import { isDeepStrictEqual } from "node:util";

export function projectReports(files, project) {
  const value = JSON.parse(project(
    files["requirements.json"], files["before.verify.json"], files["after.verify.json"],
  ));
  if (value.error) throw new Error(value.error);
  return value;
}

function originalTrace({ stopRange, steps, ...trace }) {
  return { ...trace, steps: steps.map(({ range, ...step }) => step) };
}

function verifyPaths(files, replay, queries, selections) {
  const before = JSON.parse(files["before.verify.json"]);
  const after = JSON.parse(files["after.verify.json"]);
  // Replay indices are dense. Requirement indices may skip checks without a
  // regression, and identical requirements still have distinct indices.
  for (const [i, { index, beforeRegionIndex, regionIndex }] of selections.entries()) {
    const { index: packetIndex, left, right } = replay.packets[i];
    function expected(report, region) {
      const trace = report.checks[index].regions[region].trace;
      // Either interval can start earlier. MoonBit checks both lower bounds
      // and membership. Compare every other field without editing the report.
      return { ...trace, packet: { ...trace.packet, sourceIp: queries[i].src } };
    }
    if (packetIndex !== i ||
        !isDeepStrictEqual(originalTrace(left), expected(before, beforeRegionIndex)) ||
        !isDeepStrictEqual(originalTrace(right), expected(after, regionIndex))) {
      throw new Error("要求 #" + (index + 1) + " 的范围追踪与双版回放不一致");
    }
  }
}

export function verifyPolicy(files, replay, project) {
  const value = projectReports(files, project);
  if (files["projection.json"] !== JSON.stringify(value) + "\n" ||
      files["packets.json"] !== JSON.stringify(value.packets) + "\n" ||
      replay.packets.length !== value.checks.length) {
    throw new Error("策略报告与复算的地址集合或代表包不一致");
  }
  verifyPaths(files, replay, value.packets, value.checks);
  return value;
}

export function verifyRegressions(files, selectionText, packetsText, replay, selectRegressions) {
  const value = projectReports(files, selectRegressions);
  const count = value.selections.length;
  if (selectionText !== JSON.stringify(value) + "\n" ||
      packetsText !== (count ? JSON.stringify(value.packets) + "\n" : undefined) ||
      (count ? replay?.packets.length !== count : replay !== undefined)) {
    throw new Error("新增回归与复算的要求、区域或选包不一致");
  }
  if (count) verifyPaths(files, replay, value.packets, value.selections);
  return value;
}
