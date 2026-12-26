import * as vscode from "vscode";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { registerReplay } from "./replay";

type Document = vscode.TextDocument;
export type Position = { line: number; start: number; end: number };
type Finding = {
  code: string;
  message: string;
  severity: "error" | "warning" | "info";
  range: Position;
  relatedRange?: Position;
};
export type Trace = {
  table: string;
  entryChain: string;
  outcome: { kind: string; message: string };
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
type Report = { parseDiagnostics: Finding[]; diagnostics: Finding[]; traces: Trace[] };
const source = "Moon-Fwcheck";
const severity = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  info: vscode.DiagnosticSeverity.Information,
};

function family(doc: Document) {
  if (doc.uri.scheme !== "file" && doc.uri.scheme !== "untitled") return;
  if (doc.languageId === "moon-fwcheck-v4") return "ipv4";
  if (doc.languageId === "moon-fwcheck-v6") return "ipv6";
}

function range({ line, start, end }: Position) {
  return new vscode.Range(line, start, line, end);
}

function diagnostic(doc: Document, item: Finding) {
  const d = new vscode.Diagnostic(range(item.range), item.message, severity[item.severity]);
  d.source = source;
  d.code = item.code;
  if (item.relatedRange) {
    const location = new vscode.Location(doc.uri, range(item.relatedRange));
    d.relatedInformation = [new vscode.DiagnosticRelatedInformation(location, "Related rule")];
  }
  return d;
}

function reveal(editor: vscode.TextEditor, target: vscode.Range) {
  editor.selection = new vscode.Selection(target.start, target.end);
  editor.revealRange(target, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}

// Keep CPU-heavy analysis off the extension host. A worker only receives one
// snapshot, never a filename, workspace contents or a path to a local binary.
function review(doc: Document, packet: string): Promise<Report> {
  const units = doc.offsetAt(doc.lineAt(doc.lineCount - 1).range.end);
  if (units > 256 * 1024) throw new Error("规则文件不能超过 256 KiB");
  return runWorker({ text: doc.getText(), family: family(doc), packet });
}

function runWorker<T>(workerData: Record<string, unknown>): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(__dirname, "worker.mjs"), {
      workerData,
      execArgv: [],
    });
    const timer = setTimeout(() => {
      reject(new Error("分析超时"));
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
      if (!replied) reject(new Error("分析器未返回结果"));
    });
  });
}

function traceItems(trace: Trace) {
  const items = trace.steps.map(({ chain, event, range: position }, i) => {
    const action = event.action;
    const reasons = event.reasons?.map(r => [r.kind, ...(r.conditions ?? [])].join(" "));
    return {
      label: `${i + 1}. L${position.line + 1} · ${chain}`,
      description: [event.kind, action?.kind.toUpperCase(), action?.target].filter(Boolean).join(" "),
      detail: reasons?.join(", "),
      position,
    };
  });
  if (trace.stopRange) items.push({
    label: `结果 · L${trace.stopRange.line + 1}`,
    description: trace.outcome.message,
    detail: trace.outcome.kind,
    position: trace.stopRange,
  });
  return items;
}

export function activate(context: vscode.ExtensionContext) {
  const { window, workspace, commands } = vscode;
  registerReplay(context, runWorker);
  const problems = vscode.languages.createDiagnosticCollection("moon-fwcheck");
  const timers = new Map<Document, NodeJS.Timeout>();
  const failures = new Map<Document, string>();
  const status = window.createStatusBarItem(vscode.StatusBarAlignment.Right);
  status.command = "moon-fwcheck.check";
  let disposed = false;
  let queue = Promise.resolve();

  function updateStatus() {
    const doc = window.activeTextEditor?.document;
    const reason = doc && failures.get(doc);
    if (!reason) return status.hide();
    status.text = "$(warning) Moon-Fwcheck";
    status.tooltip = reason;
    status.show();
  }

  function cancel(doc: Document) {
    clearTimeout(timers.get(doc));
    timers.delete(doc);
  }

  function clear(doc: Document) {
    cancel(doc);
    problems.delete(doc.uri);
    failures.delete(doc);
    updateStatus();
  }

  // Serialize work across documents. Drop queued and completed snapshots
  // after edits, language changes or closing/reopening the same URI.
  function check(doc: Document, manual = false, packet = "") {
    if (!packet) cancel(doc);
    const version = doc.version;
    const initialFamily = family(doc);
    const current = () => !disposed && !doc.isClosed && version === doc.version &&
      initialFamily !== undefined && initialFamily === family(doc);
    const job = queue.then(async () => {
      if (!current()) return;
      try {
        const report = await review(doc, packet);
        if (!current()) return;
        const findings = [...report.parseDiagnostics, ...report.diagnostics];
        problems.set(doc.uri, findings.map(item => diagnostic(doc, item)));
        failures.delete(doc);
        updateStatus();
        return report;
      } catch (error) {
        if (!current()) return;
        const message = error instanceof Error ? error.message : "检查未完成";
        // A bad packet must not erase the document's static findings.
        if (!packet) {
          problems.delete(doc.uri);
          failures.set(doc, message);
          updateStatus();
        }
        if (manual) void window.showWarningMessage(source + " · " + message);
      }
    });
    queue = job.then(() => undefined, () => undefined);
    return job;
  }

  function schedule(doc: Document) {
    if (!family(doc)) return;
    clear(doc);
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

  context.subscriptions.push(
    problems, status,
    workspace.onDidOpenTextDocument(schedule),
    workspace.onDidChangeTextDocument(e => {
      if (e.contentChanges.length) schedule(e.document);
    }),
    workspace.onDidCloseTextDocument(doc => {
      if (family(doc) || timers.has(doc) || failures.has(doc)) clear(doc);
    }),
    window.onDidChangeActiveTextEditor(updateStatus),
    command("check", async ({ document }) => {
      const report = await check(document, true);
      if (report && window.activeTextEditor?.document === document) {
        const count = report.parseDiagnostics.length + report.diagnostics.length;
        window.setStatusBarMessage(`Moon-Fwcheck · ${count} 条诊断`, 4000);
      }
    }),
    command("related", async editor => {
      const doc = editor.document;
      const version = doc.version;
      if (!problems.has(doc.uri) && !(await check(doc, true))) return;
      if (window.activeTextEditor !== editor || doc.isClosed || doc.version !== version) return;
      const cursor = editor.selection.start;
      const related = problems.get(doc.uri)?.find(d =>
        d.relatedInformation?.length && d.range.contains(cursor) && !d.range.end.isEqual(cursor)
      )?.relatedInformation?.[0];
      if (related) reveal(editor, related.location.range);
      else void window.showInformationMessage("请把光标移到带有关联位置的诊断上");
    }),
    command("trace", async editor => {
      const doc = editor.document;
      const version = doc.version;
      const current = () => window.activeTextEditor === editor && !doc.isClosed && doc.version === version;
      const v4 = family(doc) === "ipv4";
      const packet = await window.showInputBox({
        title: "Moon-Fwcheck · 离线追踪",
        prompt: "输入单个查询 JSON，默认从 filter / INPUT 开始",
        value: JSON.stringify({
          src: v4 ? "192.0.2.10" : "2001:db8:1::10",
          dst: v4 ? "198.51.100.20" : "2001:db8:2::20",
          proto: "tcp", sport: 49152, dport: 443,
        }),
        validateInput: value => value.trim().length ? undefined : "请输入查询",
      });
      if (!packet || !current()) return;
      const trace = (await check(doc, true, packet))?.traces[0];
      if (!trace || !current()) return;
      const items = traceItems(trace);
      const title = `${trace.table} / ${trace.entryChain} · ${trace.outcome.message}`;
      if (!items.length) {
        void window.showInformationMessage(title);
        return;
      }
      const chosen = await window.showQuickPick(items, { title, placeHolder: "选择一步跳到对应规则" });
      if (chosen && current()) reveal(editor, range(chosen.position));
    }),
    { dispose() {
      disposed = true;
      timers.forEach(timer => clearTimeout(timer));
      timers.clear();
      failures.clear();
    } },
  );
  workspace.textDocuments.forEach(schedule);
}
