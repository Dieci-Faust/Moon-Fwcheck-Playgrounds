import * as vscode from "vscode";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { registerReplay } from "./replay";
import { registerPreview } from "./preview";
import { registerRange } from "./range";
import { Inspector, family, preset, range, rules, reveal } from "./inspector";

type Document = vscode.TextDocument;
export type Position = { line: number; start: number; end: number };
export type Finding = {
  code: string;
  message: string;
  severity: "error" | "warning" | "info";
  range: Position;
  relatedRange?: Position;
};
export type Snapshot = {
  id: number;
  issues: Finding[];
  busy: boolean;
  error?: string;
};
export type Trace = {
  table: string;
  entryChain: string;
  implicitDefaultAccept?: true;
  outcome: { kind: string; message: string; verdict?: string; reason?: string; target?: string };
  stopRange?: Position;
  steps: {
    chain: string;
    range: Position;
    event: {
      kind: string;
      action?: { kind: string; target?: string };
      reasons?: { kind: string; conditions?: string[] }[];
    };
  }[];
};
type Report = { parseDiagnostics: Finding[]; diagnostics: Finding[] };
const source = "Moon-Fwcheck";
const severity = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  info: vscode.DiagnosticSeverity.Information,
};
const explanations: Record<string, string> = {
  PARSE001: "无法识别这个符号", PARSE002: "表或指令格式有误", PARSE003: "链未声明或格式有误",
  PARSE004: "规则语法有误", PARSE005: "IP 或网段格式有误", PARSE006: "请检查协议或端口",
  FW002: "前面的规则已覆盖相同流量，处理方式相同", FW003: "部分条件重叠，处理方式不同", FW004: "链跳转存在循环",
  FW005: "跳转目标无效", FW006: "无法从入口到达此链", FW007: "敏感端口对较大范围开放",
  FW008: "请人工复核，分析可能不完整",
};

// Change only the editor presentation. The engine and exported reports keep
// their original severity and diagnostic codes.
function present(item: Finding): Finding {
  if (item.code === "FW001" && item.relatedRange) {
    return { ...item, severity: "warning",
      message: `第 ${item.range.line + 1} 行不会生效。第 ${item.relatedRange.line + 1} 行已先匹配这条规则涉及的全部流量。` };
  }
  const title = explanations[item.code];
  return title ? { ...item, message: title + " · " + item.message } : item;
}

function diagnostic(doc: Document, item: Finding) {
  const d = new vscode.Diagnostic(range(item.range), item.message, severity[item.severity]);
  d.source = source;
  d.code = item.code;
  if (item.relatedRange) {
    const location = new vscode.Location(doc.uri, range(item.relatedRange));
    d.relatedInformation = [new vscode.DiagnosticRelatedInformation(location,
      item.code === "FW001" ? "这里先匹配，后面的规则无法生效" : "相关规则")];
  }
  return d;
}

// Keep CPU-heavy analysis off the extension host. Each query uses just its
// input snapshot. Cancel superseded searches instead of queuing keystrokes.
function runWorker<T>(workerData: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = new Worker(join(__dirname, "worker.mjs"), { workerData, execArgv: [] });
    const cancel = () => {
      reject(new Error("已取消"));
      void worker.terminate();
    };
    signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => {
      reject(new Error("分析超时，请缩小输入范围重试"));
      void worker.terminate();
    }, workerData.manifest ? 60000 : 15000);
    let replied = false;
    worker.once("message", result => {
      replied = true;
      if ("error" in result) reject(new Error(result.error));
      else resolve(result);
    });
    worker.once("error", () => reject(new Error("无法运行内置分析器")));
    worker.once("exit", () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      if (!replied) reject(new Error("分析器未返回结果"));
    });
  });
}

export function activate(context: vscode.ExtensionContext) {
  const { window, workspace, commands, languages } = vscode;
  registerReplay(context, runWorker);
  const problems = languages.createDiagnosticCollection("moon-fwcheck");
  const timers = new Map<Document, NodeJS.Timeout>();
  const snapshots = new Map<Document, Snapshot>();
  const lenses = new vscode.EventEmitter<void>();
  const status = window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  status.command = "moon-fwcheck.inspect";
  status.name = source;
  const inspector = new Inspector(context, runWorker, doc => snapshots.get(doc),
    doc => check(doc, true));
  const previewQuery = registerPreview(context, runWorker, () => inspector.imported());
  registerRange(context, runWorker, previewQuery);
  let serial = 0;
  let queue = Promise.resolve();

  function updateStatus() {
    const doc = window.activeTextEditor?.document;
    const state = doc && snapshots.get(doc);
    if (!state) return status.hide();
    const count = state.issues.length;
    const label = state.busy ? "$(sync~spin) 正在检查" : state.error ? "$(warning) 检查失败" :
      count ? `$(warning) ${count} 条提示` : "$(check) 未发现问题";
    status.text = `Moon-Fwcheck · ${label}`;
    status.tooltip = (state.error ?? state.issues[0]?.message ?? "检查当前规则") + "\n点击打开规则检查、搜索和离线追踪";
    status.show();
  }

  function refresh(doc: Document) {
    updateStatus();
    inspector.refresh(doc);
    lenses.fire();
  }

  function cancel(doc: Document) {
    clearTimeout(timers.get(doc));
    timers.delete(doc);
  }

  function reset(doc: Document) {
    cancel(doc);
    problems.delete(doc.uri);
    const state: Snapshot = { id: ++serial, issues: [], busy: true };
    snapshots.set(doc, state);
    refresh(doc);
    return state;
  }

  // The snapshot identity changes on every edit, close and language change.
  // Queued or late results may never update a different document revision.
  async function check(doc: Document, manual = false) {
    if (doc.isClosed || !family(doc)) return;
    cancel(doc);
    const state = snapshots.get(doc) ?? reset(doc);
    state.busy = true;
    refresh(doc);
    const current = () => !doc.isClosed && snapshots.get(doc) === state;
    const job = queue.then(async () => {
      if (!current()) return;
      try {
        const report = await runWorker<Report>({ ...await rules(doc), packet: "" });
        if (!current()) return;
        state.issues = [...report.parseDiagnostics, ...report.diagnostics].map(present);
        state.error = undefined;
        problems.set(doc.uri, state.issues.map(item => diagnostic(doc, item)));
      } catch (error) {
        if (!current()) return;
        state.issues = [];
        state.error = error instanceof Error ? error.message : "检查未完成";
        problems.delete(doc.uri);
        if (manual) void window.showWarningMessage(source + " · " + state.error);
      }
      state.busy = false;
      refresh(doc);
    });
    queue = job.catch(() => undefined);
    await job;
  }

  function schedule(doc: Document) {
    if (!family(doc)) return;
    reset(doc);
    timers.set(doc, setTimeout(() => void check(doc), 250));
  }

  function command(id: string, run: (editor: vscode.TextEditor) => Promise<void>) {
    return commands.registerCommand("moon-fwcheck." + id, async () => {
      const editor = window.activeTextEditor;
      if (!editor || !family(editor.document)) {
        void window.showInformationMessage("请打开 .v4 或 .v6 规则文件");
        return;
      }
      await run(editor);
    });
  }

  function selectRule() {
    const doc = window.activeTextEditor?.document;
    if (doc && family(doc)) inspector.select(doc);
    updateStatus();
  }

  const selector = ["moon-fwcheck-v4", "moon-fwcheck-v6"];
  context.subscriptions.push(
    problems, status, lenses,
    workspace.onDidOpenTextDocument(schedule),
    workspace.onDidChangeTextDocument(e => {
      if (e.contentChanges.length) schedule(e.document);
    }),
    workspace.onDidCloseTextDocument(doc => {
      if (!snapshots.delete(doc)) return;
      cancel(doc);
      problems.delete(doc.uri);
      inspector.close(doc);
      updateStatus();
    }),
    window.onDidChangeActiveTextEditor(selectRule),
    languages.registerHoverProvider(selector, {
      provideHover(doc, position) {
        const state = snapshots.get(doc);
        if (!state) return;
        const matches = state.issues.flatMap((item, index) =>
          item.relatedRange && (position.line === item.range.line || position.line === item.relatedRange.line)
            ? [{ item, index }] : []);
        if (!matches.length) return;
        const md = new vscode.MarkdownString();
        md.isTrusted = { enabledCommands: ["moon-fwcheck.locate", "moon-fwcheck.inspect"] };
        for (const { item, index } of matches.slice(0, 3)) {
          md.appendText(item.message);
          for (const related of [false, true]) {
            const target = related ? item.relatedRange! : item.range;
            const args = encodeURIComponent(JSON.stringify([state.id, index, related]));
            const label = related ? (item.code === "FW001" ? "先匹配" : "相关位置") : "检查位置";
            md.appendMarkdown(`\n\n[${label} · 第 ${target.line + 1} 行](command:moon-fwcheck.locate?${args})\n\n`);
            // Untrusted rule text must never close a Markdown fence or add a command.
            const text = doc.lineAt(target.line).text;
            const fence = "`".repeat(Math.max(3, ...Array.from(text.matchAll(/`+/g), m => m[0].length + 1)));
            md.appendMarkdown(`${fence}\n${text}\n${fence}\n\n`);
          }
        }
        md.appendMarkdown("[在侧边栏查看全部结果](command:moon-fwcheck.inspect)");
        return new vscode.Hover(md, doc.lineAt(position.line).range);
      },
    }),
    languages.registerCodeLensProvider(selector, {
      onDidChangeCodeLenses: lenses.event,
      provideCodeLenses(doc) {
        const state = snapshots.get(doc);
        if (!state) return [];
        return state.issues.flatMap((item, index) => item.code === "FW001" && item.relatedRange ?
          [new vscode.CodeLens(range(item.range), {
            title: `$(warning) 此规则不会生效 · 查看先匹配的第 ${item.relatedRange.line + 1} 行`,
            command: "moon-fwcheck.locate", arguments: [state.id, index, true],
          })] : []);
      },
    }),
    commands.registerCommand("moon-fwcheck.locate", (id: number, index: number, related: boolean) => {
      const editor = window.activeTextEditor;
      const state = editor && snapshots.get(editor.document);
      if (!editor || !state || state.id !== id || !Number.isInteger(index)) return false;
      const item = state.issues[index];
      const target = related ? item?.relatedRange : item?.range;
      if (!target) return false;
      reveal(editor, target);
      return true;
    }),
    command("check", async ({ document }) => {
      await check(document, true);
      if (window.activeTextEditor?.document === document) await inspector.focus();
    }),
    command("related", async editor => {
      const doc = editor.document;
      const version = doc.version;
      if (!problems.has(doc.uri)) await check(doc, true);
      if (window.activeTextEditor !== editor || doc.isClosed || doc.version !== version) return;
      const line = editor.selection.start.line;
      const items = snapshots.get(doc)?.issues ?? [];
      const target = items.find(d => d.range.line === line && d.relatedRange)?.relatedRange ??
        items.find(d => d.relatedRange?.line === line)?.range;
      if (target) reveal(editor, target);
      else void window.showInformationMessage("请把光标移到带有关联提示的规则行");
    }),
    command("trace", async editor => {
      const doc = editor.document;
      const version = doc.version;
      const packet = await window.showInputBox({
        title: "Moon-Fwcheck · 高级查询",
        prompt: "输入单个查询 JSON。批量导入或填写表单可点击状态栏的 Moon-Fwcheck",
        value: JSON.stringify(preset(doc)),
        validateInput: value => value.trim().length ? undefined : "请输入查询",
      });
      if (!packet || doc.isClosed || doc.version !== version ||
          (window.activeTextEditor && window.activeTextEditor.document !== doc)) return;
      await inspector.advanced(doc, packet);
    }),
    { dispose() {
      timers.forEach(timer => clearTimeout(timer));
      timers.clear();
      snapshots.clear();
    } },
  );
  workspace.textDocuments.forEach(schedule);
  selectRule();
}
