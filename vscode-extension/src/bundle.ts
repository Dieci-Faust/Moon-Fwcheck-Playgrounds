import { createHash } from "node:crypto";
import { constants, lstat, open, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";

const limits = {
  "before.v4": 256 * 1024, "after.v4": 256 * 1024, "packets.json": 256 * 1024,
  "compare.sarif": 16 << 20, "analysis.sarif": 16 << 20, "merged.sarif": 16 << 20,
};
const policyLimits = {
  "requirements.json": 256 * 1024, "before.verify.json": 16 << 20,
  "after.verify.json": 16 << 20, "projection.json": 1 << 20,
};
export function bundleFiles(manifest: string) {
  const names = ["replay.json", ...Object.keys(limits)];
  if (basename(manifest) === "policy.json") names.push("policy.json", ...Object.keys(policyLimits));
  return names;
}
const counters = ["verdictChanged", "pathChanged", "same", "undecided"] as const;
type Summary = Record<typeof counters[number], number>;

function exactKeys(value: unknown, keys: readonly string[]) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

// Only names from the fixed layout are passed here. Check the opened file
// against the directory entry and never read beyond its advertised size + 1.
async function readFile(dir: string, name: string, limit: number) {
  const file = join(dir, name);
  try {
    const entry = await lstat(file);
    if (!entry.isFile() || entry.size > limit || relative(file, await realpath(file))) throw new Error();
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await handle.stat();
      if (!info.isFile() || entry.dev !== info.dev || entry.ino !== info.ino || info.size > limit) {
        throw new Error();
      }
      const bytes = Buffer.alloc(info.size + 1);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, null);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      if (offset !== info.size) throw new Error();
      return bytes.subarray(0, offset);
    } finally {
      await handle.close();
    }
  } catch {
    throw new Error(name + " 无法读取，请检查文件类型、位置和大小");
  }
}

function digest(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

function decode(bytes: Buffer, name: string) {
  try {
    // The MoonBit readers handle these BOMs. Preserve the input exactly.
    const ignoreBOM = name.endsWith(".v4") || name === "packets.json" || name === "requirements.json";
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM }).decode(bytes);
  } catch {
    throw new Error(name + " 不是有效的 UTF-8");
  }
}

function parse(text: string, name: string) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(name + " 不是有效的 JSON");
  }
}

function validHashes(hashes: unknown, names: string[]): hashes is Record<string, string> {
  return exactKeys(hashes, names) && Object.values(hashes as object).every(
    h => typeof h === "string" && /^[0-9a-f]{64}$/.test(h),
  );
}

function readManifest(text: string): { sha256: Record<string, string>; summary: Summary } {
  const data = parse(text, "replay.json");
  if (!exactKeys(data, ["format", "sha256", "summary"]) || data.format !== "moon-fwcheck-replay/v1" ||
      !validHashes(data.sha256, Object.keys(limits)) ||
      !exactKeys(data.summary, counters) ||
      !counters.every(k => Number.isSafeInteger(data.summary[k]) && data.summary[k] >= 0)) {
    throw new Error("回放清单格式不正确");
  }
  return data;
}

async function readChecked(dir: string, bounds: Record<string, number>, hashes: Record<string, string>) {
  const files: Record<string, string> = {};
  for (const [name, limit] of Object.entries(bounds)) {
    const bytes = await readFile(dir, name, limit);
    if (digest(bytes) !== hashes[name]) throw new Error(name + " 的 SHA-256 与清单不一致");
    files[name] = decode(bytes, name);
  }
  return files;
}

// P4 validates the schema. Here verify that its merged report still contains
// both comparison runs followed by the entire analysis run, in that order.
function checkReports(files: Record<string, string>) {
  function report(name: string, count: number) {
    const log = parse(files[name]!, name);
    const keys = ["version", "runs"];
    if (typeof log?.$schema === "string") keys.push("$schema");
    if (!exactKeys(log, keys) || log.version !== "2.1.0" ||
        !Array.isArray(log.runs) || log.runs.length !== count ||
        log.runs.some((r: unknown) => !r || typeof r !== "object" || Array.isArray(r))) {
      throw new Error(name + " 的 SARIF 结构不正确");
    }
    return log;
  }
  const pair = report("compare.sarif", 2);
  const single = report("analysis.sarif", 1);
  const merged = report("merged.sarif", 3);
  try {
    if ((pair.$schema ?? single.$schema) !== merged.$schema ||
        (single.$schema ?? pair.$schema) !== merged.$schema ||
        !isDeepStrictEqual([...pair.runs, ...single.runs], merged.runs)) {
      throw new Error();
    }
  } catch {
    throw new Error("合并报告与原始报告的顺序或内容不一致");
  }
}

export async function loadBundle(manifestPath: string) {
  const name = basename(manifestPath);
  if (!isAbsolute(manifestPath) || (name !== "replay.json" && name !== "policy.json") ||
      manifestPath.split(/[\\/]/).includes("..") ||
      (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(manifestPath))) {
    throw new Error("请选择本地回放目录中的 replay.json 或 policy.json");
  }
  const dir = dirname(manifestPath);
  try {
    if (!(await lstat(dir)).isDirectory() || relative(dir, await realpath(dir))) throw new Error();
  } catch {
    throw new Error("回放目录不存在或包含链接");
  }
  const manifest = await readFile(dir, "replay.json", 16 * 1024);
  let fingerprint = digest(manifest);
  let policy: Record<string, string> | undefined;
  if (name === "policy.json") {
    const bytes = await readFile(dir, name, 16 * 1024);
    const data = parse(decode(bytes, name), name);
    if (!exactKeys(data, ["format", "sha256"]) || data.format !== "moon-fwcheck-policy/v1" ||
        !validHashes(data.sha256, ["replay.json", ...Object.keys(policyLimits)])) {
      throw new Error("策略清单格式不正确");
    }
    if (data.sha256["replay.json"] !== fingerprint) throw new Error("replay.json 的 SHA-256 与策略清单不一致");
    policy = await readChecked(dir, policyLimits, data.sha256);
    fingerprint = digest(bytes);
  }
  const { sha256, summary } = readManifest(decode(manifest, "replay.json"));
  const files = await readChecked(dir, limits, sha256);
  checkReports(files);
  return {
    before: files["before.v4"]!, after: files["after.v4"]!, packets: files["packets.json"]!,
    sarif: files["merged.sarif"]!, fingerprint, summary,
    ...(policy && { policy: { ...policy, "packets.json": files["packets.json"]! } }),
  };
}

export function sameBuffer(original: string, actual: string) {
  const raw = original.replaceAll("\r\n", "\n");
  const editor = actual.replaceAll("\r\n", "\n");
  return raw === editor || (raw.startsWith("\uFEFF") && raw.slice(1) === editor);
}
