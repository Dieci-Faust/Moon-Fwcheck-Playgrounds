import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { isIP } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { localPath, readLocalEngine, suffix, type Family } from "./bundle";

// Moon-Fwcheck 0.5.0 (R15.5 local candidate) and its Windows runtime.
// Neither PATH nor a workspace setting may select a native executable.
const wasmSHA = "2ab842e0712f045805927c9129b8fb9da73081287a8098f71e5373243986f689";
const runtimeSHA = "5bac4179d426c9dcd276317d231be818efc635e7198eff7a58dbde7c3bd61971";
export const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
export type LocalReport = { raw: string; code: number };

function address(text: string, family: Family) {
  const [ip, prefix, ...rest] = text.split("/");
  const version = family === "ipv4" ? 4 : 6;
  return !rest.length && !!ip && !ip.includes("%") && isIP(ip) === version &&
    (prefix === undefined || (/^(0|[1-9]\d{0,2})$/.test(prefix) && +prefix <= (version === 4 ? 32 : 128)));
}

function ports(text: string) {
  if (!/^(0|[1-9]\d{0,4})(-(0|[1-9]\d{0,4}))?$/.test(text)) return;
  const [lo, hi] = text.split("-").map(Number);
  if (lo! > 65535 || (hi !== undefined && (hi > 65535 || hi < lo!))) return;
  return hi === undefined ? lo! : [lo!, hi];
}

export function parseRange(text: string, family: Family) {
  if (text.length > 256 || /[\r\n]/.test(text)) return;
  const [src, dst, protocol, from, to, ...rest] = text.trim().split(/\s+/);
  if (!src || !dst || !protocol || !from || !to || rest.length ||
      !address(src, family) || !address(dst, family) || !/^(tcp|udp)$/i.test(protocol)) return;
  const sport = ports(from), dport = ports(to);
  if (sport === undefined || dport === undefined) return;
  return { src, dst, proto: protocol.toLowerCase(), sport, dport };
}

export function validSteps(value: string) {
  return /^(0|[1-9]\d{0,4})$/.test(value) && Number(value) <= 50000;
}

async function pinned(path: string, expected: string, size: number) {
  const bytes = await readLocalEngine(path, size);
  if (bytes.length !== size || sha256(bytes) !== expected) {
    throw new Error("文件大小或 SHA-256 与固定版不符，已拒绝运行");
  }
  return bytes;
}

// Wait for close even on cancellation so cleanup never races a running child.
function execute(dir: string, family: Family, signal: AbortSignal): Promise<LocalReport> {
  signal.throwIfAborted();
  const ext = suffix(family);
  return new Promise((resolve, reject) => {
    const child = spawn(join(dir, "moonrun.exe"), ["main.wasm", "--", "compare-range",
      "before." + ext, "after." + ext, "query.json", "--family", family], {
      cwd: dir, env: { SystemRoot: process.env.SystemRoot }, shell: false, windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let failed: Error | undefined;
    const stop = (reason: string) => {
      failed ??= new Error(reason);
      child.kill();
    };
    const cancel = () => stop("已取消");
    signal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => stop("范围比较超时，请缩小查询"), 15000);
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > (16 << 20)) stop("范围报告超过 16 MiB");
      else chunks.push(chunk);
    });
    child.stderr.on("data", () => stop("引擎报告错误，请核对规则和查询或缩小范围"));
    child.on("error", () => { failed ??= new Error("无法启动固定版 MoonBit 运行时"); });
    child.once("close", code => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      if (failed) return reject(failed);
      if (code === null || ![0, 2, 3, 4].includes(code) || !size) return reject(new Error("范围比较未返回完整报告"));
      try {
        resolve({ raw: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks)), code });
      } catch {
        reject(new Error("范围报告编码无效"));
      }
    });
  });
}

export async function runLocalRange(wasmPath: string, family: Family, before: string, after: string,
  text: string, steps: string, signal: AbortSignal, check: () => Promise<void>, assertTrusted: () => void) {
  signal.throwIfAborted();
  if (process.platform !== "win32" || !/\.wasm$/i.test(wasmPath) || !["ipv4", "ipv6"].includes(family)) {
    throw new Error("请选择 Windows 本机的固定版 Wasm");
  }
  const fields = parseRange(text, family);
  if (!fields || !validSteps(steps)) throw new Error("查询或共享步数无效");
  const query = JSON.stringify({ ...fields, maxTotalSteps: Number(steps), maxRegions: 256, maxSteps: 10000 });
  const wasm = await pinned(wasmPath, wasmSHA, 749631);
  const runtime = await pinned(join(homedir(), ".moon", "bin", "moonrun.exe"), runtimeSHA, 33360384);
  if (!localPath(tmpdir())) throw new Error("需要本机临时目录");
  const base = await realpath(tmpdir());
  if (!localPath(base)) throw new Error("需要本机临时目录");
  const dir = await mkdtemp(join(base, "fwcheck-range-"));
  try {
    const ext = suffix(family);
    const files = new Map<string, string | Buffer>([
      ["query.json", query], ["before." + ext, before], ["after." + ext, after],
      ["main.wasm", wasm], ["moonrun.exe", runtime],
    ]);
    // Use a fresh private working directory and fixed, non-option filenames.
    // In particular, don't reopen the selected engine after checking its hash.
    for (const [name, bytes] of files) {
      signal.throwIfAborted();
      await writeFile(join(dir, name), bytes, { flag: "wx" });
    }
    const verify = async () => {
      for (const [name, bytes] of files) {
        const expected = name === "moonrun.exe" ? runtimeSHA : name === "main.wasm" ? wasmSHA : sha256(bytes);
        await pinned(join(dir, name), expected, Buffer.byteLength(bytes));
      }
      if ((await readdir(dir)).length !== files.size) throw new Error("临时目录内容已变化");
    };
    await check();
    await verify();
    // Reading the staged copies can outlive an edit or a trust change.
    await check();
    assertTrusted();
    const result = await execute(dir, family, signal);
    await verify();
    return result;
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
