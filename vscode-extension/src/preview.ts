import * as vs from "vscode";
import { basename, dirname, extname, sep } from "node:path";
import { sameBuffer } from "./bundle";
import { diskIdentity, matches, readInput, sameFile, unchanged, type Input } from "./input";
import type { Finding, Trace } from "./extension";
import { summary, type Run } from "./inspector";
import { names, packetRow, revealPair, selectionsFor, steps, type Pair, type Row, type Side, type Target } from "./replay";

type Files = [vs.Uri, vs.Uri, vs.Uri];
type Result = {
  packets: (Pair & { access?: "gained" | "lost" })[];
  summary: Record<keyof typeof names, number>;
  diagnostics?: Record<Side, Finding[]>;
};
const labels = { all: "全部", ...names, pathChanged: "仅路径变化", gained: "新增放行", lost: "收回放行", assumed: "含推定放行" };
type Filter = keyof typeof labels;
type Location = { selections: ReturnType<typeof selectionsFor>; packetIndex?: number };
type Session = Result & {
  id: number; inputs: [Input, Input, Input]; filter: Filter;
  location?: Location;
};
const stale = "输入已变化，预览已失效。点刷新重新比较。";

async function choose(title: string, openLabel: string, previous?: vs.Uri, rule = true) {
  return (await vs.window.showOpenDialog({
    title, openLabel, canSelectMany: false,
    defaultUri: previous?.scheme === "file" ? vs.Uri.file(dirname(previous.fsPath)) : undefined,
    filters: rule ? { "防火墙规则": ["v4", "v6"] } : { "查询文件": ["json"] },
  }))?.[0];
}

// Show just enough parent folders to tell two identically named rules apart.
function displayName(uri: vs.Uri, other: vs.Uri) {
  const parts = uri.fsPath.split(sep), theirs = other.fsPath.split(sep);
  let depth = 1;
  while (depth < parts.length && parts.at(-depth) === theirs.at(-depth)) depth++;
  const chars = Array.from(parts.slice(-depth).join("/").replace(/[\r\n]/g, " "));
  if (chars.length <= 32) return chars.join("");
  const compared = Array.from(theirs.slice(-depth).join("/"));
  const diff = chars.findIndex((c, i) => c !== compared[i]);
  const start = Math.min(Math.max(0, diff - 8), chars.length - 26);
  return (start ? "…" : "") + chars.slice(start, start + 26).join("") + (start + 26 < chars.length ? "…" : "");
}

function visible(session: Session, filter = session.filter) {
  return session.packets.filter(p => filter === "all" || p.classification === filter || p.access === filter ||
    (filter === "assumed" && (p.left.implicitDefaultAccept || p.right.implicitDefaultAccept)));
}

const verdict = (trace: Trace) => trace.implicitDefaultAccept ? "推定放行" : trace.outcome.verdict ?? "未裁决";

function packet(pair: Result["packets"][number]) {
  const item = packetRow(pair, "preview");
  const { index, classification, access, left, right } = pair;
  const p = left.packet;
  const assumed = left.implicitDefaultAccept || right.implicitDefaultAccept;
  const kind = assumed ? labels.assumed : labels[access ?? classification];
  item.label = `#${index + 1}  ${kind} · ${p.protocol.toUpperCase()} ${p.destinationPort}`;
  const from = verdict(left), to = verdict(right);
  item.description = from === to ? from : from + "→" + to;
  if (assumed) item.iconPath = new vs.ThemeIcon("warning");
  item.tooltip += "\n" + labels[classification] + " · " + summary(left) + " → " + summary(right);
  return item;
}

function details(pair: Pair, id: number) {
  const rows = steps(pair);
  for (const row of rows) {
    if (!row.command) continue;
    row.command.command = "moon-fwcheck.previewJump";
    row.command.title = "定位预览规则";
    row.command.arguments?.push(id);
  }
  const p = pair.left.packet;
  const endpoints = new vs.TreeItem(`${p.sourceIp} → ${p.destinationIp}`);
  endpoints.description = `${p.protocol.toUpperCase()} ${p.sourcePort} → ${p.destinationPort}`;
  const reasons = (["left", "right"] as const).flatMap(side => {
    const trace = pair[side];
    if (!trace.implicitDefaultAccept && trace.outcome.verdict && trace.stopRange) return [];
    const reason = (side === "left" ? "旧版" : "新版") + " · " + summary(trace) +
      (trace.stopRange ? "" : "（无源码位置）");
    const row = new vs.TreeItem(reason);
    row.tooltip = reason;
    return [row];
  });
  return [endpoints, ...reasons, ...rows];
}

function issues(session: Session): Row[] {
  return (["left", "right"] as const).flatMap(side =>
    (session.diagnostics?.[side] ?? []).map(({ code, message, range }, index) => {
      const label = (side === "left" ? "旧版" : "新版") + " · 解析错误 L" + (range.line + 1);
      const row = new vs.TreeItem(label);
      row.iconPath = new vs.ThemeIcon("error", new vs.ThemeColor("errorForeground"));
      row.description = code;
      row.tooltip = label + " · " + code + "\n" + message;
      row.command = { command: "moon-fwcheck.previewDiagnostic", title: "定位解析错误",
        arguments: [side, index, session.id] };
      return row;
    }));
}

export function registerPreview(context: vs.ExtensionContext, run: Run, imported: () => Input | undefined) {
  let active: Session | undefined;
  let files: Files | undefined;
  let job: AbortController | undefined;
  let watched: Input[] = [];
  let changes = 0;
  let serial = 0, navigation = 0, picker = 0;
  const watchers: vs.Disposable[] = [];
  const changed = new vs.EventEmitter<void>();
  const view = vs.window.createTreeView<Row>("moon-fwcheck.preview", {
    treeDataProvider: {
      onDidChangeTreeData: changed.event,
      getTreeItem: item => item,
      getChildren(item) {
        if (!active) return [];
        const pairs = visible(active);
        if (!item) return [...issues(active), ...pairs.map(packet)];
        const pair = item.pair;
        if (!pair || !pairs.some(p => p === pair)) return [];
        return details(pair, active.id);
      },
    },
  });

  function reset(message?: string) {
    serial++;
    job?.abort();
    job = undefined;
    active = undefined;
    watched = [];
    void vs.commands.executeCommand("setContext", "moon-fwcheck.previewReady", false);
    for (const watcher of watchers.splice(0)) watcher.dispose();
    view.description = undefined;
    view.message = message;
    changed.fire();
  }

  async function validate(inputs: Input[]) {
    // A notification for an already-read input may arrive while another
    // read is pending. Recheck once to tolerate delayed events from a save.
    for (let attempt = 0; attempt < 2; attempt++) {
      const start = changes;
      await Promise.all(inputs.map(async input => {
        if (!unchanged(input, await readInput(input.uri))) throw new Error(stale);
      }));
      if (start === changes) return;
    }
    throw new Error(stale);
  }

  function invalidate(uri: vs.Uri) {
    if ((!active && !job) || uri.scheme !== "file") return;
    if (files?.some(f => sameFile(f, uri)) || watched.some(input => matches(input, uri))) {
      reset(stale);
      return;
    }
    const id = serial;
    void diskIdentity(uri.fsPath).then(key => {
      if (serial === id && watched.some(input => input.identity === key)) reset(stale);
    });
  }

  function watch(inputs: Input[]) {
    watched = inputs;
    const paths = inputs.flatMap(input => [input.uri, input.resolved]);
    for (const folder of new Set(paths.map(f => dirname(f.fsPath)))) {
      const watcher = vs.workspace.createFileSystemWatcher(new vs.RelativePattern(vs.Uri.file(folder), "*"));
      // A delayed file event may describe a write that preceded this comparison.
      const check = (uri: vs.Uri) => {
        if (watched !== inputs || !inputs.some(input => matches(input, uri))) return;
        changes++;
        const session = active;
        if (!session) return;
        void validate(session.inputs).catch(() => { if (active === session) reset(stale); });
      };
      watchers.push(watcher, watcher.onDidChange(check), watcher.onDidCreate(check), watcher.onDidDelete(check));
    }
  }

  function present(session: Session) {
    const { id, summary: s, filter, inputs } = session;
    const indices = visible(session).map(p => p.index);
    const captions = inputs.map(({ uri, dirty }, i) => {
      const path = displayName(uri, inputs[i === 0 ? 1 : 0]!.uri);
      return ["旧版", "新版", "查询"][i] + " " + path + (dirty ? "（未保存）" : "");
    });
    view.description = `${labels[filter]} · ${indices.length}/${session.packets.length}`;
    const assumed = visible(session, "assumed").length;
    view.message = (session.diagnostics ? "有解析错误，请先核对标注行。" : "") +
      `裁决变化 ${s.verdictChanged} · 仅路径变化 ${s.pathChanged} · 相同 ${s.same} · 未裁决 ${s.undecided}。` +
      (assumed ? `其中 ${assumed} 条含推定放行。` : "") +
      `${captions[0]} → ${captions[1]}。${captions[2]}。仅覆盖本批查询（filter/INPUT）。网段请另做范围验证。` +
      (indices.length ? "" : "\n当前筛选没有匹配项。");
    changed.fire();
    return { id, summary: s, indices };
  }

  function failure(error: unknown): false {
    const reason = error instanceof vs.FileSystemError ? "无法读取输入，请检查文件位置和权限" :
      error instanceof Error ? error.message : "无法比较两版规则";
    reset(reason);
    if (!files) void vs.commands.executeCommand("setContext", "moon-fwcheck.hasPreview", false);
    void vs.window.showWarningMessage("Moon-Fwcheck · " + reason);
    return false;
  }

  async function compare(before?: vs.Uri, after?: vs.Uri, queries?: vs.Uri | "imported") {
    const request = ++picker;
    const original = imported();
    before ??= await choose("1/3 · 选择旧版规则（基线）", "选作旧版");
    if (!before || request !== picker) return false;
    after ??= await choose("2/3 · 选择新版规则（待比较）", "选作新版", before);
    if (!after || request !== picker) return false;
    if (!queries && original) {
      const pick = await vs.window.showQuickPick([
        { label: "复用已导入的查询", description: basename(original.uri.fsPath), reuse: true },
        { label: "选择其他 JSON 文件", reuse: false },
      ], { title: "3/3 · 选择查询来源" });
      if (!pick || request !== picker) return false;
      if (pick.reuse) queries = "imported";
    }
    const packets = queries === "imported" ? original?.uri :
      queries ?? await choose("3/3 · 选择 1–64 条 TCP 或 UDP 五元组查询", "比较两版", after, false);
    if (request !== picker) return false;
    if (!packets) return queries === "imported" ? failure(new Error("请重新导入查询 JSON")) : false;
    reset("正在比较两版规则…");
    const id = serial;
    const inputs: Files = [before, after, packets];
    files = undefined;
    try {
      if (inputs.some(f => f.scheme !== "file") || extname(packets.fsPath).toLowerCase() !== ".json") {
        throw new Error("请选择两份本地规则和一个本地 JSON 文件");
      }
      const ext = extname(before.fsPath).toLowerCase();
      if (![".v4", ".v6"].includes(ext) || ext !== extname(after.fsPath).toLowerCase()) {
        throw new Error("两份规则须同为 IPv4（.v4）或同为 IPv6（.v6）");
      }
      if (sameFile(before, after)) throw new Error("请选择两个不同的规则文件");
      files = inputs;
      const controller = job = new AbortController();
      await vs.commands.executeCommand("setContext", "moon-fwcheck.hasPreview", true);
      if (id !== serial) return false;
      const snapshots = await Promise.all([readInput(before), readInput(after), readInput(packets)]);
      const [left, right, source] = snapshots;
      if (id !== serial) return false;
      if (left.identity === right.identity) throw new Error("两个路径指向同一份规则，请选择不同的文件");
      watch(snapshots);
      if (queries === "imported" && (!original || !unchanged(original, source))) throw new Error("查询已变化，请重新导入 JSON");
      const result = await vs.window.withProgress({
        location: vs.ProgressLocation.Window, title: "Moon-Fwcheck · 正在比较两版规则",
      }, () => run<Result>({ preview: true, before: left.text, after: right.text, packets: source.text,
        family: ext === ".v4" ? "ipv4" : "ipv6" }, controller.signal));
      await validate(snapshots);
      if (id !== serial) return false;
      job = undefined;
      active = { ...result, id, inputs: snapshots, filter: "all" };
      const response = present(active);
      await vs.commands.executeCommand("setContext", "moon-fwcheck.previewReady", true);
      if (id !== serial) return false;
      await vs.commands.executeCommand("moon-fwcheck.preview.focus");
      return id === serial && response;
    } catch (error) {
      return id === serial && failure(error);
    }
  }

  async function filter(arg?: unknown) {
    const session = active;
    if (!session) return false;
    // A view-title action supplies the focused TreeItem as its first argument.
    let kind = typeof arg === "string" && Object.hasOwn(labels, arg) ? arg as Filter : undefined;
    if (typeof arg === "string" && !kind) return false;
    if (!kind) {
      const options = (Object.keys(labels) as Filter[]).map(key => ({
        key, label: labels[key], description: visible(session, key).length + " 条",
      }));
      kind = (await vs.window.showQuickPick(options, { title: "筛选本批查询 · 保留原编号" }))?.key;
    }
    if (!kind || session !== active) return false;
    try {
      await validate(session.inputs);
      if (session !== active) return false;
      navigation++;
      session.filter = kind;
      const index = session.location?.packetIndex;
      if (index !== undefined && !visible(session).some(pair => pair.index === index)) {
        session.location = { selections: {} };
      }
      return present(session);
    } catch (error) {
      return session === active && failure(error);
    }
  }

  async function jump(index: number, target: Target, step: number | undefined, id: number) {
    const session = active;
    if (!session || id !== session.id || !Number.isInteger(index)) return false;
    const pair = visible(session).find(p => p.index === index);
    if (!pair) return false;
    const selections = selectionsFor(pair, target, step);
    if (!selections.left && !selections.right) {
      void vs.window.showInformationMessage("此处没有可定位的源码，请查看两侧的裁决原因。");
      return false;
    }
    const both = target === "first" || target === "stop";
    return navigate(session, { selections, packetIndex: index }, both);
  }

  function diagnostic(side: Side, index: number, id: number) {
    const session = active;
    if (!session || session.id !== id || !Number.isInteger(index) || (side !== "left" && side !== "right")) return false;
    const finding = session.diagnostics?.[side][index];
    return finding ? navigate(session, { selections: { [side]: finding.range } }, false) : false;
  }

  async function navigate(session: Session, location: Location, both: boolean) {
    const [before, after] = session.inputs;
    const ticket = ++navigation;
    const current = () => ticket === navigation && active === session;
    try {
      await validate(session.inputs);
      if (!current()) return false;
      const [left, right] = await Promise.all([
        vs.workspace.openTextDocument(before.uri), vs.workspace.openTextDocument(after.uri),
      ]);
      if (left === right || !matches(before, left.uri) || !matches(after, right.uri)) {
        throw new Error("编辑器未能区分两份规则，请核对路径或文件名大小写");
      }
      const ok = await revealPair(location.selections, left, right, before.text, after.text, current, async () => {
        await validate(session.inputs);
        // VS Code can return an editor under the resolved path. Its buffer
        // may still show the previous disk contents after an external edit.
        if (left.isClosed || right.isClosed || !sameBuffer(before.text, left.getText()) ||
            !sameBuffer(after.text, right.getText())) throw new Error(stale);
      }, both);
      if (ok && current()) session.location = location;
      return ok && current();
    } catch (error) {
      return current() && failure(error);
    }
  }

  async function swap() {
    if (!files) return false;
    const [before, after, packets] = files;
    const previous = active;
    const last = previous?.location;
    const showingPair = previous?.inputs.slice(0, 2).every((input, i) => vs.window.visibleTextEditors.some(
      editor => editor.viewColumn === i + 1 && matches(input, editor.document.uri)));
    const result = await compare(after, before, packets);
    const session = active;
    if (result && showingPair && previous && last && session?.id === result.id) {
      // Reuse only the latest visible selection, including individual steps
      // and parse diagnostics. A changed snapshot cannot inherit old offsets.
      const [a, b, q] = previous.inputs;
      const same = [b, a, q].every((input, i) => unchanged(input, session.inputs[i]!));
      const { left, right } = last.selections;
      const location = same ? { packetIndex: last.packetIndex, selections: { left: right, right: left } }
        : { selections: {} };
      if (!await navigate(session, location, true)) return false;
    }
    return result;
  }

  context.subscriptions.push(
    view, changed, { dispose: () => { job?.abort(); watchers.forEach(w => w.dispose()); } },
    vs.workspace.onDidChangeTextDocument(e => { if (e.contentChanges.length) invalidate(e.document.uri); }),
    vs.workspace.onDidSaveTextDocument(doc => invalidate(doc.uri)),
    vs.workspace.onDidCloseTextDocument(doc => {
      if (active?.inputs.some(input => input.version !== undefined && sameFile(input.uri, doc.uri))) invalidate(doc.uri);
    }),
    vs.commands.registerCommand("moon-fwcheck.compare", compare),
    vs.commands.registerCommand("moon-fwcheck.previewJump", jump),
    vs.commands.registerCommand("moon-fwcheck.previewDiagnostic", diagnostic),
    vs.commands.registerCommand("moon-fwcheck.filterPreview", filter),
    vs.commands.registerCommand("moon-fwcheck.swapPreview", swap),
    vs.commands.registerCommand("moon-fwcheck.refreshPreview", () => files ? compare(...files) : false),
    vs.commands.registerCommand("moon-fwcheck.closePreview", () => {
      picker++;
      files = undefined;
      reset();
      return vs.commands.executeCommand("setContext", "moon-fwcheck.hasPreview", false);
    }),
  );
}
