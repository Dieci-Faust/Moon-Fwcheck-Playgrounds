import * as vs from "vscode";
import { basename, dirname, join } from "node:path";
import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { diskIdentity, limitedText, matches, readInput, unchanged, type Input } from "./input";
import { panelHtml } from "./panel";
import type { Position, Snapshot, Trace } from "./extension";

type Document = vs.TextDocument;
export type Run = <T>(data: Record<string, unknown>, signal?: AbortSignal) => Promise<T>;
type Traced = Trace & {
  packet: {
    sourceIp: string; destinationIp: string; protocol: string;
    sourcePort: number; destinationPort: number;
    inIface?: string | null; outIface?: string | null;
  };
};
type Batch = {
  id: number;
  name: string;
  busy: boolean;
  traces: Traced[];
  error?: string;
};
type Jump = {
  kind: "issue" | "related" | "hit" | "stop" | "step";
  index: number;
  step?: number;
  id?: number;
  query?: string;
};
type Message = { type: string; revision?: number; query?: string; packet?: unknown } & Partial<Jump>;

export function family(doc: Document) {
  if (doc.uri.scheme !== "file" && doc.uri.scheme !== "untitled") return;
  if (doc.languageId === "moon-fwcheck-v4") return "ipv4";
  if (doc.languageId === "moon-fwcheck-v6") return "ipv6";
}

export async function rules(doc: Document) {
  const text = limitedText(doc);
  // VS Code may already have consumed a BOM before the first visible one.
  if (text.startsWith("\uFEFF") && doc.uri.scheme === "file") await readInput(doc.uri);
  return { text, family: family(doc) };
}

export function preset(doc: Document) {
  const v4 = family(doc) === "ipv4";
  return {
    src: v4 ? "192.0.2.10" : "2001:db8:1::10",
    dst: v4 ? "198.51.100.20" : "2001:db8:2::20",
    proto: "tcp", sport: 49152, dport: 443,
  };
}

export function range({ line, start, end }: Position) {
  return new vs.Range(line, start, line, end);
}

export function reveal(editor: vs.TextEditor, position: Position) {
  const target = range(position);
  editor.selection = new vs.Selection(target.start, target.end);
  editor.revealRange(target, vs.TextEditorRevealType.InCenterIfOutsideViewport);
}

const verdicts: Record<string, string> = { ACCEPT: "允许通过", DROP: "丢弃", REJECT: "拒绝" };
const unknown: Record<string, string> = {
  noDefaultPolicy: "入口链没有默认策略", missingTable: "找不到规则表", missingEntryChain: "找不到入口链",
  familyMismatch: "地址与规则的地址族不同", missingTarget: "找不到目标链", invalidTarget: "不能跳到内置链",
  unmodeledTarget: "暂不支持此目标", loop: "链跳转形成循环", stepLimit: "已达到追踪步数上限",
  missingInputInterface: "缺少入站接口", missingOutputInterface: "缺少出站接口", unmodeledMatch: "存在不支持的条件",
};

export function summary({ outcome, steps, implicitDefaultAccept }: Trace) {
  if (implicitDefaultAccept) return "片段缺少链声明，推定默认放行。参考行不是放行规则。";
  const { kind, verdict, reason, target } = outcome;
  if (verdict) {
    const label = kind === "defaultPolicy" ? "按链的默认策略" : "按匹配的规则";
    return label + (verdicts[verdict] ?? verdict);
  }
  let detail = unknown[kind] ?? outcome.message;
  if (kind === "incompletePolicy") detail = reason === "missingCommit" ? "规则表缺少 COMMIT" : "规则表含解析错误";
  if (kind === "uncertainMatch") {
    detail = steps.at(-1)?.event.reasons?.map(r => unknown[r.kind] ?? r.kind).join("、") || "规则是否匹配尚不确定";
  }
  return "未裁决 · " + detail + (target ? " " + target : "");
}

function message(error: unknown) {
  return error instanceof vs.FileSystemError ? "无法读取所选文件，请检查文件位置和权限" :
    error instanceof Error ? error.message : "操作未完成";
}

export class Inspector implements vs.WebviewViewProvider {
  private view?: vs.WebviewView;
  private doc?: Document;
  private snapshot?: Snapshot;
  private revision = 0;
  private searchJob?: AbortController;
  private batchJob?: AbortController;
  private batchId = 0;
  private batch?: Batch;
  private input?: Input;
  private watchers: vs.FileSystemWatcher[] = [];
  private hits?: { query: string; positions: Position[]; error?: string };

  constructor(
    context: vs.ExtensionContext,
    private run: Run,
    private get: (doc: Document) => Snapshot | undefined,
    private check: (doc: Document) => Promise<void>,
  ) {
    context.subscriptions.push(
      vs.window.registerWebviewViewProvider("moon-fwcheck.inspector", this, {
        webviewOptions: { retainContextWhenHidden: true },
      }),
      vs.commands.registerCommand("moon-fwcheck.inspect", () => this.focus()),
      vs.commands.registerCommand("moon-fwcheck.importPackets", (uri?: vs.Uri) => {
        const current = vs.window.activeTextEditor?.document.uri;
        return this.importPackets(uri ?? (current?.fsPath.toLowerCase().endsWith(".json") ? current : undefined))
          .catch(error => { this.warn(error); return false; });
      }),
      vs.workspace.onDidChangeTextDocument(e => {
        if (e.contentChanges.length) this.inputEdited(e.document.uri);
      }),
      vs.workspace.onDidSaveTextDocument(doc => this.inputEdited(doc.uri)),
      vs.workspace.onDidCloseTextDocument(doc => {
        if (this.input && matches(this.input, doc.uri)) void this.inputCurrent();
      }),
      { dispose: () => this.reset() },
    );
  }

  resolveWebviewView(view: vs.WebviewView) {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [] };
    const listener = view.webview.onDidReceiveMessage((data: Message) => {
      if (data && this.view === view) void this.receive(data).catch(e => this.warn(e));
    });
    view.onDidDispose(() => {
      listener.dispose();
      if (this.view === view) this.view = undefined;
    });
    view.webview.html = panelHtml(randomBytes(18).toString("base64"));
  }

  async focus() {
    await vs.commands.executeCommand("moon-fwcheck.inspector.focus");
  }

  private warn(error: unknown) {
    void vs.window.showWarningMessage("Moon-Fwcheck · " + message(error));
  }

  private reset() {
    this.searchJob?.abort();
    this.batchJob?.abort();
    this.setInput();
    this.hits = this.batch = undefined;
    this.revision++;
  }

  select(doc?: Document) {
    const snapshot = doc && this.get(doc);
    if (this.doc === doc && this.snapshot === snapshot) return;
    this.reset();
    this.doc = doc;
    this.snapshot = snapshot;
    this.state();
  }

  refresh(doc: Document) {
    if (doc !== this.doc) return;
    if (this.snapshot !== this.get(doc)) this.select(doc);
    else this.state();
  }

  close(doc: Document) {
    if (this.doc === doc) this.select();
  }

  private post(type: string, fields: object) {
    void this.view?.webview.postMessage({ type, revision: this.revision, ...fields });
  }

  private state() {
    if (!this.view) return;
    const doc = this.doc, state = this.snapshot;
    if (!doc || !state) return this.post("state", { issues: [] });
    const issues = state.issues.map(({ code, message, severity, range, relatedRange }) => ({
      code, message, severity, line: range.line + 1, text: doc.lineAt(range.line).text,
      relatedLine: relatedRange && relatedRange.line + 1,
      relatedText: relatedRange && doc.lineAt(relatedRange.line).text,
    }));
    this.post("state", {
      file: basename(doc.fileName), family: family(doc), issues, busy: state.busy, error: state.error,
    });
  }

  private sendHits() {
    const doc = this.doc;
    if (!doc || !this.hits) return;
    const { positions, query, error } = this.hits;
    const hits = positions.map(({ line }) => ({ line: line + 1, text: doc.lineAt(line).text }));
    this.post("hits", { query, hits, error });
  }

  private async search(doc: Document, query: string) {
    this.searchJob?.abort();
    const job = this.searchJob = new AbortController();
    this.hits = undefined;
    try {
      const { hits } = await this.run<{ hits: { range: Position }[] }>({ ...await rules(doc), query }, job.signal);
      if (job.signal.aborted) return;
      this.hits = { query, positions: hits.map(hit => hit.range) };
    } catch (error) {
      if (job.signal.aborted) return;
      this.hits = { query, positions: [], error: message(error) };
    }
    this.sendHits();
  }

  private sendBatch() {
    if (!this.view || !this.doc || !this.batch) return;
    const doc = this.doc;
    const traces = this.batch.traces.map(trace => ({
      ...trace, summary: summary(trace),
      stopText: trace.stopRange && doc.lineAt(trace.stopRange.line).text,
    }));
    this.post("batch", { ...this.batch, traces });
  }

  private setInput(input?: Input) {
    for (const watcher of this.watchers.splice(0)) watcher.dispose();
    this.input = input;
    if (!input) return;
    const check = (uri: vs.Uri) => {
      if (this.input === input && matches(input, uri)) void this.inputCurrent();
    };
    for (const folder of new Set([dirname(input.uri.fsPath), dirname(input.resolved.fsPath)])) {
      const watcher = vs.workspace.createFileSystemWatcher(new vs.RelativePattern(vs.Uri.file(folder), "*"));
      this.watchers.push(watcher);
      watcher.onDidChange(check);
      watcher.onDidCreate(check);
      watcher.onDidDelete(check);
    }
  }

  private inputEdited(uri: vs.Uri) {
    const input = this.input;
    if (!input || uri.scheme !== "file") return;
    if (matches(input, uri)) return this.invalidateInput();
    void diskIdentity(uri.fsPath).then(key => {
      if (input === this.input && input.identity === key) this.invalidateInput();
    });
  }

  private invalidateInput() {
    this.batchJob?.abort();
    this.setInput();
    this.batch = { id: ++this.batchId, busy: false, name: "", traces: [], error: "查询文件已变化，请重新导入 JSON" };
    this.sendBatch();
  }

  private async inputCurrent() {
    const input = this.input;
    if (!input) return true;
    const current = await readInput(input.uri).catch(() => undefined);
    if (input !== this.input) return false;
    if (current && unchanged(input, current)) return true;
    this.invalidateInput();
    return false;
  }

  // Capture the original JSON before opening the other rule document can
  // reset the single-file inspector. Never reconstruct it from trace fields.
  imported() {
    const input = this.input;
    if (input && this.batch?.traces.length) return input;
  }

  private async trace(doc: Document, name: string, input: string | vs.Uri) {
    this.batchJob?.abort();
    const job = this.batchJob = new AbortController();
    const batch: Batch = { id: ++this.batchId, name, busy: true, traces: [] };
    this.batch = batch;
    this.setInput();
    this.sendBatch();
    try {
      let packets: string;
      if (typeof input === "string") packets = input;
      else {
        if (!input.fsPath.toLowerCase().endsWith(".json")) throw new Error("请选择本地查询 JSON 文件");
        const source = await readInput(input);
        if (job.signal.aborted) return;
        this.setInput(source);
        packets = source.text;
      }
      const result = await this.run<{ traces: Traced[] }>({ ...await rules(doc), packets }, job.signal);
      if (job.signal.aborted) return;
      if (!(await this.inputCurrent()) || job.signal.aborted) return;
      batch.traces = result.traces;
    } catch (error) {
      if (job.signal.aborted) return;
      this.setInput();
      batch.error = message(error);
    }
    batch.busy = false;
    this.sendBatch();
    return batch;
  }

  async advanced(doc: Document, packet: string) {
    this.select(doc);
    const revision = this.revision;
    await this.focus();
    if (revision !== this.revision) return;
    const batch = await this.trace(doc, "手动查询", packet);
    if (batch?.traces.length === 1) await this.jump(doc, { kind: "stop", index: 0, id: batch.id });
  }

  private async jump(doc: Document, data: Jump) {
    if (!Number.isSafeInteger(data.index)) return;
    const { kind, index } = data;
    const revision = this.revision;
    let target: Position | undefined;
    if (kind === "issue" || kind === "related") {
      const finding = this.snapshot?.issues[index];
      target = kind === "issue" ? finding?.range : finding?.relatedRange;
    } else if (kind === "hit" && this.hits && data.query === this.hits.query) {
      target = this.hits.positions[index];
    } else if ((kind === "step" || kind === "stop") && this.batch && data.id === this.batch.id) {
      const trace = this.batch.traces[index];
      target = kind === "stop" ? trace?.stopRange :
        data.step !== undefined && Number.isSafeInteger(data.step) ? trace?.steps[data.step]?.range : undefined;
      if (!(await this.inputCurrent())) return;
    }
    if (!target || revision !== this.revision || doc.isClosed) return;
    const editor = vs.window.activeTextEditor?.document === doc ? vs.window.activeTextEditor :
      await vs.window.showTextDocument(doc, { preview: false });
    if (revision === this.revision && (data.id === undefined || data.id === this.batch?.id)) reveal(editor, target);
  }

  private async open(sample: boolean) {
    let doc: Document;
    if (sample) {
      const content = await readFile(join(__dirname, "https.v4"), "utf8");
      doc = await vs.workspace.openTextDocument({ language: "moon-fwcheck-v4", content });
    } else {
      const uri = (await vs.window.showOpenDialog({
        title: "选择用于检查的规则", canSelectMany: false, filters: { "防火墙规则": ["v4", "v6"] },
      }))?.[0];
      if (!uri) return;
      doc = await vs.workspace.openTextDocument(uri);
      if (!family(doc)) throw new Error("请选择本地 .v4 或 .v6 规则文件");
    }
    await vs.window.showTextDocument(doc, { preview: false });
    this.select(doc);
    return doc;
  }

  private async importPackets(uri?: vs.Uri) {
    const doc = this.doc ?? await this.open(false);
    if (!doc) return false;
    const revision = this.revision;
    uri ??= (await vs.window.showOpenDialog({
      title: "选择包含单个查询或查询数组的 JSON", canSelectMany: false, filters: { "查询文件": ["json"] },
    }))?.[0];
    if (!uri) return false;
    await this.focus();
    if (revision !== this.revision) throw new Error("规则已变化，请重新导入");
    const result = await this.trace(doc, basename(uri.fsPath), uri);
    return !!result?.traces.length;
  }

  private async receive(data: Message) {
    if (data.type === "ready") {
      this.state();
      this.sendHits();
      this.sendBatch();
      return;
    }
    if (data.revision !== this.revision) return;
    if (data.type === "open" || data.type === "sample") return this.open(data.type === "sample");
    if (data.type === "replay") return vs.commands.executeCommand("moon-fwcheck.replay");
    if (data.type === "compare") return vs.commands.executeCommand("moon-fwcheck.compare");
    if (data.type === "import") return this.importPackets();
    const doc = this.doc;
    if (!doc || !this.snapshot || doc.isClosed) return;
    if (data.type === "check") return this.check(doc);
    if (data.type === "advanced") {
      await vs.window.showTextDocument(doc, { preview: false });
      if (data.revision !== this.revision || this.doc !== doc || doc.isClosed) return;
      return vs.commands.executeCommand("moon-fwcheck.trace");
    }
    if (data.type === "demo") {
      const first = preset(doc);
      return this.trace(doc, "试用数据", JSON.stringify([first, { ...first, dport: 80 },
        { ...first, proto: "udp", dport: 53 }]));
    }
    if (data.type === "search" && typeof data.query === "string") return this.search(doc, data.query);
    if (data.type === "jump" && data.kind && data.index !== undefined) {
      return this.jump(doc, { ...data, kind: data.kind, index: data.index });
    }
    if (data.type === "simulate" && data.packet && typeof data.packet === "object") {
      return this.trace(doc, "单包追踪", JSON.stringify(data.packet));
    }
  }
}
