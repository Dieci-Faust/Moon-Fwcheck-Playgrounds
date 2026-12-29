import * as vs from "vscode";
import { basename } from "node:path";
import { localPath } from "./bundle";
import { dirtyAliases, diskIdentity, sameFile, watchInputs } from "./input";
import type { Run } from "./inspector";
import type { Projection } from "./rangeView";

const title = "范围比较";
const stale = "报告已变化或无法核对。请保存或还原编辑，再重新打开范围比较报告。";
type Display = { fingerprint: string; projection: Projection; html: string };

export function registerRange(context: vs.ExtensionContext, run: Run) {
  let close: (() => void) | undefined;

  async function open(selected?: vs.Uri) {
    const choice = selected ?? (await vs.window.showOpenDialog({
      title: "打开范围比较报告", canSelectMany: false, filters: { "compare-range 报告": ["json"] },
    }))?.[0];
    if (!choice) return false;
    const uri = choice;
    if (uri.scheme !== "file" || uri.authority || !localPath(uri.fsPath) || !/\.json$/i.test(uri.fsPath)) {
      void vs.window.showWarningMessage("请选择本地范围比较报告 JSON");
      return false;
    }

    close?.();
    const rangeReport = uri.fsPath;
    const controller = new AbortController();
    const { signal } = controller;
    let panel: vs.WebviewPanel | undefined;
    const listeners: vs.Disposable[] = [];
    let identity: string | undefined;
    let fingerprint: string | undefined;
    let changes = 0;
    function stop() {
      controller.abort();
      listeners.splice(0).forEach(listener => listener.dispose());
    }
    const dispose = () => {
      stop();
      panel?.dispose();
      if (close === dispose) close = undefined;
    };
    close = dispose;

    function invalidate() {
      if (signal.aborted) return;
      stop();
      if (panel) {
        panel.title = title + " · 已过期";
        panel.webview.html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
          <meta http-equiv="Content-Security-Policy" content="default-src 'none'"></head>
          <body><h2>范围比较报告已过期</h2><p>${stale}</p></body></html>`;
      } else {
        void vs.window.showWarningMessage(stale);
      }
    }

    async function check() {
      const [current, dirty] = await Promise.all([diskIdentity(rangeReport), dirtyAliases()]);
      if (!current || current !== identity || dirty.has(current) ||
          vs.workspace.textDocuments.some(doc => doc.isDirty && sameFile(uri, doc.uri))) {
        throw new Error(stale);
      }
      if (fingerprint) await run({ rangeReport, fingerprint }, signal);
    }

    // VS Code can deliver a create/save event for bytes we already read.
    // Recheck the original identity and digest, never adopt new contents.
    async function verifySnapshot() {
      for (let attempt = 0; attempt < 3; attempt++) {
        const revision = changes;
        await check();
        signal.throwIfAborted();
        if (revision === changes) return;
      }
      throw new Error(stale);
    }

    // A burst of disk notifications should not start a worker per event.
    // Recheck after the current read if more events arrived meanwhile.
    let checking = false;
    async function changed() {
      changes++;
      if (!panel || signal.aborted || checking) return;
      checking = true;
      try {
        await verifySnapshot();
      } catch {
        invalidate();
      } finally {
        checking = false;
      }
    }
    function edited(doc: vs.TextDocument) {
      if (doc.uri.scheme !== "file") return;
      if (sameFile(uri, doc.uri)) return invalidate();
      void diskIdentity(doc.uri.fsPath).then(key => {
        if (identity && key === identity) invalidate();
      });
    }

    try {
      identity = await diskIdentity(rangeReport);
      signal.throwIfAborted();
      if (!identity) throw new Error("找不到范围比较报告，请重新选择");
      listeners.push(watchInputs([{ uri, resolved: uri }], changed));
      listeners.push(vs.workspace.onDidChangeTextDocument(e => {
        if (e.contentChanges.length) edited(e.document);
      }));
      listeners.push(vs.workspace.onDidSaveTextDocument(edited));
      await check();
      signal.throwIfAborted();
      const display = await run<Display>({ rangeReport, display: true }, signal);
      signal.throwIfAborted();
      fingerprint = display.fingerprint;
      await verifySnapshot();
      signal.throwIfAborted();
      panel = vs.window.createWebviewPanel("moon-fwcheck.range", title + " · " + basename(rangeReport),
        vs.ViewColumn.Active, { enableScripts: false, enableCommandUris: false, localResourceRoots: [] });
      panel.onDidDispose(() => {
        stop();
        if (close === dispose) close = undefined;
      });
      listeners.push(panel.onDidChangeViewState(e => { if (e.webviewPanel.visible) void changed(); }));
      panel.webview.html = display.html;
      return display.projection;
    } catch (error) {
      if (!signal.aborted) {
        dispose();
        void vs.window.showWarningMessage(error instanceof Error ? error.message : "无法读取范围比较报告");
      }
      return false;
    }
  }

  context.subscriptions.push(
    vs.commands.registerCommand("moon-fwcheck.openRangeReport", open),
    { dispose() { close?.(); } },
  );
}
