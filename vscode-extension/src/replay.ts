import * as vs from "vscode";
import { basename, dirname, join } from "node:path";
import { sameBuffer } from "./bundle";
import type { Position, Trace } from "./extension";

const names = {
  verdictChanged: "裁决变化", pathChanged: "路径变化", same: "相同", undecided: "未裁决",
};
type Kind = keyof typeof names;
type Side = "left" | "right";
type Pair = {
  index: number;
  classification: Kind;
  firstDifference: (Record<Side, { kind: "step" | "stop"; range?: Position }> & { index: number }) | null;
  left: Trace & { packet: { sourceIp: string; sourcePort: number; destinationIp: string; destinationPort: number } };
  right: Trace;
};
type Replay = {
  before: string;
  after: string;
  fingerprint: string;
  packets: Pair[];
  summary: Record<Kind, number>;
};
type Session = Replay & { manifest: string; uris: Record<Side, vs.Uri> };
type Row = vs.TreeItem & { pair?: Pair };
type Target = "first" | "stop" | Side;
const line = (p?: Position) => p ? `L${p.line + 1}` : "无位置";

function row(pair: Pair, label: string, description: string, target?: Target, index?: number): Row {
  const item = new vs.TreeItem(label);
  item.description = description;
  if (target) item.command = {
    title: "定位回放规则", command: "moon-fwcheck.replayJump", arguments: [pair.index, target, index],
  };
  return item;
}

function packetRow(pair: Pair): Row {
  const { left, right, classification } = pair;
  const p = left.packet;
  const label = `#${pair.index + 1}  ${names[classification]} · TCP ${p.destinationPort}`;
  const item = row(pair, label, `${left.outcome.message} → ${right.outcome.message}`);
  item.pair = pair;
  item.tooltip = `${p.sourceIp}:${p.sourcePort} → ${p.destinationIp}:${p.destinationPort}\n` +
    `旧版 ${left.outcome.message} · ${line(left.stopRange)}\n新版 ${right.outcome.message} · ${line(right.stopRange)}`;
  item.collapsibleState = vs.TreeItemCollapsibleState.Collapsed;
  item.iconPath = new vs.ThemeIcon({
    same: "check", pathChanged: "git-compare", verdictChanged: "diff", undecided: "question",
  }[classification]);
  return item;
}

function steps(pair: Pair) {
  const rows: Row[] = [];
  const diff = pair.firstDifference;
  if (diff) {
    const label = (side: Side) => diff[side].kind === "stop" ? "停止位置" : `第 ${diff.index + 1} 步`;
    const detail = diff.left.kind === diff.right.kind ? label("left") : `${label("left")} → ${label("right")}`;
    rows.push(row(pair, `首次分歧 · ${detail}`, `${line(diff.left.range)} → ${line(diff.right.range)}`, "first"));
  }
  rows.push(row(pair, "停止位置", `${line(pair.left.stopRange)} → ${line(pair.right.stopRange)}`, "stop"));
  for (const side of ["left", "right"] as const) {
    const trace = pair[side];
    const name = side === "left" ? "旧版" : "新版";
    rows.push(row(pair, `${name} · ${trace.outcome.message}`, trace.outcome.kind));
    trace.steps.forEach(({ chain, range, event }, i) => {
      const action = event.action;
      const item = row(pair, `${name} ${i + 1} · ${line(range)} · ${chain}`,
        [event.kind, action?.kind.toUpperCase(), action?.target].filter(Boolean).join(" "), side, i);
      item.tooltip = event.reasons?.map(r => [r.kind, ...(r.conditions ?? [])].join(" ")).join(", ");
      rows.push(item);
    });
  }
  return rows;
}

function checkedRange(doc: vs.TextDocument, raw: string, position: Position) {
  // The engine maps the raw snapshot. A decoded editor may already have
  // consumed its first BOM. Newline normalization never changes a column.
  const omitted = raw.startsWith("\uFEFF") &&
    raw.replaceAll("\r\n", "\n").slice(1) === doc.getText().replaceAll("\r\n", "\n");
  const { line, start, end } = position;
  const skip = line === 0 && omitted ? 1 : 0;
  if (line >= doc.lineCount || start < skip || end < start || end - skip > doc.lineAt(line).text.length) {
    throw new Error("回放坐标超出文档范围");
  }
  return new vs.Selection(line, start - skip, line, end - skip);
}

function checkBuffer(doc: vs.TextDocument, raw: string) {
  if (doc.isClosed || doc.isDirty || !sameBuffer(raw, doc.getText())) {
    throw new Error("规则快照在编辑器中已更改，请恢复原文或重新生成回放");
  }
}

export function registerReplay(
  context: vs.ExtensionContext,
  run: <T>(request: Record<string, unknown>) => Promise<T>,
) {
  let active: Session | undefined;
  let generation = 0;
  const changed = new vs.EventEmitter<void>();
  const view = vs.window.createTreeView<Row>("moon-fwcheck.packets", {
    treeDataProvider: {
      onDidChangeTreeData: changed.event,
      getTreeItem: item => item,
      getChildren: item => {
        if (!active) return [];
        if (!item) return active.packets.map(packetRow);
        const pair = item.pair;
        if (!pair || active.packets[pair.index] !== pair) return [];
        const children = steps(pair);
        for (const child of children) child.command?.arguments?.push(active.fingerprint);
        return children;
      },
    },
  });
  const warn = (e: unknown) => {
    void vs.window.showWarningMessage("Moon-Fwcheck · " +
      (e instanceof Error ? e.message : "无法加载回放"));
    return false;
  };

  function close() {
    generation++;
    active = undefined;
    view.message = undefined;
    changed.fire();
    return vs.commands.executeCommand("setContext", "moon-fwcheck.hasReplay", false);
  }

  async function open(uri?: vs.Uri) {
    if (!uri) {
      const doc = vs.window.activeTextEditor?.document;
      uri = doc && basename(doc.uri.fsPath) === "replay.json" ? doc.uri :
        (await vs.window.showOpenDialog({
          title: "选择回放包内的 replay.json", canSelectMany: false, filters: { "回放清单": ["json"] },
        }))?.[0];
    }
    if (!uri) return false;
    if (uri.scheme !== "file") return warn(new Error("只支持本地 replay.json"));
    const manifest = uri.fsPath;
    const id = ++generation;
    // An old tree must not cancel an in-flight open or route its packet
    // index into the next report.
    active = undefined;
    view.message = undefined;
    changed.fire();
    try {
      const result = await vs.window.withProgress({
        location: vs.ProgressLocation.Window, title: "Moon-Fwcheck · 正在复算双版报告",
      }, () => run<Replay>({ manifest }));
      if (id !== generation) return false;
      const file = (name: string) => vs.Uri.file(join(dirname(manifest), name));
      active = { ...result, manifest, uris: { left: file("before.v4"), right: file("after.v4") } };
      const s = result.summary;
      view.message = `裁决变化 ${s.verdictChanged} · 路径变化 ${s.pathChanged} · 相同 ${s.same} · 未裁决 ${s.undecided}`;
      changed.fire();
      await vs.commands.executeCommand("setContext", "moon-fwcheck.hasReplay", true);
      if (id !== generation) return false;
      await vs.commands.executeCommand("moon-fwcheck.packets.focus");
      return true;
    } catch (error) {
      if (id !== generation) return false;
      await close();
      return warn(error);
    }
  }

  async function jump(index: number, target: Target, step?: number, expected?: string) {
    const session = active;
    if (!session || !Number.isInteger(index) || (expected && expected !== session.fingerprint)) return false;
    const pair = session.packets[index];
    if (!pair || pair.index !== index) return false;
    const id = ++generation;
    const { manifest, fingerprint, before, after, uris } = session;
    try {
      const selections: Partial<Record<Side, Position>> = {};
      for (const side of ["left", "right"] as const) {
        if (target === "first") selections[side] = pair.firstDifference?.[side].range;
        if (target === "stop") selections[side] = pair[side].stopRange;
        if (target === side && step !== undefined && Number.isInteger(step)) {
          selections[side] = pair[side].steps[step]?.range;
        }
      }
      if (!selections.left && !selections.right) return warn(new Error("该项没有可定位的规则"));
      await run({ manifest, fingerprint });
      if (id !== generation) return false;
      const [left, right] = await Promise.all([
        vs.workspace.openTextDocument(uris.left), vs.workspace.openTextDocument(uris.right),
      ]);
      function validate() {
        checkBuffer(left, before);
        checkBuffer(right, after);
      }
      validate();
      const editors: [vs.TextEditor, vs.Selection][] = [];
      for (const side of ["left", "right"] as const) {
        const position = selections[side];
        if (!position || id !== generation) continue;
        const doc = side === "left" ? left : right;
        const editor = await vs.window.showTextDocument(doc, {
          viewColumn: side === "left" ? vs.ViewColumn.One : vs.ViewColumn.Two,
          preview: false,
        });
        editors.push([editor, checkedRange(doc, side === "left" ? before : after, position)]);
      }
      if (id !== generation) return false;
      validate();
      for (const [editor, selection] of editors) {
        editor.selection = selection;
        editor.revealRange(selection, vs.TextEditorRevealType.InCenterIfOutsideViewport);
      }
      return true;
    } catch (error) {
      if (id !== generation) return false;
      await close();
      return warn(error);
    }
  }
  context.subscriptions.push(
    view, changed,
    vs.commands.registerCommand("moon-fwcheck.replay", open),
    vs.commands.registerCommand("moon-fwcheck.replayJump", jump),
    vs.commands.registerCommand("moon-fwcheck.closeReplay", close),
  );
}
