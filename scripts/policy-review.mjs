// Used by the generator and the installed editor. The two engines are built
// separately so the policy module needs neither VS Code nor its coordinates.
import { isDeepStrictEqual } from "node:util";

export function projectReports(files, project, ...rules) {
  const value = JSON.parse(project(
    files["requirements.json"], files["before.verify.json"], files["after.verify.json"], ...rules,
  ));
  if (value.error) throw new Error(value.error);
  return value;
}

function originalTrace({ stopRange, implicitDefaultAccept, steps, ...trace }) {
  return { ...trace, steps: steps.map(({ range, ...step }) => step) };
}

function verifyPaths(files, replay, queries, selections) {
  const before = JSON.parse(files["before.verify.json"]);
  const after = JSON.parse(files["after.verify.json"]);
  // Replay indices are dense. Requirement indices may skip checks without a
  // regression, and identical requirements still have distinct indices.
  for (const [i, { index, beforeRegionIndex, regionIndex }] of selections.entries()) {
    const { index: packetIndex, left, right } = replay.packets[i];
    function matches(actual, report, region) {
      const check = report.checks[index];
      const trace = check.regions[region].trace;
      // A check can cover both explicit rule hits and an assumed default.
      const assumed = trace.outcome.kind === "defaultPolicy" && trace.outcome.verdict === "ACCEPT" &&
        check.assumptions?.includes("implicitDefaultAccept") === true;
      if ((actual.implicitDefaultAccept === true) !== assumed) return false;
      // Either interval can start earlier. MoonBit checks both lower bounds
      // and membership. Compare every other field without editing the report.
      return isDeepStrictEqual(originalTrace(actual),
        { ...trace, packet: { ...trace.packet, sourceIp: queries[i].src } });
    }
    if (packetIndex !== i ||
        !matches(left, before, beforeRegionIndex) || !matches(right, after, regionIndex)) {
      throw new Error("要求 #" + (index + 1) + " 的范围追踪与双版回放不一致");
    }
  }
}

export function verifyPolicy(files, replay, projectForEditor, before, after) {
  const { projection: value, origins, access } = projectReports(files, projectForEditor, before, after);
  if (files["projection.json"] !== JSON.stringify(value) + "\n" ||
      files["packets.json"] !== JSON.stringify(value.packets) + "\n" ||
      replay.packets.length !== value.checks.length) {
    throw new Error("策略报告与复算的地址集合或代表包不一致");
  }
  verifyPaths(files, replay, value.packets, value.checks);
  // Attach the local explanation only after checking the unmodified v1
  // projection. Identical requests remain distinct by their original index.
  if (origins.length !== value.checks.length || origins.some((part, i) =>
    part.index !== value.checks[i].index || !isDeepStrictEqual(part.regressed, value.checks[i].regressed))) {
    throw new Error("违反来源与复算的要求或新增回归不一致");
  }
  if (access.length !== value.checks.length || access.some((part, i) => part.index !== value.checks[i].index)) {
    throw new Error("放行变化与复算的要求不一致");
  }
  for (const check of value.checks) {
    check.origins = origins[check.index];
    check.access = access[check.index];
  }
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
