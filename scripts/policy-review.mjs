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

export function verifyPolicy(files, replay, project) {
  const value = projectReports(files, project);
  if (files["projection.json"] !== JSON.stringify(value) + "\n" ||
      files["packets.json"] !== JSON.stringify(value.packets) + "\n" ||
      replay.packets.length !== value.checks.length) {
    throw new Error("策略报告与复算的地址集合或代表包不一致");
  }
  const before = JSON.parse(files["before.verify.json"]);
  const after = JSON.parse(files["after.verify.json"]);
  for (const { index, beforeRegionIndex, regionIndex } of value.checks) {
    const { left, right } = replay.packets[index];
    const old = before.checks[index].regions[beforeRegionIndex].trace;
    const current = after.checks[index].regions[regionIndex].trace;
    // The old interval may start earlier than the chosen source. Its lower
    // bound was checked in MoonBit. The execution must still be identical.
    const previous = { ...old, packet: { ...old.packet, sourceIp: current.packet.sourceIp } };
    if (!isDeepStrictEqual(originalTrace(left), previous) ||
        !isDeepStrictEqual(originalTrace(right), current)) {
      throw new Error("要求 #" + (index + 1) + " 的范围追踪与双版回放不一致");
    }
  }
  return value;
}
