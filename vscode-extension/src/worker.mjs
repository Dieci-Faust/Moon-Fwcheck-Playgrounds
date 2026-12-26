import { parentPort, workerData } from "node:worker_threads";
import { review, replay } from "./engine.mjs";
import { loadBundle } from "./bundle.js";
import { isDeepStrictEqual } from "node:util";

async function openReplay({ manifest, fingerprint }) {
  const bundle = await loadBundle(manifest);
  if (fingerprint) {
    if (fingerprint !== bundle.fingerprint) throw new Error("回放文件已替换，请重新打开报告");
    return { verified: true };
  }
  const { before, after, packets, sarif } = bundle;
  const result = JSON.parse(replay(before, after, packets, sarif));
  if (result.error) return result;
  if (!isDeepStrictEqual(bundle.summary, result.summary)) throw new Error("回放统计与复算结果不符");
  if (bundle.policy) {
    const { project } = await import("./policy.mjs");
    const { verifyPolicy } = await import("./policy-review.mjs");
    result.policy = verifyPolicy(bundle.policy, result, project);
  }
  return { ...result, before, after, fingerprint: bundle.fingerprint };
}

if (workerData.manifest) {
  parentPort.postMessage(await openReplay(workerData).catch(e => ({ error: e.message })));
} else {
  const { text, family, packet } = workerData;
  parentPort.postMessage(JSON.parse(review(text, family, packet)));
}
