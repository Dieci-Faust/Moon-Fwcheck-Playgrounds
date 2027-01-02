import { parentPort, workerData } from "node:worker_threads";
import { createHash } from "node:crypto";
import { basename } from "node:path";
import { review, replay, replayBatch, preview, searchRules, traceBatch, rangeReport, rangePacket, rangeReplay,
  rangePointPreview, rangePointReplay } from "./engine.mjs";
import { loadBundle, loadCapture, loadRegressions, readRangeReport } from "./bundle.js";
import { packetLabels, rangeHtml } from "./rangeView.js";
import { isDeepStrictEqual } from "node:util";

function reproduce(bundle) {
  const { before, after, packets, sarif, family } = bundle;
  const result = JSON.parse(family ? replayBatch(before, after, packets, sarif, family)
    : replay(before, after, packets, sarif));
  if (result.error) throw new Error(result.error);
  if (!isDeepStrictEqual(bundle.summary, result.summary)) throw new Error("回放统计与复算结果不符");
  return result;
}

const snapshot = ({ before, after, family = "ipv4" }) => ({ before, after, family });

async function openReplay({ manifest, fingerprint }) {
  const capture = basename(manifest) === "capture.json";
  const extended = basename(manifest) === "regressions.json" ? await loadRegressions(manifest) : undefined;
  if (fingerprint) {
    const checked = extended ?? await (capture ? loadCapture(manifest) : loadBundle(manifest));
    if (fingerprint !== checked.fingerprint) throw new Error("回放文件已替换，请重新打开报告");
    return { verified: true };
  }
  if (capture) {
    const packets = [], sources = [];
    const metadata = await loadCapture(manifest, (bundle, batch, records) => {
      const result = reproduce(bundle);
      if (result.packets.length !== records.length) throw new Error("批次记录数量与回放结果不符");
      sources.push(snapshot(bundle));
      for (const [localIndex, pair] of result.packets.entries()) {
        if (pair.index !== localIndex) throw new Error("批次记录顺序与回放结果不符");
        const index = records[localIndex] - 1;
        packets[index] = { ...pair, index, batch, localIndex };
      }
    });
    return { ...metadata, packets, sources, mode: "capture" };
  }
  const bundle = extended?.bundle ?? await loadBundle(manifest);
  const result = reproduce(bundle);
  if (bundle.policy) {
    const { projectForEditor, selectRegressions } = await import("./policy.mjs");
    const { verifyPolicy, verifyRegressions } = await import("./policy-review.mjs");
    result.policy = verifyPolicy(bundle.policy, result, projectForEditor, bundle.before, bundle.after);
    if (extended) {
      const { selection, regression } = extended;
      const replayed = regression && reproduce(regression);
      const { selections } = verifyRegressions(
        bundle.policy, selection, regression?.packets, replayed, selectRegressions,
      );
      // A sparse selection uses original check indices in the tree. Bind
      // duplicate requirements by position, never by matching packet values.
      result.policy.regressions = selections.map((choice, i) => {
        const pair = replayed.packets[i];
        if (pair.index !== i) throw new Error("新增回归的回放顺序不正确");
        return { ...pair, ...choice, localIndex: i };
      });
    }
  }
  return { ...result, sources: [snapshot(bundle)], mode: bundle.family ? "batch" : "replay",
    fingerprint: extended?.fingerprint ?? bundle.fingerprint };
}

async function openRange(request) {
  const { rangeReport: path, fingerprint, display, action, index, row, column, before, after } = request;
  // A local run keeps the original CLI output in the host. The page never
  // supplies raw bytes. Each replay checks the same fingerprint as a file.
  const local = typeof path !== "string";
  function read() {
    if (!local) return readRangeReport(path, action === undefined ? fingerprint : undefined);
    if (typeof path?.raw !== "string" || Buffer.byteLength(path.raw) > (16 << 20)) throw new Error("本地报告无效");
    return { raw: path.raw, fingerprint: createHash("sha256").update(path.raw).digest("hex") };
  }
  if (action !== undefined) {
    // Re-read the exact document that supplied the cell. Never use a path,
    // packet, span or command from webview content as an action parameter.
    if (!Number.isSafeInteger(index) || index < 0 || index >= 260) throw new Error("范围格号无效");
    if (action === "point" || action === "pointPreview") {
      const withRules = action === "point";
      if (Object.keys(request).length !== (withRules ? 8 : 6) ||
          (withRules && (typeof before !== "string" || typeof after !== "string")) ||
          ![row, column].every(n => Number.isSafeInteger(n) && n >= 0 && n < 16)) {
        throw new Error("所选包坐标或规则无效");
      }
    } else if (Object.hasOwn(request, "row") || Object.hasOwn(request, "column")) {
      throw new Error("代表包操作不接受矩阵坐标");
    }
    const snapshot = await read();
    if (snapshot.fingerprint !== fingerprint) throw new Error("范围报告已变化，请重新打开");
    if (action === "pointPreview") return JSON.parse(rangePointPreview(snapshot.raw, index, row, column));
    if (action === "point") return JSON.parse(rangePointReplay(snapshot.raw, index, row, column, before, after));
    if (action === "copy") return JSON.parse(rangePacket(snapshot.raw, index));
    if (action !== "locate" || typeof before !== "string" || typeof after !== "string") {
      throw new Error("请先选择两份规则");
    }
    return JSON.parse(rangeReplay(snapshot.raw, index, before, after));
  }
  const snapshot = await read();
  if (snapshot.verified) return snapshot;
  // Validate the original tokens before JSON.parse can discard duplicate keys
  // or round a number. Render long paths here, off the extension host.
  const projection = JSON.parse(rangeReport(snapshot.raw));
  if (projection.error) return projection;
  const report = JSON.parse(snapshot.raw);
  if (local) {
    const expected = projection.inputError ? 2 : { EQUIVALENT: 0, UNKNOWN: 3, DIFFERENT: 4 }[report.verdict];
    if (expected === undefined || path.code !== expected) throw new Error("本地引擎退出码与报告不符");
  }
  const result = { projection, fingerprint: snapshot.fingerprint };
  if (!display) return { ...result, report };
  // The engine checked both tables and every reference against this snapshot.
  // Link shared steps only for rendering, without expanding the JSON on disk.
  if (report.format === "fwcheck-range-steps-v1") {
    for (const cell of report.cells) {
      for (const side of ["left", "right"]) {
        const trace = cell[side];
        if (trace) trace.steps = trace.stepRefs.map(id => report.stepTables[side][Math.floor(id / 2)]);
      }
    }
  }
  return { ...result, family: report.model?.family, labels: packetLabels(report, projection),
    html: rangeHtml(local ? "compare-range" : basename(path), report, projection, local) };
}

if (Object.hasOwn(workerData, "rangeReport")) {
  parentPort.postMessage(await openRange(workerData).catch(e => ({ error: e.message })));
} else if (workerData.manifest) {
  parentPort.postMessage(await openReplay(workerData).catch(e => ({ error: e.message })));
} else if (workerData.preview === true) {
  const { before, after, packets, family } = workerData;
  parentPort.postMessage(JSON.parse(preview(before, after, packets, family)));
} else {
  const { text, family, packet, query, packets } = workerData;
  const result = query !== undefined ? searchRules(text, family, query)
    : packets !== undefined ? traceBatch(text, family, packets)
    : review(text, family, packet);
  parentPort.postMessage(JSON.parse(result));
}
