import * as vs from "vscode";
import { randomBytes } from "node:crypto";
import { realpath } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import { localPath, sameBuffer, suffix, type Family } from "./bundle";
import { dirtyAliases, diskIdentity, fileStamp, localDocument, matches, readInput, sameFile,
  sameMetadata, sameSnapshot, unchanged, watchInputs, type Input } from "./input";
import { parseRange, runLocalRange, sha256, validSteps, type LocalReport } from "./localRange";
import type { Run } from "./inspector";
import { actionable, labels, type Projection } from "./rangeView";
import { bindingDigest, knownReport, parsePointCode, pointCode, verifyBinding } from "./rangeTrust";
import { revealPair } from "./replay";
import type { Position } from "./extension";

const title = "范围比较";
const stale = "报告已变化或无法核对。请保存或还原编辑，再重新打开范围比较报告。";
type Display = { fingerprint: string; projection: Projection; html: string; family: Family; labels: string[] };
type Point = { row: number; column: number };
type Action = "copy" | "locate" | Point | { receive: string };
type Receipt = {
  code: string;
  restore: () => Promise<boolean>;
  opening: () => void;
};
type Stops = Record<"left" | "right", Position>;
type PointReplay = Stops & {
  query: { src: string; dst: string; sport: number; dport: number; proto: string };
  traces: Record<"left" | "right", { outcome: { kind: string; verdict: string } }>;
};
type Sources = [vs.Uri, vs.Uri];
type Local = { inputs: [Input, Input]; report: LocalReport; binding: string };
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

function packetLabel(query: PointReplay["query"]) {
  const ip = (s: string) => s.includes(":") ? `[${s}]` : s;
  return `${query.proto.toUpperCase()} ${ip(query.src)}:${query.sport} → ${ip(query.dst)}:${query.dport}`;
}

function pointSummary(index: number, { query, traces, left, right }: PointReplay) {
  const packet = packetLabel(query);
  const verdict = (side: "left" | "right") => {
    const { outcome } = traces[side];
    return (outcome.kind === "defaultPolicy" ? "默认 " : "") + outcome.verdict;
  };
  return `格 ${index} · 已复算所选包 ${packet}。左侧旧版 ${verdict("left")} 第 ${left.line + 1} 行，` +
    `右侧新版 ${verdict("right")} 第 ${right.line + 1} 行。仅核对该包和代表包，未核实整格。`;
}

async function chooseRule(title: string, ext: string, previous?: vs.Uri) {
  return (await vs.window.showOpenDialog({
    title, defaultUri: previous && vs.Uri.file(dirname(previous.fsPath)), canSelectMany: false,
    filters: { "防火墙规则": ext ? [ext] : ["v4", "v6"] },
  }))?.[0];
}

function trustedHost() {
  if (!vs.workspace.isTrusted || vs.env.remoteName || process.platform !== "win32") {
    throw new Error("直接比较需要受信任的 Windows 本机窗口和固定版运行时。已有 JSON 可用「打开范围比较报告」。");
  }
}

function localFile(uri: vs.Uri, extensions: string[]) {
  if (uri.scheme !== "file" || uri.authority || uri.query || uri.fragment ||
      !localPath(uri.fsPath) || !extensions.includes(extname(uri.fsPath).toLowerCase())) {
    throw new Error("请选择本地 " + extensions.join(" 或 ") + " 文件");
  }
}

async function checkLocal(inputs: Input[]) {
  trustedHost();
  await Promise.all(inputs.map(async input => {
    const now = await readInput(input.uri, true);
    // A clean editor can close or reopen with a new version. This report
    // binds saved bytes and file metadata. Actual edits invalidate it below.
    if (input.dirty || input.stamp !== now.stamp || !sameSnapshot(input, now)) throw new Error(changedRules);
  }));
  const dirty = await dirtyAliases();
  if (inputs.some(item => dirty.has(item.identity)) || !(await Promise.all(inputs.map(sameMetadata))).every(Boolean)) {
    throw new Error(changedRules);
  }
}

async function compare(controller: AbortController, cached?: vs.Uri) {
  const { signal } = controller;
  trustedHost();
  const a = await chooseRule("1/2 · 选择旧版规则", "");
  if (!a || signal.aborted) return;
  localFile(a, [".v4", ".v6"]);
  const family = extname(a.fsPath).toLowerCase() === ".v4" ? "ipv4" : "ipv6";
  const left = await readInput(a, true);
  if (left.dirty) throw new Error(changedRules);
  signal.throwIfAborted();
  const b = await chooseRule("2/2 · 选择新版规则", suffix(family), a);
  if (!b || signal.aborted) return;
  localFile(b, ["." + suffix(family)]);
  const right = await readInput(b, true);
  if (right.dirty) throw new Error(changedRules);
  if (left.identity === right.identity) throw new Error("左右两侧需选择不同的文件");
  const inputs: [Input, Input] = [left, right];
  signal.throwIfAborted();
  const example = family === "ipv4" ? "198.51.100.40/29 192.0.2.8 tcp 42000 8443" : "2001:db8::/125 2001:db8:1::8 tcp 42000 8443";
  const hint = "依次输入来源、目的、TCP 或 UDP、源端口、目的端口。地址可带前缀，端口可用 80-90";
  const query = await vs.window.showInputBox({
    title: "范围比较 · filter / INPUT", prompt: hint, placeHolder: example,
    validateInput: value => parseRange(value, family) ? undefined : "请核对地址族和端口，例如 " + example,
  });
  if (query === undefined || signal.aborted) return;
  if (!parseRange(query, family)) throw new Error(hint);
  const steps = await vs.window.showInputBox({
    title: "两版、所有格共享的步数", value: "5000",
    prompt: "0–50000 步，最多评估 256 格，每侧单包最多 10000 步。未完成的组合保留为未知。",
    validateInput: value => validSteps(value) ? undefined : "请输入 0 到 50000 的整数",
  });
  if (steps === undefined || signal.aborted) return;
  if (!validSteps(steps)) throw new Error("共享步数无效");
  const wasm = cached ?? (await vs.window.showOpenDialog({
    title: "选择 Moon-Fwcheck 0.5.0 · main.wasm（R15.5 本地候选）",
    canSelectMany: false, filters: { "MoonBit CLI": ["wasm"] },
  }))?.[0];
  if (!wasm || signal.aborted) return;
  localFile(wasm, [".wasm"]);
  const choice = await vs.window.showInformationMessage("用固定版 MoonBit Wasm 在本机比较范围？", {
    modal: true, detail: "旧版  " + a.fsPath + "\n新版  " + b.fsPath + "\nfilter / INPUT  " + query +
      "\n共享 " + steps + " 步\n引擎  " + wasm.fsPath + "\n将校验引擎和 moonrun.exe，在临时目录运行。结果仅保留在本窗口。",
  }, "开始比较");
  if (choice !== "开始比较" || signal.aborted) return;
  await checkLocal(inputs);
  signal.throwIfAborted();
  const report = await vs.window.withProgress({
    title: "正在比较规则范围", location: vs.ProgressLocation.Notification, cancellable: true,
  }, async (_, token) => {
    const subscription = token.onCancellationRequested(() => controller.abort());
    try {
      if (token.isCancellationRequested) controller.abort();
      return await runLocalRange(wasm.fsPath, family, left.text, right.text, query, steps, signal,
        () => checkLocal(inputs), trustedHost);
    } finally {
      subscription.dispose();
    }
  });
  return { inputs, report, wasm, binding: bindingDigest(sha256(report.raw), left.digest, right.digest) };
}

// No remembered trust across reports. Only the native file picker or a
// fingerprint-bound VS Code command supplies paths, never a webview message.
async function locate(
  run: Run, uri: vs.Uri, display: Display, index: number, signal: AbortSignal,
  validate: (inputs: Input[]) => Promise<void>, remember: Remember, sources?: Sources, point?: Point,
  receipt?: Receipt, local?: Local,
) {
  const { fingerprint, family } = display;
  const ext = suffix(family);
  let trusted: string | undefined;
  if (local) {
    const [left, right] = local.inputs;
    if (sources && (!sameFile(sources[0], left.uri) || !sameFile(sources[1], right.uri))) return false;
    sources = [left.uri, right.uri];
  } else if (!knownReport(fingerprint)) {
    trusted = await vs.window.showInputBox({
      title: "核对范围报告与两份规则",
      prompt: "请另从可信渠道取得生成方的绑定摘要。定位码不能用作摘要。没有摘要时请取消。",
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
  // Different comments can produce a byte-identical sample report. A local
  // run authenticates its own ordered inputs, not the sample's source files.
  const bound = local
    ? bindingDigest(fingerprint, before.digest, after.digest) === local.binding
    : verifyBinding(fingerprint, before.digest, after.digest, trusted);
  if (!bound) {
    throw new Error("报告与两份规则的摘要不符，请核对原始字节、左右顺序和摘要来源。");
  }
  const inputs = [before, after];
  const rangeReport = local?.report ?? uri.fsPath;
  const request = { rangeReport, fingerprint, index, before: before.text, after: after.text };
  let positions: Stops, summary: string;
  if (point) {
    if (receipt) {
      const binding = bindingDigest(fingerprint, before.digest, after.digest);
      if (pointCode(binding, index, point.row, point.column) !== receipt.code) {
        throw new Error("定位码与本地报告、两份有序规则或所选包不符。请核对原件和完整定位码。");
      }
      type Preview = { query: PointReplay["query"]; representative: PointReplay["query"] };
      const preview = await run<Preview>({ rangeReport, fingerprint, index,
        action: "pointPreview", ...point }, signal);
      await validate(inputs);
      if (signal.aborted) return false;
      const detail = `格 ${index} · 所选包 ${packetLabel(preview.query)}\n报告代表包 ${packetLabel(preview.representative)}\n` +
        "已匹配本地原件，尚未复算。请与交出者核对所选包。确认后复算两侧并打开所选规则，单包结果不能证明整格。";
      const confirm = await vs.window.showInformationMessage("接收这个定位并重新复算？",
        { modal: true, detail }, "复算并定位");
      if (confirm !== "复算并定位" || signal.aborted) return false;
      await validate(inputs);
      if (signal.aborted || !await receipt.restore() || signal.aborted) return false;
    }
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
  receipt?.opening();
  const revealed = await revealPair(positions, left, right, before.text, after.text, () => !signal.aborted, async () => {
    await validate(inputs);
    checkBuffers();
  });
  if (!revealed || signal.aborted) return false;
  if (point) remember(summary, inputs, [left, right]);
  void vs.window.showInformationMessage(receipt ? summary + " 报告代表包 " + display.labels[index] : summary);
  return true;
}

export function registerRange(context: vs.ExtensionContext, run: Run, previewQuery?: () => vs.Uri | undefined) {
  let close: (() => void) | undefined;
  let active: Session | undefined;
  let picker = 0;
  let lastFolder: vs.Uri | undefined;
  let running: AbortController | undefined;
  let engine: vs.Uri | undefined;

  async function direct(...args: unknown[]) {
    if (args.length) return false;
    const request = ++picker;
    running?.abort();
    const job = running = new AbortController();
    try {
      const local = await compare(job, engine);
      if (!local || request !== picker || job.signal.aborted) return false;
      engine = local.wasm;
      return await open(local.inputs[0].uri, local);
    } catch (error) {
      if (request === picker && !job.signal.aborted) {
        engine = undefined;
        void vs.window.showWarningMessage(error instanceof Error ? error.message : "无法直接比较范围");
      }
      return false;
    } finally {
      if (running === job) running = undefined;
    }
  }

  // The second argument is private. The public file command never forwards
  // a local result, binding, engine path or command arguments.
  async function open(selected?: vs.Uri, local?: Local) {
    if (!local) running?.abort();
    const request = ++picker;
    const query = previewQuery?.();
    const choice = selected ?? (await vs.window.showOpenDialog({
      title: "打开范围比较报告（如 report.json）", canSelectMany: false, filters: { "compare-range 报告": ["json"] },
      defaultUri: query?.scheme === "file" && !query.authority && localPath(query.fsPath)
        ? vs.Uri.file(dirname(query.fsPath)) : lastFolder,
    }))?.[0];
    if (!choice || request !== picker) return false;
    const uri = choice;
    if (!local && (uri.scheme !== "file" || uri.authority || uri.query || uri.fragment ||
        !localPath(uri.fsPath) || !/\.json$/i.test(uri.fsPath))) {
      void vs.window.showWarningMessage("请选择本地范围比较报告 JSON");
      return false;
    }

    close?.();
    const rangeReport = local?.report ?? uri.fsPath;
    const name = local ? basename(local.inputs[0].uri.fsPath) + " → " + basename(local.inputs[1].uri.fsPath) : basename(uri.fsPath);
    const staleMessage = local ? "规则已变化或无法核对。请保存或还原编辑，再点「直接比较范围」。" : stale;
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
    let receiving = false;
    let needsPage = false;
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
      forget(local ? "上次核对已失效，请重新复算所选包。" : "原件快照已失效，请重新选择两份规则复算。");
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
          <body><h2>范围比较报告已过期</h2><p>${staleMessage}</p></body></html>`;
      } else {
        void vs.window.showWarningMessage(staleMessage);
      }
    }

    async function check() {
      if (local) return checkLocal(local.inputs);
      const [current, dirty] = await Promise.all([diskIdentity(uri.fsPath), dirtyAliases()]);
      if (!current || current !== identity || dirty.has(current) ||
          vs.workspace.textDocuments.some(doc => doc.isDirty && sameFile(uri, doc.uri))) {
        throw new Error(staleMessage);
      }
      if (fingerprint) await run({ rangeReport, fingerprint }, signal);
    }

    // VS Code can deliver a create/save event for bytes we already read.
    // Recheck the original identity and digest, never adopt new contents.
    async function verifySnapshot(onReturn = false) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const revision = changes, version = edits;
        await check();
        const saved = last;
        if (onReturn && saved && panel?.visible) {
          const [metadata, dirty] = await Promise.all([Promise.all(saved.originals.map(sameMetadata)), dirtyAliases()]);
          if (last === saved && (!metadata.every(Boolean) || saved.originals.some(item => dirty.has(item.identity)))) {
            expire();
          }
        }
        signal.throwIfAborted();
        if (revision === changes && (!local || version === edits)) return;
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
      if (!localDocument(doc.uri)) return;
      // Until diskIdentity resolves, a different path could be a hard link.
      edits++;
      if (receiving) forget();
      if (sameFile(uri, doc.uri) || local?.inputs.some(item => matches(item, doc.uri))) return invalidate();
      const previous = last;
      if (previous?.editors.some(item => sameFile(item.doc.uri, doc.uri))) expire();
      void diskIdentity(doc.uri.fsPath).then(key => {
        if ((identity && key === identity) || local?.inputs.some(item => item.identity === key)) invalidate();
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
    async function validate(inputs: (Input | Original)[], resolved: vs.Uri) {
      let revision = 0;
      const files = watchInputs(inputs, () => { revision++; });
      const subscription = vs.workspace.onDidChangeTextDocument(e => {
        if (e.contentChanges.length && e.document.uri.scheme === "file") revision++;
      });
      try {
        const stamp = await fileStamp(uri).catch(() => {
          invalidate();
          throw new Error(stale);
        });
        for (let attempt = 0; attempt < 3; attempt++) {
          const start = revision, reportStart = changes;
          await checkReport();
          await Promise.all(inputs.map(async input => {
            const now = await readInput(input.uri, true);
            // A completed check retains digests, not a second copy of the rules.
            if ("text" in input ? !unchanged(input, now) || input.stamp !== now.stamp :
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
          // Keep the subscriptions live through the last metadata reads:
          // one file can change while we wait for a different one.
          const [report, ...rules] = await Promise.all([
            sameMetadata({ uri, resolved, stamp }), ...inputs.map(sameMetadata),
          ]);
          if (!report) {
            invalidate();
            throw new Error(stale);
          }
          if (!rules.every(Boolean)) throw new Error(changedRules);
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
      const { cells, matrix } = projection;
      // Cover the representative picker and JSON copy too. A clipboard
      // request already handed to the system cannot be cancelled.
      let busy: AbortController | "writing" | undefined;
      // A new check must be able to revoke a pending confirmation, even
      // if it checks exactly the same coordinates.
      let copying = false;
      const validateOriginals = (inputs: (Input | Original)[]) => local ? checkReport() : validate(inputs, resolved);
      async function copyCheck(index: number, point: Point, token: string, handoff: boolean) {
        const saved = last;
        const diskVersion = changes, editVersion = edits;
        const current = () => !signal.aborted && panel?.active && panel.visible && visibleChecked &&
          last === saved && copyToken === token && changes === diskVersion && edits === editVersion;
        if (busy || copying || !saved || !current() || !matrix || !matchesPoint(projection, index, point) ||
            saved.index !== index || saved.row !== point.row || saved.column !== point.column ||
            cells[index]?.kind === "unknown" || !display.labels[index]) return false;

        // The host owns both lines. Neither report paths, interface names nor
        // raw rules are included in the packet labels or the replay summary.
        const text = handoff ? pointCode(bindingDigest(fingerprint, saved.originals[0]!.digest,
          saved.originals[1]!.digest), index, point.row, point.column)
          : saved.text + "\n报告代表包 " + display.labels[index];
        const verify = async () => {
          await validateOriginals(saved.originals);
          if (saved.editors.some(({ doc, version }) => doc.isClosed || doc.isDirty || doc.version !== version)) {
            throw new Error(changedRules);
          }
        };
        copying = true;
        try {
          await verify();
          if (!current()) return false;
          const choice = await vs.window.showInformationMessage(handoff
            ? `交接格 ${index} · 来源 ${matrix.sources[point.row]} · 目的端口 ${matrix.ports[point.column]}？仅复制下方定位码，接收方需另行核对原件。`
            : "复制所选包复核信息？",
            { modal: true, detail: text }, "复制");
          if (choice !== "复制" || !current()) return false;
          await verify();
          if (!current()) return false;
          await vs.env.clipboard.writeText(text);
          if (current()) void vs.window.showInformationMessage(handoff
            ? `格 ${index} · 已复制定位码。请通过独立可信渠道核对原件。`
            : `格 ${index} · 已复制所选包复核信息。`);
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
      // The page must actually restore this point before opening editors
      // hides it. Neither the locator nor the trusted digest reaches it.
      let acknowledge: ((message: Record<string, unknown>) => void) | undefined;
      function restore(request: string, index: number, point: Point, operation: AbortSignal) {
        if (operation.aborted || !panel?.active || !panel.visible) return Promise.resolve(false);
        const target = panel.webview;
        const token = randomBytes(16).toString("hex");
        return new Promise<boolean>(resolve => {
          const finish = (ok: boolean) => {
            if (acknowledge !== accept) return;
            clearTimeout(timer);
            operation.removeEventListener("abort", cancel);
            acknowledge = undefined;
            resolve(ok);
          };
          const cancel = () => finish(false);
          const accept = (m: Record<string, unknown>) => {
            if (m.token === token && m.index === index && m.row === point.row && m.column === point.column &&
                panel?.active && panel.visible) finish(true);
          };
          const timer = setTimeout(cancel, 5000);
          acknowledge = accept;
          operation.addEventListener("abort", cancel);
          void Promise.resolve(target.postMessage({ action: "restorePoint", request, index, ...point, token }))
            .then(delivered => { if (!delivered) cancel(); }, cancel);
        });
      }
      const invoke: Invoke = async (action, index, sources) => {
        if (busy || (copying && action === "copy") || signal.aborted) return false;
        const task = new AbortController();
        busy = task;
        const operation = AbortSignal.any([signal, task.signal]);
        let receipt: Receipt | undefined;
        let restored: (Point & { index: number }) | undefined;
        let completed = false;
        try {
          if (typeof action === "object" && "receive" in action) {
            forget();
            receiving = needsPage = true;
            attempt = task;
            const request = action.receive;
            const code = await vs.window.showInputBox({
              title: "接收所选包定位码",
              prompt: local
                ? "请手动输入完整定位码。将沿用本次比较的两份规则，定位码不含复算结果。"
                : "请手动输入完整定位码，再按旧、新顺序选择本地规则。定位码不含复算结果。",
              placeHolder: "FWP1.…",
              validateInput: value => parsePointCode(value) ? undefined : "请输入完整的 FWP1 定位码",
            });
            if (!code || operation.aborted) return false;
            const parsed = parsePointCode(code);
            if (!parsed || !matchesPoint(projection, parsed.index, parsed) || cells[parsed.index]?.kind === "unknown") {
              throw new Error("定位码无效，或当前报告中没有对应的已判组合。");
            }
            index = parsed.index;
            const point = { row: parsed.row, column: parsed.column };
            action = point;
            receipt = {
              code,
              async restore() {
                if (!await restore(request, parsed.index, point, operation)) return false;
                restored = parsed;
                return true;
              },
              opening() { needsPage = false; },
            };
          }
          if (index === undefined && typeof action === "string") {
            const choices = cells.flatMap(({ kind, count }, index) => kind === "unknown" ? [] :
              [{ index, label: `格 ${index} · ${labels[kind]}`, description: count + " 个组合", detail: display.labels[index] }]);
            index = (await vs.window.showQuickPick(choices, {
              title: name + " · 选择完整格（保留原格号）",
            }))?.index;
          }
          if (index === undefined || !Number.isSafeInteger(index) || index < 0 || !cells[index] ||
              cells[index]!.kind === "unknown" || operation.aborted) return false;
          if (typeof action !== "string" && !matchesPoint(projection, index, action)) return false;
          if (action !== "copy") {
            if (!receipt) {
              forget();
              attempt = task;
            }
            await checkReport();
            if (operation.aborted) return false;
            const cellIndex = index;
            const point = action === "locate" ? undefined : action;
            const remember: Remember = (summary, inputs, docs) => {
              if (!point) return;
              const watcher = watchInputs(inputs, () => {
                if (!operation.aborted) expire();
              });
              last = { index: cellIndex, ...point, text: summary, watcher,
                originals: inputs.map(({ identity, uri, resolved, stamp, digest }) => ({ identity, uri, resolved, stamp, digest })),
                editors: docs.map(doc => ({ doc, version: doc.version })) };
              recall();
            };
            completed = await locate(run, uri, display, index, operation, validateOriginals, remember, sources, point, receipt, local);
            return completed;
          }
          await checkReport();
          if (operation.aborted) return false;
          const { packets, family } = await run<{ packets: object[]; family: Family }>(
            { rangeReport, fingerprint, action, index }, operation);
          if (operation.aborted) return false;
          await checkReport();
          if (operation.aborted) return false;
          busy = "writing";
          await vs.env.clipboard.writeText(JSON.stringify(packets, null, 2));
          void vs.window.showInformationMessage(`格 ${index} · 已复制给 CLI compare 使用的 JSON（--family ${family}）。在扩展中请直接点「复算代表包并定位」。`);
          return true;
        } catch (error) {
          if (!operation.aborted) void vs.window.showWarningMessage(error instanceof Error ? error.message : "无法复查此包");
          return false;
        } finally {
          if (restored && !completed && attempt && !signal.aborted) post(restored, "仅定位，未完成复算。请重新核对原件。");
          receiving = needsPage = false;
          busy = undefined;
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
        if (message.action === "receive") {
          if (!panel.active || !panel.visible || !projection.matrix || Object.keys(message).length !== 2 ||
              !Object.hasOwn(message, "request") || typeof message.request !== "string" ||
              !/^[a-f0-9]{32}$/.test(message.request)) return;
          if (busy) {
            forget();
            if (busy === "writing") {
              void vs.window.showWarningMessage("代表包已开始写入剪贴板，无法撤销。请稍后重新接收。");
            } else {
              busy.abort();
              void vs.window.showWarningMessage("已取消上次核对，请稍后重新接收。");
            }
          }
          const request = message.request;
          return invoke({ receive: request }).finally(() => {
            if (panel?.visible && !signal.aborted) void panel.webview.postMessage({ action: "receiveDone", request });
          });
        }
        if (!Object.hasOwn(message, "index") ||
            !Number.isSafeInteger(message.index)) return;
        const copy = message.action === "copyCheck" || message.action === "handoff";
        if (message.action === "point" || message.action === "recall" || copy || message.action === "restored") {
          const ack = message.action === "restored";
          if (Object.keys(message).length !== (copy || ack ? 5 : 4) || !Object.hasOwn(message, "row") ||
              !Object.hasOwn(message, "column")) return;
          if (copy || ack) {
            if (!Object.hasOwn(message, "token") || typeof message.token !== "string") return;
            if (ack) return acknowledge?.(message);
            return copyCheck(message.index, message, message.token, message.action === "handoff");
          }
          if (message.action === "recall") {
            if (last && last.index === message.index && last.row === message.row && last.column === message.column &&
                matchesPoint(projection, message.index, message)) recall();
            return;
          }
          if (!panel.active) return;
          if (receiving) forget();
          return invoke({ row: message.row, column: message.column }, message.index);
        }
        if (!panel.active) return;
        if (Object.keys(message).length !== 2 || (message.action !== "copy" && message.action !== "locate")) return;
        return invoke(message.action, message.index);
      }));
    }

    try {
      if (!local) {
        identity = await diskIdentity(uri.fsPath);
        signal.throwIfAborted();
        if (!identity) throw new Error("找不到范围比较报告，请重新选择");
      }
      const resolved = local?.inputs[0].resolved ?? vs.Uri.file(await realpath(uri.fsPath));
      signal.throwIfAborted();
      listeners.push(watchInputs(local?.inputs ?? [{ uri, resolved }], () => {
        if (receiving) forget();
        void changed();
      }));
      listeners.push(vs.workspace.onDidChangeTextDocument(e => {
        if (e.contentChanges.length) edited(e.document);
      }));
      listeners.push(vs.workspace.onDidSaveTextDocument(edited));
      await check();
      signal.throwIfAborted();
      const display = await run<Display>({ rangeReport, display: true }, signal);
      signal.throwIfAborted();
      fingerprint = display.fingerprint;
      if (local && fingerprint !== sha256(local.report.raw)) throw new Error("本机报告摘要不符");
      await verifySnapshot();
      signal.throwIfAborted();
      if (local && picker !== request) { dispose(); return false; }
      const ready = actionable(display.projection);
      panel = vs.window.createWebviewPanel("moon-fwcheck.range", title + " · " + name,
        vs.ViewColumn.Active, { enableScripts: ready, enableCommandUris: false, localResourceRoots: [] });
      panel.onDidDispose(() => {
        stop();
        if (close === dispose) close = undefined;
      });
      visibleChecked = panel.visible;
      listeners.push(panel.onDidChangeViewState(e => {
        if (needsPage && !e.webviewPanel.active) forget();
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
    vs.commands.registerCommand("moon-fwcheck.compareRange", direct),
    vs.commands.registerCommand("moon-fwcheck.openRangeReport", (uri?: vs.Uri) => open(uri)),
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
    { dispose() { picker++; running?.abort(); close?.(); } },
  );
}
