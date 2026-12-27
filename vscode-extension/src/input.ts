import * as vs from "vscode";
import { createHash } from "node:crypto";
import { relative } from "node:path";
import { sameBuffer } from "./bundle";

export type Input = {
  uri: vs.Uri; text: string; digest: string; dirty: boolean; version?: number;
};
export const sameFile = (a: vs.Uri, b: vs.Uri) =>
  a.scheme === "file" && b.scheme === "file" && relative(a.fsPath, b.fsPath) === "";
const limit = 256 * 1024;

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
  const info = await vs.workspace.fs.stat(uri);
  if (!(info.type & vs.FileType.File) || info.size > limit) throw new Error("请选择不超过 256 KiB 的本地文件");
  const bytes = await vs.workspace.fs.readFile(uri);
  if (bytes.length > limit) throw new Error("文件不能超过 256 KiB");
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
  return { uri, text: doc?.isDirty ? buffer! : raw, digest, dirty: !!doc?.isDirty, version: doc?.version };
}

export function unchanged(input: Input, now: Input) {
  return input.digest === now.digest && input.dirty === now.dirty &&
    (input.version === undefined || input.version === now.version) && input.text === now.text;
}
