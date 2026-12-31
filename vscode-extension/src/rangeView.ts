import { randomBytes } from "node:crypto";

export const labels = { gained: "新增放行", lost: "收回放行", sameVerdict: "动作未变", unknown: "未知" };
const reasons = {
  stepLimit: "单包步数达到上限", stepBudget: "总步数已用完",
  regionLimit: "未分配格子预算", unsupported: "存在不支持的条件，请查看诊断",
};
const events = { matched: "匹配", skipped: "跳过", endOfChain: "到达链末尾" };
const sides = { left: "左侧", right: "右侧" };
type Kind = keyof typeof labels;
type Side = keyof typeof sides;
type CtState = "NEW" | "ESTABLISHED" | "RELATED";
const stateNames: Record<CtState, string> = {
  NEW: "新连接", ESTABLISHED: "已建立的连接", RELATED: "与已有连接相关的流量",
};
type Span = { line: number; column: number; length: number };
type Region = { src: string[]; dst: string[]; sport: number[]; dport: number[] };
type Diagnostic = {
  side: Side; sourceUri: string; tableIndex: number | null; span: Span | null; code: string; message: string;
};
type Trace = {
  outcome: { kind: string; verdict: string }; stopChain: string; stopSpan: Span;
  steps: { chain: string; span: Span; event: {
    kind: keyof typeof events; action?: { kind: string; target?: string };
  } }[];
};
type Cell = {
  region: Region; leftSteps: number; rightSteps: number; left: Trace | null; right: Trace | null;
  reason: { kind: keyof typeof reasons; side: Side | null; span: Span | null } | null;
};
type Report = {
  format?: "fwcheck-range-steps-v1";
  verdict: "DIFFERENT" | "UNKNOWN" | "EQUIVALENT"; firstDifference: number | null;
  leftUri: string; rightUri: string; diagnostics: Diagnostic[]; region: Region; cells: Cell[];
  model: { family: string; proto: string; chain: string; inIface?: string; outIface?: string; ctstate?: CtState };
  budget: { stepsUsed: number; maxTotalSteps: number; maxSteps: number; regionsUsed: number; maxRegions: number };
};
type Row = { kind: Kind; count: string };
export type Projection = { counts: Record<Kind, string>; cells: Row[]; ctstate?: CtState } | { inputError: true };

// Report strings are only text, never attributes, script or command links.
function escape(text: string) {
  return text.replace(/[\p{Cc}\p{Cf}]/gu, c => `\\u{${c.codePointAt(0)!.toString(16)}}`)
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function endpoint(x: string | number) {
  // Equivalent IPv6 spellings represent a single endpoint in a validated report.
  if (typeof x === "string" && x.includes(":")) return new URL(`http://[${x}]/`).hostname.slice(1, -1);
  return escape(String(x));
}

function interval([lo, hi]: (string | number)[]) {
  const a = endpoint(lo!), b = endpoint(hi!);
  return a === b ? a : `${a} – ${b}`;
}

function endpoints({ src, dst, sport, dport }: Region) {
  return `<span>来源 <code>${interval(src)}</code>　源端口 <code>${interval(sport)}</code></span>
    <span>目的 <code>${interval(dst)}</code>　目的端口 <code>${interval(dport)}</code></span>`;
}

// Only validated IPs, ports and protocol enter plain-text notifications.
function witness(region: Region, proto: string) {
  const address = (axis: string[]) => {
    const value = endpoint(axis[0]!);
    return value.includes(":") ? `[${value}]` : value;
  };
  return `${proto.toUpperCase()} ${address(region.src)}:${region.sport[0]} → ${address(region.dst)}:${region.dport[0]}`;
}

export function packetLabels(report: Report, projection: Projection) {
  if ("inputError" in projection || projection.ctstate !== undefined) return [];
  return report.cells.map(item => item.reason ? "" :
    `${witness(item.region, report.model.proto)} · 左第 ${item.left!.stopSpan.line} 行，右第 ${item.right!.stopSpan.line} 行`);
}

function countingHint(report: Report, rows: Row[], counts: Record<Kind, string>) {
  const { src, dst, sport, dport } = report.region;
  const single = ([lo, hi]: (string | number)[]) => endpoint(lo!) === endpoint(hi!);
  if (!single(dst) || !single(sport) || !single(dport)) {
    return "同一来源可能对应多个组合。组合数不能直接当作来源地址数。";
  }
  if (single(src)) return "本次只比较一个来源地址和一组固定的目的地址与端口。";
  const index = counts.sameVerdict === "1" ? rows.findIndex(row => row.kind === "sameVerdict") : -1;
  const item = report.cells[index];
  const unchanged = item ? ` 勾选「动作未变」查看格 ${index}，<code>${interval(item.region.src)}</code> 两版均${item.left!.outcome.verdict === "ACCEPT" ? "放行" : "丢弃"}。` : "";
  return `本次只改变来源地址，每个组合对应一个来源地址。${unchanged}`;
}

function unknownHint(item: Cell, budget: Report["budget"]) {
  const { kind, span, side } = item.reason!;
  const stopped = span ? `下一步是第 ${span.line} 行。` :
    side && item[side === "left" ? "leftSteps" : "rightSteps"] === 0 ? `${sides[side]}尚未开始追踪。` : "";
  // RangeBudget::parse caps the whole run, including both sides of a single packet.
  const next = {
    stepBudget: budget.maxTotalSteps < 50000 ? "可提高总步数上限 maxTotalSteps 后重新生成报告。" :
      "总步数已达到 50000 步上限。可缩小查询范围后重试。",
    stepLimit: budget.maxSteps < 50000 ? "可提高单包上限 maxSteps 并核对总步数预算后重试。" :
      "单包已耗尽 50000 步总预算，请核对规则和追踪路径。",
    regionLimit: budget.maxRegions < 256 ? "可提高格数上限 maxRegions 或缩小查询范围后重试。" :
      "已达到 256 格上限。可缩小查询范围后重试。",
    unsupported: "请按上方诊断核对查询条件和规则。",
  };
  return `${stopped}尚不能确定是否放行。${next[kind]}`;
}

function diagnostics(items: Diagnostic[]) {
  if (!items.length) return "";
  const missingState = (d: Diagnostic) => d.code === "state" && d.message === "supply ctstate for conntrack state conditions";
  const hint = items.some(missingState)
    ? "<p>请按场景在查询中指定 NEW、ESTABLISHED 或 RELATED，每个状态分别生成报告。</p>" : "";
  return `<section class="diagnostics"><h2>诊断</h2>${hint}${items.map(d => {
    let missing = "";
    if (d.code === "interface") {
      if (d.message === "supply outIface for outbound interface conditions") missing = "缺少出接口 outIface";
      if (d.message === "supply inIface for inbound interface conditions") missing = "缺少入接口 inIface";
    } else if (missingState(d)) {
      missing = "缺少连接状态 ctstate";
    }
    return `<p><b>${sides[d.side]}${d.span ? ` · 第 ${d.span.line} 行，第 ${d.span.column} 列` : ""}
      ${missing}</b>　<code>${escape(d.code)}</code>　${escape(d.message)}
      <br><small>${escape(d.sourceUri)}${d.tableIndex === null ? "" : ` · 表序号 ${d.tableIndex}`}</small></p>`;
  }).join("")}</section>`;
}

function path(side: Side, trace: Trace | null, cost: number) {
  const name = `${sides[side]} · ${cost} 步`;
  if (!trace) return `<section>${name} · 无完整路径</section>`;
  const { outcome, stopChain, stopSpan, steps } = trace;
  return `<section><small>${name}</small>
    <h3>${outcome.kind === "defaultPolicy" ? "默认 " : ""}${escape(outcome.verdict)}
    <span>${escape(stopChain)} · 第 ${stopSpan.line} 行</span></h3>
    <ol>${steps.map(({ chain, span, event }) => {
      const action = event.action;
      const what = action ? `${escape(action.kind.toUpperCase())} ${escape(action.target ?? "")}` : "";
      return `<li>${escape(chain)} · 第 ${span.line} 行　${events[event.kind]} ${what}</li>`;
    }).join("")}</ol></section>`;
}

function sample(region: Region, i: number, model: Report["model"]) {
  const packet = `代表包　<code>${witness(region, model.proto)}</code>`;
  if (model.ctstate !== undefined) {
    const flags = [
      model.inIface !== undefined && "<code>--in-iface</code>",
      model.outIface !== undefined && "<code>--out-iface</code>",
    ].filter(Boolean).join(" 和 ");
    return `<div class="sample">${packet}
      <small>取各区间的起始值，仅复查这一个包。</small>
      <p>用生成报告时的同版 CLI 对两份原始规则分别运行 <code>trace</code>，加上 <code>--ctstate ${escape(model.ctstate)}</code>。
      沿用上方的地址族、入口链和单包步数上限。${flags ? `按上方接口名填写 ${flags}。` : "无需传入接口参数。"}</p></div>`;
  }
  return `<div class="sample">${packet}
      <small>取各区间的起始值，仅复查这一个包。</small></div>
    <div class="actions">
      <button data-action="copy" data-index="${i}" title="复制给 CLI compare 使用的单条查询数组">复制代表包</button>
      <button data-action="locate" data-index="${i}" title="选择两份原始规则，核对并定位此包的停止行">复算并定位</button>
      <small>复制的 JSON 供命令行 compare 使用（--family ${model.family}），不能导入「比较两版」。</small>
    </div>`;
}

function cell(item: Cell, i: number, { kind, count }: Row, first: boolean, expanded: boolean, { model, budget }: Report) {
  const { reason, left, right } = item;
  const result = reason ? reasons[reason.kind] :
    `${escape(left!.outcome.verdict)} → ${escape(right!.outcome.verdict)}`;
  const detail = reason ? `<p class="reason">${reason.side ? sides[reason.side] + " · " : ""}${reasons[reason.kind]}
    <code>${reason.kind}</code><br>${unknownHint(item, budget)}</p>` : "";
  return `<details class="${kind}"${expanded ? " open" : ""}>
    <summary><b>格 ${i}${first ? " · 首差" : ""}</b>　<strong>${labels[kind]}</strong>　${result}
      <span class="weight">${count} 个组合</span>
      <span class="endpoints">${endpoints(item.region)}</span></summary>
    ${detail}<div class="paths">${path("left", left, item.leftSteps)}${path("right", right, item.rightSteps)}</div>
    ${reason ? "" : sample(item.region, i, model)}
    </details>`;
}

function interfaceName(name?: string) {
  return name === undefined ? "未指定（省略参数）" : `“<code>${escape(name)}</code>”`;
}

function content(report: Report, projection: Projection) {
  if ("inputError" in projection) {
    return `<h1>策略输入错误</h1><p>这份报告仅有诊断，没有范围裁决。</p>${diagnostics(report.diagnostics)}`;
  }
  const { counts, cells } = projection;
  const { model, budget, firstDifference, verdict } = report;
  const state = model.ctstate === undefined ? "" :
    `<p class="state"><b>固定连接状态 ${escape(model.ctstate)} · 只读</b><br>
    查询指定了${stateNames[model.ctstate]}，结论仅适用于此状态。命令行 <code>compare</code> 和扩展内置引擎均不支持按连接状态复算。</p>`;
  const expanded = firstDifference ?? cells.findIndex(r => r.kind === "unknown");
  const title = { DIFFERENT: "放行动作有变化", EQUIVALENT: "范围内动作相同", UNKNOWN: "范围内仍有未知" };
  const filters = (Object.keys(labels) as Kind[]).map(kind =>
    `<label class="${kind}"><input type="checkbox" id="${kind}"${kind === "sameVerdict" ? "" : " checked"}>
      ${labels[kind]} <strong>${counts[kind]}</strong></label>`).join("");
  return `<h1>${title[verdict]} <small>${verdict}</small></h1>
    ${state}
    <p class="model"><b>filter / ${escape(model.chain)}</b>　${model.family === "ipv6" ? "IPv6" : "IPv4"} · ${escape(model.proto.toUpperCase())}
    ${model.chain === "OUTPUT" ? "" : "　入接口 " + interfaceName(model.inIface)}
    ${model.chain === "INPUT" ? "" : "　出接口 " + interfaceName(model.outIface)}</p>
    <div class="endpoints">${endpoints(report.region)}</div>
    <p>总步数 <b>${budget.stepsUsed} / ${budget.maxTotalSteps}</b>　单包上限 ${budget.maxSteps} 步　已分配 ${budget.regionsUsed} / ${budget.maxRegions} 格</p>
    <small>左侧　${escape(report.leftUri)}　　右侧　${escape(report.rightUri)}</small>
    <h2>按组合数筛选 <small>来源 × 目的 × 源端口 × 目的端口</small></h2>
    <div class="filters">${filters}</div>
    <p class="hint">${countingHint(report, cells, counts)}</p>
    ${diagnostics(report.diagnostics)}
    <h2>共 ${cells.length} 格${firstDifference === null ? "" : `　首差在格 ${firstDifference}`}
      ${counts.unknown === "0" ? "" : `<span class="pending">仍有 ${counts.unknown} 个组合未知</span>`}</h2>
    <div class="cells">
      ${report.cells.map((item, i) => cell(item, i, cells[i]!, i === firstDifference, i === expanded, report)).join("")}
      <p class="empty">当前筛选下没有格子。勾选上方类别可查看对应路径。</p>
    </div>
    <footer>格号从 0 开始，行号从 1 开始。组合数仅描述给定条件下的模型范围，不能据此判断实际流量或服务可达性。</footer>`;
}

export function actionable(projection: Projection) {
  return "cells" in projection && projection.ctstate === undefined && projection.cells.some(row => row.kind !== "unknown");
}

export function rangeHtml(filename: string, report: Report, projection: Projection) {
  const nonce = randomBytes(16).toString("hex");
  const ready = actionable(projection);
  // No report data enters this script. Only the original numeric cell index
  // crosses the boundary, scoped to the panel that received the click.
  const controls = ready ? `<script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.querySelectorAll('button[data-action]').forEach(button => {
      button.addEventListener('click', () => {
        vscode.postMessage({ action: button.dataset.action, index: Number(button.dataset.index) });
      });
    });
  </script>` : "";
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; ${ready ? `script-src 'nonce-${nonce}'; ` : ""}base-uri 'none'; form-action 'none'">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style nonce="${nonce}">
    :root { --edge: var(--vscode-panel-border, #8886); --muted: var(--vscode-descriptionForeground);
      --accent: var(--vscode-textLink-foreground); --warn: var(--vscode-editorWarning-foreground) }
    body { max-width: 1020px; margin: auto; padding: 22px 4%; line-height: 1.6; overflow-wrap: anywhere;
      font-variant-numeric: tabular-nums }
    header { display: flex; flex-wrap: wrap; justify-content: space-between; color: var(--muted) }
    h1 { font-size: 1.65em; margin: .4em 0 } h2 { font-size: 1.08em; margin: 1.3em 0 .6em }
    h3, p { margin: .45em 0 } h3 { font-size: 1.07em } h3 span, small, footer { color: var(--muted); font-weight: normal }
    small, footer { font-size: .94rem } h1 small, h2 small, h3 span, .pending { margin-left: .65em }
    code, h1 small { font-family: var(--vscode-editor-font-family, monospace) }
    .model, .model b { font-size: 1.08em }
    .state { border-left: 3px solid var(--accent); padding-left: 10px }
    .filters, .paths, .endpoints { display: grid; gap: 8px; grid-template-columns: repeat(2, minmax(0, 1fr)) }
    .endpoints { gap: 0 12px; color: var(--muted) } code { color: var(--vscode-foreground) }
    .filters { grid-template-columns: repeat(4, minmax(0, 1fr)) }
    label { padding: 9px 12px; border: 1px solid var(--edge); border-radius: 5px; cursor: pointer }
    label:has(:checked) { background: var(--vscode-list-inactiveSelectionBackground); color: var(--vscode-list-inactiveSelectionForeground) }
    input { accent-color: var(--accent); vertical-align: middle; margin: 0 4px 2px 0 }
    label strong { display: block; font-size: 1.45em; line-height: 1.3; margin-top: 5px }
    .lost strong { color: var(--vscode-charts-red, #f47777) }
    .gained strong { color: var(--vscode-charts-green, #46b68b) }
    .unknown strong, .pending, .reason, header b, .diagnostics b { color: var(--warn) }
    summary { cursor: pointer; padding: 11px 12px; color: var(--vscode-foreground) }
    summary:hover, label:hover { background: var(--vscode-list-hoverBackground) }
    summary:focus-visible, label:focus-within { outline: 1px solid var(--vscode-focusBorder) }
    summary::marker { color: var(--accent) } summary .endpoints { margin-top: 4px; clear: both }
    details { display: none; border-top: 1px solid var(--edge) }
    .weight { float: right; color: var(--muted); max-width: 100% }
    .paths, .reason { margin: 0 12px 14px }
    .hint { color: var(--muted); font-size: .95em }
    .sample { margin: 0 12px 8px } .sample small { display: inline-block }
    .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 0 12px 16px }
    .actions small { flex: 1 1 230px }
    button { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground);
      padding: 4px 12px; border: 1px solid var(--vscode-button-border,transparent); border-radius: 3px;
      cursor: pointer; font: inherit }
    button:hover { background: var(--vscode-button-secondaryHoverBackground) }
    button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px }
    .paths section { padding: 9px 12px; border-left: 2px solid var(--accent); background: var(--vscode-textCodeBlock-background) }
    ol { padding-left: 1.75em; margin: 4px 0 0 } li::marker { color: var(--muted) }
    footer { border-top: 1px solid var(--edge); padding: 1em 0 }
    ${Object.keys(labels).map(k => `body:has(#${k}:checked) details.${k} { display: block }
      body:has(#${k}:checked) .cells:has(.${k}) .empty { display: none }`).join("\n")}
    @media(max-width: 740px) {
      .filters { grid-template-columns: repeat(2, minmax(0, 1fr)) }
      .paths, .endpoints { grid-template-columns: minmax(0, 1fr) } .weight { float: none; display: block }
    }
  </style></head><body>
  <header><span>范围比较　·　${escape(filename)}${report.format === "fwcheck-range-steps-v1" ? "　·　紧凑报告" : ""}</span><b>外部报告，未复算</b></header>
  ${content(report, projection)}${controls}
  </body></html>`;
}
