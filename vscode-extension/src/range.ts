import * as vs from "vscode";
import { randomBytes } from "node:crypto";
import { realpath } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import { localPath, sameBuffer, suffix, type Family } from "./bundle";
import { dirtyAliases, diskIdentity, fileStamp, readInput, sameFile, sameMetadata, unchanged, watchInputs, type Input } from "./input";
import type { Run } from "./inspector";
import { actionable, labels, type Projection } from "./rangeView";
import { knownReport, verifyBinding } from "./rangeTrust";
import { revealPair } from "./replay";
import type { Position } from "./extension";

const title = "范围比较";
const stale = "报告已变化或无法核对。请保存或还原编辑，再重新打开范围比较报告。";
type Display = { fingerprint: string; projection: Projection; html: string; family: Family; labels: string[] };
type Point = { row: number; column: number };
type Action = "copy" | "locate" | Point;
type Stops = Record<"left" | "right", Position>;
type PointReplay = Stops & {
  query: { src: string; dst: string; sport: number; dport: number; proto: string };
  traces: Record<"left" | "right", { outcome: { kind: string; verdict: string } }>;
};
type Sources = [vs.Uri, vs.Uri];
type Invoke = (action: Action, index?: number, sources?: Sources) => Promise<boolean>;
type Session = { fingerprint: string; invoke: Invoke };
type Remember = (summary: string, inputs: Input[], documents: vs.TextDocument[]) => void;
type Original = Pick<Input, "identity" | "uri" | "resolved" | "stamp" | "digest">;
const changedRules = "规则已变化或存在未保存的编辑，请核对原件后重新选择。";

function matchesPoint(projection: Projection, index: number, { row, column }: Point) {
  return "cells" in projection && projection.ctstate === undefined &&
    [row, column].every(n => Number.isSafeInteger(n) && n >= 0 && n < 16) &&
    projection.matrix?.indices[row]?.[column] === index;
}

function pointSummary(index: number, { query, traces, left, right }: PointReplay) {
  const ip = (s: string) => s.includes(":") ? `[${s}]` : s;
  const packet = `${query.proto.toUpperCase()} ${ip(query.src)}:${query.sport} → ${ip(query.dst)}:${query.dport}`;
  const verdict = (side: "left" | "right") => {
    const { outcome } = traces[side];
    return (outcome.kind === "defaultPolicy" ? "默认 " : "") + outcome.verdict;
  };
  return `格 ${index} · 已复算所选包 ${packet}。左侧旧版 ${verdict("left")} 第 ${left.line + 1} 行，` +
    `右侧新版 ${verdict("right")} 第 ${right.line + 1} 行。仅核对该包和代表包，未核实整格。`;
}

async function chooseRule(title: string, ext: string, previous: vs.Uri) {
  return (await vs.window.showOpenDialog({
    title, defaultUri: vs.Uri.file(dirname(previous.fsPath)), canSelectMany: false,
    filters: { "防火墙规则": [ext] },
  }))?.[0];
}

// No remembered trust across reports. Only the native file picker or a
// fingerprint-bound VS Code command supplies paths, never a webview message.
async function locate(
  run: Run, uri: vs.Uri, display: Display, index: number, signal: AbortSignal,
  validate: (inputs: Input[]) => Promise<void>, remember: Remember, sources?: Sources, point?: Point,
) {
  const { fingerprint, family } = display;
  const ext = suffix(family);
  let trusted: string | undefined;
  if (!knownReport(fingerprint)) {
    trusted = await vs.window.showInputBox({
      title: "核对范围报告与两份规则",
      prompt: "请输入生成方经独立可信渠道提供的绑定摘要。没有摘要时请取消，仍可查看报告和复制代表包。",
      placeHolder: "64 位十六进制 SHA-256",
      validateInput: value => /^[0-9a-f]{64}$/i.test(value) ? undefined : "请输入 64 位十六进制摘要",
    });
    if (!trusted || signal.aborted) return false;
  }
  const a = sources?.[0] ?? await chooseRule("1/2 · 选择左侧旧规则（如 before." + ext + "）", ext, uri);
  if (!a || signal.aborted) return false;
  const b = sources?.[1] ?? await chooseRule("2/2 · 选择右侧新规则（如 after." + ext + "）", ext, a);
  if (!b || signal.aborted) return false;
  if ([a, b].some(f => f.scheme !== "file" || f.authority || f.query || f.fragment ||
    !localPath(f.fsPath) || extname(f.fsPath).toLowerCase() !== "." + ext)) {
    throw new Error(`请选择两份本地 .${ext} 规则`);
  }
  const [before, after] = await Promise.all([readInput(a, true), readInput(b, true)]);
  if (signal.aborted) return false;
  if (before.dirty || after.dirty) throw new Error(changedRules);
  if (before.identity === after.identity) throw new Error("左右两侧需选择不同的文件");
  if (!verifyBinding(fingerprint, before.digest, after.digest, trusted)) {
    throw new Error("报告与两份规则的摘要不符，请核对原始字节、左右顺序和摘要来源。");
  }
  const inputs = [before, after];
  const request = { rangeReport: uri.fsPath, fingerprint, index, before: before.text, after: after.text };
  let positions: Stops, summary: string;
  if (point) {
    const result = await run<PointReplay>({ ...request, action: "point", row: point.row, column: point.column }, signal);
    const { projection } = display;
    if (!("cells" in projection) || !projection.matrix ||
        result.query?.src !== projection.matrix.sources[point.row] ||
        result.query.dport !== projection.matrix.ports[point.column]) {
      throw new Error("复算结果与所选来源地址或目的端口不符");
    }
    summary = pointSummary(index, result);
    positions = result;
  } else {
    positions = await run<Stops>({ ...request, action: "locate" }, signal);
    summary = `格 ${index} · 仅复算代表包　${display.labels[index]}`;
  }
  if (signal.aborted) return false;
  await validate(inputs);
  if (signal.aborted) return false;
  const [left, right] = await Promise.all([vs.workspace.openTextDocument(a), vs.workspace.openTextDocument(b)]);
  if (left === right || !sameFile(a, left.uri) || !sameFile(b, right.uri)) throw new Error(changedRules);
  const versions = [left.version, right.version];
  function checkBuffers() {
    for (const [i, doc] of [left, right].entries()) {
      if (doc.isClosed || doc.isDirty || doc.version !== versions[i] ||
          !sameBuffer(inputs[i]!.text, doc.getText())) throw new Error(changedRules);
    }
  }
  checkBuffers();
  const revealed = await revealPair(positions, left, right, before.text, after.text, () => !signal.aborted, async () => {
    await validate(inputs);
    checkBuffers();
  });
  if (!revealed || signal.aborted) return false;
  if (point) remember(summary, inputs, [left, right]);
  void vs.window.showInformationMessage(summary);
  return true;
}

export function registerRange(context: vs.ExtensionContext, run: Run, previewQuery?: () => vs.Uri | undefined) {
  let close: (() => void) | undefined;
  let active: Session | undefined;
  let picker = 0;
  let lastFolder: vs.Uri | undefined;

  async function open(selected?: vs.Uri) {
    const request = ++picker;
    const query = previewQuery?.();
    const choice = selected ?? (await vs.window.showOpenDialog({
      title: "打开范围比较报告（如 report.json）", canSelectMany: false, filters: { "compare-range 报告": ["json"] },
      defaultUri: query?.scheme === "file" && !query.authority && localPath(query.fsPath)
        ? vs.Uri.file(dirname(query.fsPath)) : lastFolder,
    }))?.[0];
    if (!choice || request !== picker) return false;
    const uri = choice;
    if (uri.scheme !== "file" || uri.authority || uri.query || uri.fragment ||
        !localPath(uri.fsPath) || !/\.json$/i.test(uri.fsPath)) {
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
    let edits = 0;
    // One historical result, scoped to this panel. Only the extension owns
    // the source watchers. Webview state never supplies inputs or evidence.
    let last: (Point & {
      index: number; text: string; watcher: vs.Disposable;
      originals: Original[];
      editors: { doc: vs.TextDocument; version: number }[];
    }) | undefined;
    let attempt: AbortController | undefined;
    let visibleChecked = false;
    let copyToken: string | undefined;
    function post(point: Point & { index: number }, text: string, token?: string) {
      if (!signal.aborted && panel?.visible) {
        const { index, row, column } = point;
        void panel.webview.postMessage({ action: "lastCheck", index, row, column, text, token });
      }
    }
    function forget(reason = "") {
      copyToken = undefined;
      attempt?.abort();
      attempt = undefined;
      const old = last;
      last = undefined;
      old?.watcher.dispose();
      if (old) post(old, reason);
    }
    function expire() {
      forget("原件快照已失效，请重新选择两份规则复算。");
    }
    function recall() {
      if (!last || !visibleChecked || signal.aborted) return;
      if (last.editors.some(({ doc, version }) => doc.isClosed || doc.isDirty || doc.version !== version)) {
        expire();
        return;
      }
      if (panel?.active) copyToken ??= randomBytes(16).toString("hex");
      post(last, "上次核对 · 返回时未重新复算\n" + last.text + "\n复制前会检查报告和两份原件，文件变化后请重新核对。", copyToken);
    }
    function stop() {
      if (close === dispose && active) {
        active = undefined;
        void vs.commands.executeCommand("setContext", "moon-fwcheck.rangeReady", false);
      }
      controller.abort();
      forget();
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
    async function verifySnapshot(onReturn = false) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const revision = changes;
        await check();
        const saved = last;
        if (onReturn && saved && panel?.visible) {
          const [metadata, dirty] = await Promise.all([Promise.all(saved.originals.map(sameMetadata)), dirtyAliases()]);
          if (last === saved && (!metadata.every(Boolean) || saved.originals.some(item => dirty.has(item.identity)))) {
            expire();
          }
        }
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
        await verifySnapshot(true);
        visibleChecked = panel.visible;
        recall();
      } catch {
        invalidate();
      } finally {
        checking = false;
      }
    }
    function edited(doc: vs.TextDocument) {
      if (doc.uri.scheme !== "file") return;
      // Until diskIdentity resolves, a different path could be a hard link.
      edits++;
      if (sameFile(uri, doc.uri)) return invalidate();
      const previous = last;
      if (previous?.editors.some(item => sameFile(item.doc.uri, doc.uri))) expire();
      void diskIdentity(doc.uri.fsPath).then(key => {
        if (identity && key === identity) invalidate();
        if (key && previous && last === previous && previous.originals.some(input => input.identity === key)) expire();
      });
    }

    async function checkReport() {
      try {
        await verifySnapshot();
      } catch {
        invalidate();
        throw new Error(stale);
      }
    }

    // Opening the two editors can deliver file events. Check the rule
    // snapshots *after* the slower report worker, including dirty aliases
    // created during that wait. Never adopt newer bytes in a retry.
    async function validate(inputs: (Input | Original)[]) {
      let revision = 0;
      const files = watchInputs(inputs, () => { revision++; });
      const subscription = vs.workspace.onDidChangeTextDocument(e => {
        if (e.contentChanges.length && e.document.uri.scheme === "file") revision++;
      });
      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          const start = revision, reportStart = changes;
          await checkReport();
          await Promise.all(inputs.map(async input => {
            const now = await readInput(input.uri, true);
            // A completed check retains digests, not a second copy of the rules.
            if ("text" in input ? !unchanged(input, now) :
                now.dirty || now.digest !== input.digest || now.identity !== input.identity ||
                now.stamp !== input.stamp || !sameFile(now.resolved, input.resolved)) throw new Error(changedRules);
          }));
          const dirty = await dirtyAliases();
          signal.throwIfAborted();
          if (dirty.has(identity)) {
            invalidate();
            throw new Error(stale);
          }
          if (inputs.some(input => dirty.has(input.identity))) throw new Error(changedRules);
          if (start === revision && reportStart === changes) return;
        }
        throw new Error(changedRules);
      } finally {
        files.dispose();
        subscription.dispose();
      }
    }

    function registerActions(display: Display, resolved: vs.Uri) {
      const { projection, fingerprint } = display;
      if (!panel || !("cells" in projection)) return;
      const { cells } = projection;
      let busy = false;
      // A new check must be able to revoke a pending confirmation, even
      // if it checks exactly the same coordinates.
      let copying = false;
      async function copyCheck(index: number, point: Point, token: string) {
        const saved = last;
        const diskVersion = changes, editVersion = edits;
        const current = () => !signal.aborted && panel?.active && panel.visible && visibleChecked &&
          last === saved && copyToken === token && changes === diskVersion && edits === editVersion;
        if (busy || copying || !saved || !current() || !matchesPoint(projection, index, point) ||
            saved.index !== index || saved.row !== point.row || saved.column !== point.column ||
            cells[index]?.kind === "unknown" || !display.labels[index]) return false;

        // The host owns both lines. Neither report paths, interface names nor
        // raw rules are included in the packet labels or the replay summary.
        const text = saved.text + "\n报告代表包 " + display.labels[index];
        const verify = async () => {
          const stamp = await fileStamp(uri).catch(() => {
            invalidate();
            throw new Error(stale);
          });
          await validate(saved.originals);
          const [report, ...rules] = await Promise.all([
            sameMetadata({ uri, resolved, stamp }), ...saved.originals.map(sameMetadata),
          ]);
          if (!report) {
            invalidate();
            throw new Error(stale);
          }
          if (!rules.every(Boolean) ||
              saved.editors.some(({ doc, version }) => doc.isClosed || doc.isDirty || doc.version !== version)) {
            throw new Error(changedRules);
          }
        };
        copying = true;
        try {
          await verify();
          if (!current()) return false;
          const choice = await vs.window.showInformationMessage("复制所选包复核信息？",
            { modal: true, detail: text }, "复制");
          if (choice !== "复制" || !current()) return false;
          await verify();
          if (!current()) return false;
          await vs.env.clipboard.writeText(text);
          if (current()) void vs.window.showInformationMessage(`格 ${index} · 已复制所选包复核信息。`);
          return true;
        } catch {
          if (current()) {
            expire();
            void vs.window.showWarningMessage("未能复制，请核对报告与原件后重新复算。");
          }
          return false;
        } finally {
          copying = false;
        }
      }
      const invoke: Invoke = async (action, index, sources) => {
        if (busy || (copying && action === "copy") || signal.aborted) return false;
        busy = true;
        try {
          if (index === undefined && typeof action === "string") {
            const choices = cells.flatMap(({ kind, count }, index) => kind === "unknown" ? [] :
              [{ index, label: `格 ${index} · ${labels[kind]}`, description: count + " 个组合", detail: display.labels[index] }]);
            index = (await vs.window.showQuickPick(choices, {
              title: basename(rangeReport) + " · 选择完整格（保留原格号）",
            }))?.index;
          }
          if (index === undefined || !Number.isSafeInteger(index) || index < 0 || !cells[index] ||
              cells[index]!.kind === "unknown" || signal.aborted) return false;
          if (typeof action !== "string" && !matchesPoint(projection, index, action)) return false;
          if (action !== "copy") {
            forget();
            attempt = new AbortController();
            const operation = AbortSignal.any([signal, attempt.signal]);
            await checkReport();
            if (operation.aborted) return false;
            const cellIndex = index;
            const remember: Remember = (summary, inputs, docs) => {
              if (typeof action === "string") return;
              const watcher = watchInputs(inputs, () => {
                if (!operation.aborted) expire();
              });
              last = { index: cellIndex, ...action, text: summary, watcher,
                originals: inputs.map(({ identity, uri, resolved, stamp, digest }) => ({ identity, uri, resolved, stamp, digest })),
                editors: docs.map(doc => ({ doc, version: doc.version })) };
              recall();
            };
            return await locate(run, uri, display, index, operation, validate, remember, sources,
              action === "locate" ? undefined : action);
          }
          await checkReport();
          const { packets, family } = await run<{ packets: object[]; family: Family }>(
            { rangeReport, fingerprint, action, index }, signal);
          await checkReport();
          signal.throwIfAborted();
          await vs.env.clipboard.writeText(JSON.stringify(packets, null, 2));
          void vs.window.showInformationMessage(`格 ${index} · 已复制给 CLI compare 使用的 JSON（--family ${family}）。在扩展中请直接点「复算代表包并定位」。`);
          return true;
        } catch (error) {
          if (!signal.aborted) void vs.window.showWarningMessage(error instanceof Error ? error.message : "无法复查此包");
          return false;
        } finally {
          busy = false;
        }
      };
      active = { invoke, fingerprint };
      void vs.commands.executeCommand("setContext", "moon-fwcheck.rangeReady", true);
      listeners.push(panel.webview.onDidReceiveMessage(message => {
        if (!panel || !message || typeof message !== "object" || Array.isArray(message) ||
            !Object.hasOwn(message, "action")) return;
        if (message.action === "forget" && Object.keys(message).length === 1) {
          if (!signal.aborted) forget();
          return;
        }
        if (!Object.hasOwn(message, "index") ||
            !Number.isSafeInteger(message.index)) return;
        if (message.action === "point" || message.action === "recall" || message.action === "copyCheck") {
          const copy = message.action === "copyCheck";
          if (Object.keys(message).length !== (copy ? 5 : 4) || !Object.hasOwn(message, "row") ||
              !Object.hasOwn(message, "column")) return;
          if (copy) {
            if (!Object.hasOwn(message, "token") || typeof message.token !== "string") return;
            return copyCheck(message.index, message, message.token);
          }
          if (message.action === "recall") {
            if (last && last.index === message.index && last.row === message.row && last.column === message.column &&
                matchesPoint(projection, message.index, message)) recall();
            return;
          }
          if (!panel.active) return;
          return invoke({ row: message.row, column: message.column }, message.index);
        }
        if (!panel.active) return;
        if (Object.keys(message).length !== 2 || (message.action !== "copy" && message.action !== "locate")) return;
        return invoke(message.action, message.index);
      }));
    }

    try {
      identity = await diskIdentity(rangeReport);
      signal.throwIfAborted();
      if (!identity) throw new Error("找不到范围比较报告，请重新选择");
      const resolved = vs.Uri.file(await realpath(rangeReport));
      signal.throwIfAborted();
      listeners.push(watchInputs([{ uri, resolved }], changed));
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
      const ready = actionable(display.projection);
      panel = vs.window.createWebviewPanel("moon-fwcheck.range", title + " · " + basename(rangeReport),
        vs.ViewColumn.Active, { enableScripts: ready, enableCommandUris: false, localResourceRoots: [] });
      panel.onDidDispose(() => {
        stop();
        if (close === dispose) close = undefined;
      });
      visibleChecked = panel.visible;
      listeners.push(panel.onDidChangeViewState(e => {
        copyToken = undefined;
        visibleChecked = false;
        if (e.webviewPanel.visible) void changed();
      }));
      listeners.push(vs.workspace.onDidCloseTextDocument(doc => {
        if (last?.editors.some(item => item.doc === doc)) expire();
      }));
      if (ready) registerActions(display, resolved);
      panel.webview.html = display.html;
      // Reopen sibling reports from the picker, never from the report's URIs.
      if (!selected) lastFolder = vs.Uri.file(dirname(uri.fsPath));
      return structuredClone(display.projection);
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
    vs.commands.registerCommand("moon-fwcheck.copyRangePacket", () => active?.invoke("copy") ?? false),
    vs.commands.registerCommand("moon-fwcheck.locateRangePacket",
      (index?: number, fingerprint?: string, left?: vs.Uri, right?: vs.Uri) => {
        if (!active) return false;
        if (index === undefined) return active.invoke("locate");
        if (fingerprint !== active.fingerprint || !left || !right) return false;
        return active.invoke("locate", index, [left, right]);
      }),
    // Like the explicit representative command, a programmatic point request
    // must name this report and supply both local files. Never open a picker
    // or fall back to the representative for a malformed point.
    vs.commands.registerCommand("moon-fwcheck.locateRangePoint",
      (index: number, row: number, column: number, fingerprint: string, left: vs.Uri, right: vs.Uri) => {
        if (!active || fingerprint !== active.fingerprint || !left || !right) return false;
        return active.invoke({ row, column }, index, [left, right]);
      }),
    { dispose() { picker++; close?.(); } },
  );
}
