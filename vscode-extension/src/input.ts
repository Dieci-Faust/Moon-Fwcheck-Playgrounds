import * as vs from "vscode";
import { createHash } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import type { BigIntStats } from "node:fs";
import { sameBuffer } from "./bundle";

export type Input = {
  uri: vs.Uri; text: string; digest: string; dirty: boolean; version?: number;
  identity: string; resolved: vs.Uri;
};
// A document URI chooses the editor. Only the file system can tell whether
// other spellings (including case variants and hard links) share its bytes.
export const sameFile = (a: vs.Uri, b: vs.Uri) =>
  a.scheme === "file" && b.scheme === "file" && a.fsPath === b.fsPath;
const limit = 256 * 1024;

function key(info: BigIntStats, resolved: string) {
  return info.ino === 0n ? resolved : `${info.dev}:${info.ino}`;
}

// An unrelated unsaved document may have no file on disk yet.
export async function diskIdentity(path: string) {
  try {
    const info = await stat(path, { bigint: true });
    return key(info, info.ino === 0n ? await realpath(path) : path);
  } catch {
    return undefined;
  }
}

export async function dirtyAliases(except?: vs.Uri) {
  const docs = vs.workspace.textDocuments.filter(doc =>
    doc.isDirty && doc.uri.scheme === "file" && !(except && sameFile(except, doc.uri)));
  return new Set(await Promise.all(docs.map(doc => diskIdentity(doc.uri.fsPath))));
}

export function matches(input: Input, uri: vs.Uri) {
  return sameFile(input.uri, uri) || sameFile(input.resolved, uri);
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
export async function readInput(uri: vs.Uri): Promise<Input> {
  if (uri.scheme !== "file") throw new Error("请选择本地文件");
  const inspect = () => stat(uri.fsPath, { bigint: true }).catch(() => undefined);
  const info = await inspect();
  if (!info?.isFile() || info.size > limit) throw new Error("请选择不超过 256 KiB 的本地文件");
  const path = await realpath(uri.fsPath).catch(() => undefined);
  if (!path) throw new Error("找不到所选文件，请重新选择");
  const identity = key(info, path);
  const bytes = await vs.workspace.fs.readFile(uri);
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
  return { uri, identity, resolved: vs.Uri.file(path), text: doc?.isDirty ? buffer! : raw,
    digest, dirty: !!doc?.isDirty, version: doc?.version };
}

export function unchanged(input: Input, now: Input) {
  return input.identity === now.identity && sameFile(input.resolved, now.resolved) &&
    input.digest === now.digest && input.dirty === now.dirty &&
    (input.version === undefined || input.version === now.version) && input.text === now.text;
}
