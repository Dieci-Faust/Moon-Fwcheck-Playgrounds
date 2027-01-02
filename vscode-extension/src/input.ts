import * as vs from "vscode";
import { createHash } from "node:crypto";
import { lstat, realpath, stat } from "node:fs/promises";
import { unwatchFile, watchFile, type BigIntStats } from "node:fs";
import { dirname } from "node:path";
import { localPath, readRangeRule, sameBuffer } from "./bundle";

export type Input = {
  uri: vs.Uri; text: string; digest: string; dirty: boolean; version?: number;
  identity: string; resolved: vs.Uri; stamp: string;
};
// A document URI chooses the editor. Only the file system can tell whether
// other spellings (including case variants and hard links) share its bytes.
export const sameFile = (a: vs.Uri, b: vs.Uri) =>
  a.scheme === "file" && b.scheme === "file" && a.fsPath === b.fsPath;
// A file URI can name a network share. Never probe it while looking for
// aliases of a selected local file, even when the picker is later cancelled.
export const localDocument = (uri: vs.Uri) =>
  uri.scheme === "file" && !uri.authority && localPath(uri.fsPath);
const limit = 256 * 1024;

function key(info: BigIntStats, resolved: string) {
  return info.ino === 0n ? resolved : `${info.dev}:${info.ino}`;
}

function stamp(info: BigIntStats) {
  return [info.dev, info.ino, info.size, info.ctimeNs, info.mtimeNs].join(":");
}

export async function fileStamp(uri: vs.Uri) {
  const info = await lstat(uri.fsPath, { bigint: true });
  if (!info.isFile()) throw new Error("请选择本地文件");
  return stamp(info);
}

// Catch changes before delayed watcher notifications without opening either
// original on tab return.
export async function sameMetadata(input: Pick<Input, "uri" | "resolved" | "stamp">) {
  try {
    return await fileStamp(input.uri) === input.stamp &&
      sameFile(vs.Uri.file(await realpath(input.uri.fsPath)), input.resolved);
  } catch {
    return false;
  }
}

// An unrelated unsaved document may have no file on disk yet.
export async function diskIdentity(path: string) {
  if (!localPath(path)) return undefined;
  try {
    const info = await stat(path, { bigint: true });
    return key(info, info.ino === 0n ? await realpath(path) : path);
  } catch {
    return undefined;
  }
}

export async function dirtyAliases(except?: vs.Uri) {
  const docs = vs.workspace.textDocuments.filter(doc =>
    doc.isDirty && localDocument(doc.uri) && !(except && sameFile(except, doc.uri)));
  return new Set(await Promise.all(docs.map(doc => diskIdentity(doc.uri.fsPath))));
}

type WatchedFile = Pick<Input, "uri" | "resolved">;

export function matches(input: WatchedFile, uri: vs.Uri) {
  return sameFile(input.uri, uri) || sameFile(input.resolved, uri);
}

// VS Code's recursive workspace watcher can miss a newly created subtree.
// A write through another hard link may also have no event at this path.
// Poll only metadata for the selected files. The caller rechecks the actual
// snapshot on changes, so delayed or duplicate notifications are harmless.
export function watchInputs(inputs: WatchedFile[], changed: () => void): vs.Disposable {
  const paths = inputs.flatMap(({ uri, resolved }) => sameFile(uri, resolved) ? [uri] : [uri, resolved]);
  const watchers: vs.Disposable[] = [];
  const check = (uri: vs.Uri) => {
    if (inputs.some(input => matches(input, uri))) changed();
  };
  const dispose = () => { for (const watcher of watchers.splice(0)) watcher.dispose(); };
  try {
    for (const folder of new Set(paths.map(uri => dirname(uri.fsPath)))) {
      const watcher = vs.workspace.createFileSystemWatcher(new vs.RelativePattern(vs.Uri.file(folder), "*"));
      // Keep each handle available to dispose even if the next registration fails.
      watchers.push(watcher);
      watchers.push(watcher.onDidChange(check));
      watchers.push(watcher.onDidCreate(check));
      watchers.push(watcher.onDidDelete(check));
    }
    for (const { uri } of inputs) {
      watchFile(uri.fsPath, { persistent: false, interval: 1000 }, changed);
      watchers.push({ dispose: () => unwatchFile(uri.fsPath, changed) });
    }
    return { dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

function checkBOM(text: string) {
  if (text.startsWith("\uFEFF\uFEFF")) throw new Error("文件开头有重复的 UTF-8 BOM，请只保留一个");
}

export function limitedText(doc: vs.TextDocument) {
  if (doc.offsetAt(doc.lineAt(doc.lineCount - 1).range.end) > limit) throw new Error("文件不能超过 256 KiB");
  const text = doc.getText();
  if (Buffer.byteLength(text) > limit) throw new Error("文件不能超过 256 KiB");
  checkBOM(text);
  return text;
}

// Only explicitly selected local files. Keep a single BOM for the MoonBit
// reader. Decoding it away here would silently accept a second one.
export async function readInput(uri: vs.Uri, strictRule = false): Promise<Input> {
  if (uri.scheme !== "file") throw new Error("请选择本地文件");
  const inspect = () => stat(uri.fsPath, { bigint: true }).catch(() => undefined);
  const info = await inspect();
  if (!info?.isFile() || info.size > limit) throw new Error("请选择不超过 256 KiB 的本地文件");
  const path = await realpath(uri.fsPath).catch(() => undefined);
  if (!path) throw new Error("找不到所选文件，请重新选择");
  const identity = key(info, path);
  const bytes = strictRule ? await readRangeRule(uri.fsPath) : await vs.workspace.fs.readFile(uri);
  if (bytes.length > limit) throw new Error("文件不能超过 256 KiB");
  if ((await dirtyAliases(uri)).has(identity)) {
    throw new Error("同一文件在其他路径下有未保存的编辑，请先核对并保存或还原");
  }
  const after = await inspect();
  if (!after || key(after, path) !== identity || info.mtimeNs !== after.mtimeNs || BigInt(bytes.length) !== after.size) {
    throw new Error("读取时文件已变化，请重新选择或刷新");
  }
  let raw: string;
  try {
    raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error("请将规则和查询保存为 UTF-8 编码");
  }
  checkBOM(raw);
  const doc = vs.workspace.textDocuments.find(d => sameFile(uri, d.uri));
  const buffer = doc && limitedText(doc);
  if (!doc?.isDirty && buffer !== undefined && !sameBuffer(raw, buffer)) {
    throw new Error("编辑器与磁盘内容不同，请检查文件编码或重新加载");
  }
  const digest = createHash("sha256").update(bytes).digest("hex");
  return { uri, identity, stamp: stamp(after), resolved: vs.Uri.file(path), text: doc?.isDirty ? buffer! : raw,
    digest, dirty: !!doc?.isDirty, version: doc?.version };
}

export function sameSnapshot(input: Input, now: Input) {
  return input.identity === now.identity && sameFile(input.resolved, now.resolved) &&
    input.digest === now.digest && input.dirty === now.dirty && input.text === now.text;
}

export function unchanged(input: Input, now: Input) {
  return sameSnapshot(input, now) && (input.version === undefined || input.version === now.version);
}
