import { createHash } from "node:crypto";
import { constants, lstat, open, realpath } from "node:fs/promises";
import { isIP } from "node:net";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";

export type Family = "ipv4" | "ipv6";
export const batchName = (index: number) => "batch-" + String(index + 1).padStart(2, "0");
export const suffix = (family: Family) => family === "ipv6" ? "v6" : "v4";

function limits(family: Family) {
  const ext = suffix(family);
  return {
    ["before." + ext]: 256 * 1024, ["after." + ext]: 256 * 1024, "packets.json": 256 * 1024,
    "compare.sarif": 16 << 20, "analysis.sarif": 16 << 20, "merged.sarif": 16 << 20,
  };
}
const policyLimits = {
  "requirements.json": 256 * 1024, "before.verify.json": 16 << 20,
  "after.verify.json": 16 << 20, "projection.json": 1 << 20,
};
export function bundleFiles(manifest: string, families: Family[] = []) {
  const files = (family: Family) => ["replay.json", ...Object.keys(limits(family))];
  if (basename(manifest) === "capture.json") {
    return ["capture.json", "packets.json", ...families.flatMap((family, i) =>
      files(family).map(name => join(batchName(i), name)))];
  }
  const names = files(families[0] ?? "ipv4");
  if (["policy.json", "regressions.json"].includes(basename(manifest))) {
    names.push("policy.json", ...Object.keys(policyLimits));
  }
  if (basename(manifest) === "regressions.json") {
    names.push("regressions.json", "selection.json", ...files("ipv4").map(name => join("regression", name)));
  }
  return names;
}
const counters = ["verdictChanged", "pathChanged", "same", "undecided"] as const;
type Summary = Record<typeof counters[number], number>;

function exactKeys(value: unknown, keys: readonly string[]) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

// Only direct children of a checked directory are passed here. Check the opened file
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
    const ignoreBOM = /\.v[46]$/.test(name) ||
      ["packets.json", "requirements.json", "selection.json"].includes(name);
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM }).decode(bytes);
  } catch {
    throw new Error(name + " 不是有效的 UTF-8");
  }
}

// Load the same MoonBit validator in the worker and the standalone tests.
// A JS object alone cannot reveal discarded keys or rounded number tokens.
async function evidence(bytes: Buffer, name: string) {
  const text = decode(bytes, name);
  const modulePath = "./engine.mjs";
  const { evidenceError }: { evidenceError: (raw: string) => string } = await import(modulePath);
  const reason = evidenceError(text);
  if (reason) throw new Error(name + " " + reason);
  return text;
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

function validSummary(value: Summary) {
  return exactKeys(value, counters) && counters.every(k => Number.isSafeInteger(value[k]) && value[k] >= 0);
}

function readManifest(text: string): { sha256: Record<string, string>; summary: Summary; family?: Family } {
  const data = parse(text, "replay.json");
  const keys = ["format", "sha256", "summary"];
  if (data?.format === "moon-fwcheck-replay/v2" && (data.family === "ipv4" || data.family === "ipv6")) {
    keys.push("family");
  } else if (data?.format !== "moon-fwcheck-replay/v1") {
    throw new Error("回放清单格式不正确");
  }
  if (!exactKeys(data, keys) || !validHashes(data.sha256, Object.keys(limits(data.family ?? "ipv4"))) ||
      !validSummary(data.summary)) {
    throw new Error("回放清单格式不正确");
  }
  return data;
}

async function readChecked(dir: string, bounds: Record<string, number>, hashes: Record<string, string>) {
  const files: Record<string, string> = {};
  for (const [name, limit] of Object.entries(bounds)) {
    const bytes = await readFile(dir, name, limit);
    if (digest(bytes) !== hashes[name]) throw new Error(name + " 的 SHA-256 与清单不一致");
    files[name] = name.endsWith(".verify.json") || name.endsWith(".sarif")
      ? await evidence(bytes, name) : decode(bytes, name);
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

export function localPath(path: string) {
  return typeof path === "string" && isAbsolute(path) && !path.split(/[\\/]/).includes("..") &&
    (process.platform !== "win32" || /^[a-z]:[\\/][^:]+$/i.test(path));
}

// A range action may read only a rule explicitly selected by the user.
// Use the same bounded, no-link reader as the original report.
export function readRangeRule(path: string) {
  if (!localPath(path) || !/\.v[46]$/i.test(path)) throw new Error("请选择本地规则文件");
  return readFile(dirname(path), basename(path), 256 << 10);
}

// The native picker supplies only the Wasm. Never execute from the chosen
// folder. The caller pins both artifacts before staging their bytes.
export function readLocalEngine(path: string, limit: number) {
  if (!localPath(path)) throw new Error("请选择本地引擎文件");
  return readFile(dirname(path), basename(path), limit);
}

// The selected JSON is the only input. Neither source URI from the report
// participates in path resolution, including when checking a stale snapshot.
export async function readRangeReport(path: string, expected?: string) {
  if (!localPath(path) || !/\.json$/i.test(path)) throw new Error("请选择本地范围比较报告 JSON");
  const bytes = await readFile(dirname(path), basename(path), 16 << 20);
  const fingerprint = digest(bytes);
  if (expected !== undefined) {
    if (expected !== fingerprint) throw new Error("范围比较报告已变化，请重新打开");
    return { verified: true };
  }
  return { fingerprint, raw: decode(bytes, "范围比较报告") };
}

async function localDirectory(manifestPath: string, allowed: string[]) {
  if (!localPath(manifestPath) || !allowed.includes(basename(manifestPath))) {
    throw new Error("请选择本地目录中的 replay.json、policy.json、regressions.json 或 capture.json");
  }
  const dir = dirname(manifestPath);
  try {
    if (!(await lstat(dir)).isDirectory() || relative(dir, await realpath(dir))) throw new Error();
  } catch {
    throw new Error("回放目录不存在或包含链接");
  }
  return dir;
}

export async function loadBundle(manifestPath: string) {
  const dir = await localDirectory(manifestPath, ["replay.json", "policy.json"]);
  const name = basename(manifestPath);
  const manifest = await readFile(dir, "replay.json", 16 * 1024);
  let fingerprint = digest(manifest);
  const { sha256, summary, family } = readManifest(await evidence(manifest, "replay.json"));
  let policy: Record<string, string> | undefined;
  if (name === "policy.json") {
    if (family) throw new Error("策略核对仅支持 v1 回放清单");
    const bytes = await readFile(dir, name, 16 * 1024);
    const data = parse(await evidence(bytes, name), name);
    if (!exactKeys(data, ["format", "sha256"]) || data.format !== "moon-fwcheck-policy/v1" ||
        !validHashes(data.sha256, ["replay.json", ...Object.keys(policyLimits)])) {
      throw new Error("策略清单格式不正确");
    }
    if (data.sha256["replay.json"] !== fingerprint) throw new Error("replay.json 的 SHA-256 与策略清单不一致");
    policy = await readChecked(dir, policyLimits, data.sha256);
    fingerprint = digest(bytes);
  }
  const files = await readChecked(dir, limits(family ?? "ipv4"), sha256);
  const ext = suffix(family ?? "ipv4");
  if (family) {
    const queries = queriesFrom(files["packets.json"]!, 64);
    if (queries.some(q => familyOf(q) !== family) || total(summary) !== queries.length) {
      throw new Error("批次地址族或数量与查询不一致");
    }
  }
  checkReports(files);
  return {
    before: files["before." + ext]!, after: files["after." + ext]!, packets: files["packets.json"]!,
    sarif: files["merged.sarif"]!, fingerprint, summary,
    ...(family && { family }),
    ...(policy && { policy: { ...policy, "packets.json": files["packets.json"]! } }),
  };
}

type Query = { src: string; dst: string; proto: "tcp" | "udp"; sport: number; dport: number };
type Batch = { family: Family; records: number[] };
type Bundle = Awaited<ReturnType<typeof loadBundle>>;

// Bind both independent v1 replays to the original snapshots. The worker
// separately derives whether a child is required from the two range reports.
export async function loadRegressions(path: string) {
  const dir = await localDirectory(path, ["regressions.json"]);
  const bytes = await readFile(dir, "regressions.json", 16 * 1024);
  const data = parse(await evidence(bytes, "regressions.json"), "regressions.json");
  const keys = ["policy.json", "selection.json"];
  const child = "regression/replay.json";
  if (!exactKeys(data, ["format", "sha256"]) || data.format !== "moon-fwcheck-regressions/v1" ||
      !(validHashes(data.sha256, keys) || validHashes(data.sha256, [...keys, child]))) {
    throw new Error("新增回归清单格式不正确");
  }
  const bundle = await loadBundle(join(dir, "policy.json"));
  if (bundle.fingerprint !== data.sha256["policy.json"]) {
    throw new Error("policy.json 的 SHA-256 与新增回归清单不一致");
  }
  const files = await readChecked(dir, { "selection.json": 1 << 20 }, data.sha256);
  let regression: Bundle | undefined;
  if (data.sha256[child]) {
    regression = await loadBundle(join(dir, child));
    if (regression.family || regression.fingerprint !== data.sha256[child] ||
        regression.before !== bundle.before || regression.after !== bundle.after) {
      throw new Error("新增回归的回放清单或规则快照与策略包不一致");
    }
  } else {
    const entry = await lstat(join(dir, "regression")).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw new Error("无法检查新增回归目录");
    });
    if (entry) throw new Error("新增回归清单未绑定回放目录");
  }
  return { fingerprint: digest(bytes), bundle, selection: files["selection.json"]!, regression };
}

const familyOf = (q: Query): Family => isIP(q.src) === 6 ? "ipv6" : "ipv4";
const total = (summary: Summary) => counters.reduce((n, key) => n + summary[key], 0);

function queriesFrom(text: string, max: number): Query[] {
  const queries = parse(text, "packets.json");
  const port = (p: number) => Number.isInteger(p) && p >= 0 && p <= 65535;
  // The capture generator writes compact JSON. Also check the encoding so
  // duplicate object keys or rounded port numbers cannot alter record identity.
  if (!Array.isArray(queries) || !queries.length || queries.length > max ||
      JSON.stringify(queries) !== text.trim() ||
      !queries.every(q => exactKeys(q, ["src", "dst", "proto", "sport", "dport"]) &&
        typeof q.src === "string" && typeof q.dst === "string" && !q.src.includes("%") && !q.dst.includes("%") &&
        isIP(q.src) !== 0 && isIP(q.src) === isIP(q.dst) &&
        (q.proto === "tcp" || q.proto === "udp") && port(q.sport) && port(q.dport))) {
    throw new Error("查询数量或五元组不正确");
  }
  return queries;
}

// Reconstruct the partition from physical records. No manifest-supplied path,
// index or count is used to select a file or a record.
function partition(queries: Query[]): Batch[] {
  const batches: Batch[] = [];
  for (const family of ["ipv4", "ipv6"] as const) {
    const ids = queries.flatMap((q, i) => familyOf(q) === family ? [i + 1] : []);
    for (let i = 0; i < ids.length; i += 64) batches.push({ family, records: ids.slice(i, i + 64) });
  }
  return batches;
}

// Process one SARIF set at a time. Callers publish nothing until the complete
// capture has passed, including the last batch and the global summary.
export async function loadCapture(
  path: string,
  visit?: (bundle: Bundle, index: number, records: number[]) => void,
) {
  const dir = await localDirectory(path, ["capture.json"]);
  const raw = await readFile(dir, "capture.json", 16 * 1024);
  const data = parse(await evidence(raw, "capture.json"), "capture.json");
  const bytes = await readFile(dir, "packets.json", 256 * 1024);
  const queries = queriesFrom(decode(bytes, "packets.json"), 256);
  const batches = partition(queries);
  const keys = batches.map((_, i) => batchName(i) + "/replay.json");
  if (!exactKeys(data, ["format", "sha256", "summary", "batches"]) ||
      data.format !== "moon-fwcheck-capture/v1" || !validSummary(data.summary) ||
      !validHashes(data.sha256, ["packets.json", ...keys]) ||
      data.sha256["packets.json"] !== digest(bytes) || !isDeepStrictEqual(data.batches, batches)) {
    throw new Error("抓包清单、查询摘要或记录编号不正确");
  }
  const rules = new Map<Family, [string, string]>();
  const summary: Summary = { verdictChanged: 0, pathChanged: 0, same: 0, undecided: 0 };
  for (const [i, { family, records }] of batches.entries()) {
    const bundle = await loadBundle(join(dir, batchName(i), "replay.json"));
    const previous = rules.get(family);
    if (bundle.family !== family || bundle.fingerprint !== data.sha256[keys[i]!] ||
        !isDeepStrictEqual(parse(bundle.packets, "packets.json"), records.map(n => queries[n - 1])) ||
        (previous && (previous[0] !== bundle.before || previous[1] !== bundle.after))) {
      throw new Error(batchName(i) + " 的清单、规则或查询与抓包记录不一致");
    }
    rules.set(family, [bundle.before, bundle.after]);
    for (const key of counters) summary[key] += bundle.summary[key];
    visit?.(bundle, i, records);
  }
  if (!isDeepStrictEqual(summary, data.summary)) throw new Error("抓包统计与批次合计不符");
  return { fingerprint: digest(raw), summary };
}

export function sameBuffer(original: string, actual: string) {
  const raw = original.replaceAll("\r\n", "\n");
  const editor = actual.replaceAll("\r\n", "\n");
  return raw === editor || (raw.startsWith("\uFEFF") && raw.slice(1) === editor);
}
