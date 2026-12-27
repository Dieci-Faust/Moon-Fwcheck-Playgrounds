import * as vs from "vscode";
import { basename, dirname, join } from "node:path";
import { batchName, bundleFiles, sameBuffer, suffix, type Family } from "./bundle";
import { dirtyAliases, diskIdentity } from "./input";
import { reasonLabel } from "./inspector";
import type { Position, Trace } from "./extension";

export const names = {
  verdictChanged: "裁决变化", pathChanged: "路径变化", same: "相同", undecided: "未裁决",
};
type Kind = keyof typeof names;
export type Side = "left" | "right";
export type Pair = {
  index: number;
  batch?: number;
  localIndex?: number;
  classification: Kind;
  firstDifference: (Record<Side, { kind: "step" | "stop"; range?: Position }> & { index: number }) | null;
  left: Trace & { packet: {
    sourceIp: string; sourcePort: number; destinationIp: string; destinationPort: number; protocol: string;
  } };
  right: Trace;
};
const statuses = { PROVEN: "符合", VIOLATED: "违反", UNKNOWN: "未知" };
type Bounds = {
  status: keyof typeof statuses;
  violated: string[];
  undecided: string[];
  reasons?: string[];
  assumptions?: ["implicitDefaultAccept"];
};
type Check = {
  index: number;
  expect: string;
  src: string;
  before: Bounds;
  after: Bounds;
  regressed: string[];
  origins: { index: number; existing: string[]; regressed: string[]; previouslyUnknown: string[] };
  access: {
    index: number; granted: string[]; revoked: string[]; changedDenial: string[];
    beforeImplicit: string[]; afterImplicit: string[];
  };
  beforeRegionIndex: number;
  regionIndex: number;
};
type Regions = Pick<Check, "beforeRegionIndex" | "regionIndex">;
type Regression = Pair & Regions;
type Replay = {
  sources: { before: string; after: string; family: Family }[];
  mode: "replay" | "batch" | "capture";
  fingerprint: string;
  packets: Pair[];
  summary: Record<Kind, number>;
  policy?: {
    checks: Check[];
    summary: { proven: number; violated: number; unknown: number };
    regressions?: Regression[];
  };
};
type Session = Replay & { manifest: string };
type Witness = "representative" | "regression";
export type Row = vs.TreeItem & { pair?: Pair; witness?: Witness; ranges?: string[] };
export type Target = "first" | "stop" | Side;
const line = (p?: Position) => p ? `L${p.line + 1}` : "无位置";

function row(pair: Pair, label: string, description: string, target?: Target, index?: number): Row {
  const item = new vs.TreeItem(label);
  item.description = description;
  if (target) item.command = {
    title: "定位回放规则", command: "moon-fwcheck.replayJump", arguments: [pair.index, target, index],
  };
  return item;
}

export function packetRow(pair: Pair, mode: Replay["mode"] | "preview"): Row {
  const { left, right, classification } = pair;
  const p = left.packet;
  const ipv6 = p.sourceIp.includes(":");
  const endpoint = (ip: string, port: number) => (ipv6 ? "[" + ip + "]" : ip) + ":" + port;
  const prefix = mode === "batch" ? "批内 " : "";
  const transport = `${ipv6 ? "IPv6" : "IPv4"} ${p.protocol.toUpperCase()} ${p.destinationPort}`;
  const label = `${prefix}#${pair.index + 1}  ${transport} · ${names[classification]}`;
  const item = row(pair, label, `${outcomeLabel(left)} → ${outcomeLabel(right)}`);
  item.pair = pair;
  const origin = pair.batch !== undefined && pair.localIndex !== undefined
    ? `原始记录 #${pair.index + 1} · ${batchName(pair.batch)} 批内 #${pair.localIndex + 1}\n` : "";
  item.tooltip = origin + `${endpoint(p.sourceIp, p.sourcePort)} → ${endpoint(p.destinationIp, p.destinationPort)}\n` +
    `旧版 ${outcomeLabel(left)} · ${stopLabel(left)}\n新版 ${outcomeLabel(right)} · ${stopLabel(right)}`;
  item.collapsibleState = vs.TreeItemCollapsibleState.Collapsed;
  item.iconPath = new vs.ThemeIcon({
    same: "check", pathChanged: "git-compare", verdictChanged: "diff", undecided: "question",
  }[classification]);
  return item;
}

function policyRow(pair: Pair, check: Check, single: boolean): Row {
  const { before, after, src, expect } = check;
  const p = pair.left.packet;
  const title = `#${check.index + 1}  ${statuses[before.status]} → ${statuses[after.status]} · ${src}`;
  const warning = before.assumptions || after.assumptions ? " · 含推定策略" : "";
  const change = check.origins.regressed.length ? "有新增回归 · " : "";
  const item = row(pair, title, `${change}TCP ${p.destinationPort} · 预期 ${expect}${warning}`);
  item.pair = pair;
  item.collapsibleState = single ? vs.TreeItemCollapsibleState.Expanded : vs.TreeItemCollapsibleState.Collapsed;
  item.iconPath = new vs.ThemeIcon({ PROVEN: "pass", VIOLATED: "error", UNKNOWN: "question" }[after.status]);
  item.tooltip = `${title} · 预期 ${expect}${warning}\n旧版 ${before.status} → 新版 ${after.status}\n` +
    (after.violated.length ? originGroups(check).map(([name, values]) =>
      name + "  " + (values.join("、") || "无")).join("\n") + "\n" : "") +
    accessGroups(check).map(([name, values, note]) =>
      name + "  " + (values.join("、") || note)).join("\n") + "\n" +
    `代表包 ${p.sourceIp}:${p.sourcePort} → ${p.destinationIp}:${p.destinationPort}\n` +
    "放行仅指本项条件下的规则裁决。完整范围请用 --verify 复验。";
  return item;
}

function originGroups({ origins }: Check) {
  return [
    ["新增回归", origins.regressed, "旧版符合，新版违反", "diff-added"],
    ["既有违反", origins.existing, "两版均违反", "history"],
    ["无法归因", origins.previouslyUnknown, "旧版未知，新版违反", "question"],
  ] as const;
}

function accessGroups({ access, before, after }: Check) {
  const groups: [string, string[], string, string][] = [
    ["新版未裁决", after.undecided, "不计入违反范围或放行变化", "question"],
    ["旧版未裁决", before.undecided, "无法确认放行变化", "question"],
    ["旧版推定默认放行", access.beforeImplicit, "缺少链声明，无法确认放行变化", "warning"],
    ["新版推定默认放行", access.afterImplicit, "缺少链声明，无法确认放行变化", "warning"],
  ];
  const partial = groups.some(([, values]) => values.length);
  groups.push(
    ["新增放行", access.granted, "拒绝 → ACCEPT", "unlock"],
    ["收回放行", access.revoked, "ACCEPT → 拒绝", "lock"],
    ["拒绝方式变化", access.changedDenial, "DROP ↔ REJECT，两版均拒绝", "arrow-swap"],
  );
  const rows = groups.filter(([, values]) => values.length);
  if (!access.granted.length && !access.revoked.length) {
    rows.push(partial
      ? ["未确认放行变化", [], "存在未裁决或推定默认放行", "question"]
      : ["放行不变", [], "没有新增或收回放行", "check"]);
  }
  return rows;
}

// Address groups describe a set. Only the separately verified witness rows
// below have a particular packet, trace and jump target.
function addressRow(pair: Pair, name: string, values: string[], note: string, icon: string): Row {
  const label = values.length === 1 ? values[0] : `${values.length} 段`;
  const item = row(pair, values.length ? `${name} · ${label}` : name, note);
  item.iconPath = new vs.ThemeIcon(icon);
  item.tooltip = [name + " · " + note, ...values].join("\n");
  if (values.length > 1) {
    item.pair = pair;
    item.ranges = values;
    item.collapsibleState = vs.TreeItemCollapsibleState.Collapsed;
  }
  return item;
}

function witnessRow(pair: Pair, regions: Regions, label: string, witness?: Witness): Row {
  const p = pair.left.packet;
  const action = (trace: Trace) => trace.implicitDefaultAccept ? "推定放行" : trace.outcome.verdict ?? "未裁决";
  const item = row(pair, `${label} · ${p.sourceIp}`,
    `${action(pair.left)} → ${action(pair.right)}`,
    pair.left.stopRange || pair.right.stopRange ? "stop" : undefined);
  item.tooltip = `旧版区域 #${regions.beforeRegionIndex + 1} → 新版区域 #${regions.regionIndex + 1}\n` +
    `${p.sourceIp}:${p.sourcePort} → ${p.destinationIp}:${p.destinationPort}\n` +
    `旧版 ${outcomeLabel(pair.left)} · ${stopLabel(pair.left)}\n` +
    `新版 ${outcomeLabel(pair.right)} · ${stopLabel(pair.right)}`;
  if (witness) {
    item.witness = witness;
    item.pair = pair;
    item.collapsibleState = vs.TreeItemCollapsibleState.Collapsed;
  }
  return item;
}

function policyDetails(pair: Pair, check: Check, regressions?: Regression[]): Row[] {
  const rows: Row[] = [];
  function details(label: string, values: string[]) {
    if (!values.length) return;
    const item = row(pair, label, values.join("、"));
    item.tooltip = [label, ...values].join("\n");
    rows.push(item);
  }
  for (const [name, values, note, icon] of originGroups(check)) {
    if (values.length) rows.push(addressRow(pair, name, values, note, icon));
  }
  for (const [name, values, note, icon] of accessGroups(check)) {
    rows.push(addressRow(pair, name, values, note, icon));
  }
  const kind = { PROVEN: "新版符合示例", VIOLATED: "新版首个反例", UNKNOWN: "新版未裁决示例" }[check.after.status];
  if (regressions) {
    rows.push(witnessRow(pair, check, kind, "representative"));
    const selected = regressions.find(r => r.index === check.index);
    if (selected) rows.push(witnessRow(selected, selected, "回归代表包", "regression"));
  } else {
    rows.push(witnessRow(pair, check, "代表包 · " + kind));
  }
  for (const [label, result] of [["旧版", check.before], ["新版", check.after]] as const) {
    rows.push(row(pair, `${label}范围 · ${statuses[result.status]}`, `预期 ${check.expect}`));
    if (result.assumptions) details(label + "假设", ["规则片段推定默认 ACCEPT"]);
    details(label + "违反", result.violated);
    if (result.reasons) details(label + "未裁决原因", result.reasons.map(code => `${reasonLabel(code)} (${code})`));
  }
  if (!regressions) rows.push(...steps(pair));
  return rows;
}

function outcomeLabel(trace: Trace) {
  return trace.implicitDefaultAccept ? "推定默认放行" : trace.outcome.message;
}

function stopLabel(trace: Trace) {
  return (trace.implicitDefaultAccept ? "参考 " : "") + line(trace.stopRange);
}

export function steps(pair: Pair) {
  const rows: Row[] = [];
  const diff = pair.firstDifference;
  if (diff) {
    const label = (side: Side) => diff[side].kind === "stop" ? "停止位置" : `第 ${diff.index + 1} 步`;
    const detail = diff.left.kind === diff.right.kind ? label("left") : `${label("left")} → ${label("right")}`;
    const at = (side: Side) => {
      const trace = pair[side];
      const step = trace.steps[diff.index];
      const end = diff[side].kind === "stop" || (step?.chain === "INPUT" && step.event.kind === "endOfChain");
      return (end && trace.implicitDefaultAccept ? "参考 " : "") + line(diff[side].range);
    };
    rows.push(row(pair, `首次分歧 · ${detail}`, `${at("left")} → ${at("right")}`,
      diff.left.range || diff.right.range ? "first" : undefined));
  }
  rows.push(row(pair, "停止位置", `${stopLabel(pair.left)} → ${stopLabel(pair.right)}`,
    pair.left.stopRange || pair.right.stopRange ? "stop" : undefined));
  for (const side of ["left", "right"] as const) {
    const trace = pair[side];
    const name = side === "left" ? "旧版" : "新版";
    const kind = trace.implicitDefaultAccept ? "片段缺少链声明" :
      trace.outcome.kind === "defaultPolicy" ? "链默认策略" :
      trace.outcome.kind === "ruleVerdict" ? "规则匹配" : trace.outcome.kind;
    rows.push(row(pair, `${name} · ${outcomeLabel(trace)}`, kind));
    trace.steps.forEach(({ chain, range, event }, i) => {
      const action = event.action;
      const status = event.kind === "matched" ? "匹配" : event.kind === "skipped" ? "跳过" :
        event.kind === "uncertain" ? "不确定" : event.kind === "endOfChain" ? "链末尾" : event.kind;
      const reference = trace.implicitDefaultAccept && chain === "INPUT" && event.kind === "endOfChain";
      const item = row(pair, `${name} ${i + 1} · ${reference ? "参考 " : ""}${line(range)} · ${chain}`,
        [status, action?.kind.toUpperCase(), action?.target].filter(Boolean).join(" "), side, i);
      item.tooltip = event.reasons?.map(r => [r.kind, ...(r.conditions ?? [])].join(" ")).join(", ");
      rows.push(item);
    });
  }
  return rows;
}

export function selectionsFor(pair: Pair, target: Target, step?: number) {
  const selections: Partial<Record<Side, Position>> = {};
  for (const side of ["left", "right"] as const) {
    if (target === "first") selections[side] = pair.firstDifference?.[side].range;
    if (target === "stop") selections[side] = pair[side].stopRange;
    if (target === side && step !== undefined && Number.isInteger(step)) {
      selections[side] = pair[side].steps[step]?.range;
    }
  }
  return selections;
}

function checkedRange(doc: vs.TextDocument, raw: string, position: Position) {
  // The engine maps the raw snapshot. A decoded editor may already have
  // consumed its first BOM. Newline normalization never changes a column.
  const omitted = raw.startsWith("\uFEFF") &&
    raw.replaceAll("\r\n", "\n").slice(1) === doc.getText().replaceAll("\r\n", "\n");
  const { line, start, end } = position;
  const skip = line === 0 && omitted ? 1 : 0;
  if (line >= doc.lineCount || start < skip || end < start || end - skip > doc.lineAt(line).text.length) {
    throw new Error("定位坐标超出文档范围");
  }
  return new vs.Selection(line, start - skip, line, end - skip);
}

// Present both sides only after the caller validates its own evidence
// or live snapshot again. Opening an editor can itself cause input changes.
export async function revealPair(
  selections: ReturnType<typeof selectionsFor>,
  left: vs.TextDocument, right: vs.TextDocument, before: string, after: string,
  current: () => boolean, validate: () => void | Promise<void>,
  showBoth = false,
) {
  const editors: [vs.TextEditor, vs.Selection | undefined][] = [];
  for (const side of ["left", "right"] as const) {
    const position = selections[side];
    if ((!position && !showBoth) || !current()) continue;
    const doc = side === "left" ? left : right;
    const editor = await vs.window.showTextDocument(doc, {
      viewColumn: side === "left" ? vs.ViewColumn.One : vs.ViewColumn.Two,
      // A companion with no location must not take the inspector and
      // keyboard focus away from the selected step or diagnostic.
      preserveFocus: !position,
      preview: false,
    });
    editors.push([editor, position && checkedRange(doc, side === "left" ? before : after, position)]);
  }
  if (!current()) return false;
  await validate();
  if (!current()) return false;
  for (const [editor, selection] of editors) {
    if (!selection) {
      // Show the actual companion file without suggesting a location for it.
      const cursor = editor.selection.active;
      if (!editor.selection.isEmpty) editor.selection = new vs.Selection(cursor, cursor);
      continue;
    }
    editor.selection = selection;
    editor.revealRange(selection, vs.TextEditorRevealType.InCenterIfOutsideViewport);
  }
  return true;
}

function checkBuffer(doc: vs.TextDocument, raw: string) {
  if (doc.isClosed || doc.isDirty || !sameBuffer(raw, doc.getText())) {
    throw new Error("规则快照在编辑器中已更改，请恢复原文或重新生成回放");
  }
}

// A dirty companion file is invisible to the worker reading the saved bundle.
async function checkEditors(manifest: string, sources: Replay["sources"]) {
  const dir = dirname(manifest);
  const names = bundleFiles(manifest, sources.map(s => s.family)).map(name => join(dir, name));
  const dirty = await dirtyAliases();
  const identities = dirty.size ? await Promise.all(names.map(diskIdentity)) : [];
  if (identities.some(id => id !== undefined && dirty.has(id)) || vs.workspace.textDocuments.some(doc =>
    doc.isDirty && doc.uri.scheme === "file" && names.includes(doc.uri.fsPath)
  )) throw new Error("报告包中有未保存的更改，请恢复原文或重新生成报告");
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
        const policy = active.policy;
        const mode = active.mode;
        if (!item) return active.packets.map(pair => policy
          ? policyRow(pair, policy.checks[pair.index]!, policy.checks.length === 1) : packetRow(pair, mode));
        const pair = item.pair;
        if (!pair || resolvePair(active, pair.index, item.witness) !== pair) return [];
        if (item.ranges) return item.ranges.map(cidr => new vs.TreeItem(cidr));
        const children = policy && !item.witness
          ? policyDetails(pair, policy.checks[pair.index]!, policy.regressions)
          : steps(pair);
        for (const child of children) {
          child.command?.arguments?.push(active.fingerprint, item.witness ?? child.witness);
        }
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
    view.title = "Moon-Fwcheck · 双版回放";
    view.description = undefined;
    view.message = undefined;
    changed.fire();
    return vs.commands.executeCommand("setContext", "moon-fwcheck.hasReplay", false);
  }

  async function open(uri?: vs.Uri) {
    if (!uri) {
      const doc = vs.window.activeTextEditor?.document;
      uri = doc && ["replay.json", "policy.json", "regressions.json", "capture.json"].includes(basename(doc.uri.fsPath)) ? doc.uri :
        (await vs.window.showOpenDialog({
          title: "选择 capture.json、replay.json、policy.json 或 regressions.json",
          canSelectMany: false, filters: { "回放清单": ["json"] },
        }))?.[0];
    }
    if (!uri) return false;
    if (uri.scheme !== "file") return warn(new Error("只支持本地报告清单"));
    const manifest = uri.fsPath;
    const id = ++generation;
    // An old tree must not cancel an in-flight open or route its packet
    // index into the next report.
    active = undefined;
    view.description = undefined;
    view.message = undefined;
    changed.fire();
    try {
      const result = await vs.window.withProgress({
        location: vs.ProgressLocation.Window, title: "Moon-Fwcheck · 正在复算双版报告",
      }, () => run<Replay>({ manifest }));
      if (id !== generation) return false;
      await checkEditors(manifest, result.sources);
      if (id !== generation) return false;
      active = { ...result, manifest };
      if (result.policy) {
        const { summary: s, regressions } = result.policy;
        view.title = "Moon-Fwcheck · 策略核对";
        view.description = regressions ? `回归路径 ${regressions.length} 条` : "仅回放代表包";
        view.message = `新版要求 · 符合 ${s.proven} · 违反 ${s.violated} · 未知 ${s.unknown}`;
      } else {
        const s = result.summary;
        view.title = result.mode === "capture" ? "Moon-Fwcheck · 抓包回放" : "Moon-Fwcheck · 双版回放";
        const info = result.mode === "capture"
          ? `${result.packets.length} 条原始记录 · ${result.sources.length} 批\n`
          : result.mode === "batch" ? "当前只显示批内编号。打开 capture.json 查看原始记录号。\n" : "";
        view.message = info + `裁决变化 ${s.verdictChanged} · 路径变化 ${s.pathChanged} · 相同 ${s.same} · 未裁决 ${s.undecided}`;
      }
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

  function resolvePair(session: Session, index: number, witness?: Witness) {
    if (witness === "regression") return session.policy?.regressions?.find(r => r.index === index);
    if (witness === undefined || witness === "representative") return session.packets[index];
  }

  async function jump(index: number, target: Target, step?: number, expected?: string, witness?: Witness) {
    const session = active;
    if (!session || !Number.isInteger(index) || (expected && expected !== session.fingerprint)) return false;
    const pair = resolvePair(session, index, witness);
    if (!pair || pair.index !== index) return false;
    const id = ++generation;
    const { manifest, fingerprint, sources } = session;
    const source = sources[pair.batch ?? 0];
    if (!source) return false;
    const { before, after, family } = source;
    const dir = pair.batch === undefined ? dirname(manifest) : join(dirname(manifest), batchName(pair.batch));
    const rule = (name: string) => vs.Uri.file(join(dir, name + "." + suffix(family)));
    try {
      const selections = selectionsFor(pair, target, step);
      if (!selections.left && !selections.right) return warn(new Error("该项没有可定位的规则"));
      await run({ manifest, fingerprint });
      if (id !== generation) return false;
      const [left, right] = await Promise.all([
        vs.workspace.openTextDocument(rule("before")), vs.workspace.openTextDocument(rule("after")),
      ]);
      async function validate() {
        await checkEditors(manifest, sources);
        checkBuffer(left, before);
        checkBuffer(right, after);
      }
      await validate();
      return await revealPair(selections, left, right, before, after, () => id === generation, async () => {
        // Opening editors can yield long enough for unrelated evidence
        // (packets, requirements or another batch) to change on disk.
        await run({ manifest, fingerprint });
        await validate();
      },
        target === "first" || target === "stop");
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
