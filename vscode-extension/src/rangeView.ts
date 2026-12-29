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
  verdict: "DIFFERENT" | "UNKNOWN" | "EQUIVALENT"; firstDifference: number | null;
  leftUri: string; rightUri: string; diagnostics: Diagnostic[]; region: Region; cells: Cell[];
  model: { family: string; proto: string; chain: string; inIface?: string; outIface?: string };
  budget: { stepsUsed: number; maxTotalSteps: number; maxSteps: number; regionsUsed: number; maxRegions: number };
};
type Row = { kind: Kind; count: string };
export type Projection = { counts: Record<Kind, string>; cells: Row[] } | { inputError: true };

// Report strings are only text, never attributes, script or command links.
function escape(text: string) {
  return text.replace(/[\p{Cc}\p{Cf}]/gu, c => `\\u{${c.codePointAt(0)!.toString(16)}}`)
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function interval([lo, hi]: (string | number)[]) {
  const show = (x: string | number) => {
    // Use the platform's IPv6 formatter only on validated IPv6 literals.
    if (typeof x === "string" && x.includes(":")) return new URL(`http://[${x}]/`).hostname.slice(1, -1);
    return escape(String(x));
  };
  return lo === hi ? show(lo!) : `${show(lo!)} – ${show(hi!)}`;
}

function endpoints({ src, dst, sport, dport }: Region) {
  return `<span>来源 <code>${interval(src)}</code>　源端口 <code>${interval(sport)}</code></span>
    <span>目的 <code>${interval(dst)}</code>　目的端口 <code>${interval(dport)}</code></span>`;
}

function diagnostics(items: Diagnostic[]) {
  if (!items.length) return "";
  return `<section class="diagnostics"><h2>诊断</h2>${items.map(d => {
    const missing = d.code !== "interface" ? "" :
      d.message === "supply outIface for outbound interface conditions" ? "缺少出接口 outIface" :
      d.message === "supply inIface for inbound interface conditions" ? "缺少入接口 inIface" : "";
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

function cell(item: Cell, i: number, { kind, count }: Row, first: boolean, expanded: boolean) {
  const { reason, left, right } = item;
  const result = reason ? reasons[reason.kind] :
    `${escape(left!.outcome.verdict)} → ${escape(right!.outcome.verdict)}`;
  const detail = reason ? `<p class="reason">${reason.side ? sides[reason.side] + " · " : ""}${reasons[reason.kind]}
    ${reason.span ? ` · 待执行第 ${reason.span.line} 行` : ""} <code>${reason.kind}</code></p>` : "";
  return `<details class="${kind}"${expanded ? " open" : ""}>
    <summary><b>格 ${i}${first ? " · 首差" : ""}</b>　<strong>${labels[kind]}</strong>　${result}
      <span class="weight">${count} 个组合</span>
      <span class="endpoints">${endpoints(item.region)}</span></summary>
    ${detail}<div class="paths">${path("left", left, item.leftSteps)}${path("right", right, item.rightSteps)}</div>
    ${reason ? "" : `<div class="actions">
      <button data-action="copy" data-index="${i}">复制代表包</button>
      <button data-action="locate" data-index="${i}">复算并定位</button>
      <small>取四轴下界 · 仅复查此包的两侧停止位置</small>
    </div>`}
    </details>`;
}

function content(report: Report, projection: Projection) {
  if ("inputError" in projection) {
    return `<h1>策略输入错误</h1><p>这份报告仅有诊断，没有范围裁决。</p>${diagnostics(report.diagnostics)}`;
  }
  const { counts, cells } = projection;
  const { model, budget, firstDifference, verdict } = report;
  const expanded = firstDifference ?? cells.findIndex(r => r.kind === "unknown");
  const title = { DIFFERENT: "放行动作有变化", EQUIVALENT: "范围内动作相同", UNKNOWN: "范围内仍有未知" };
  const filters = (Object.keys(labels) as Kind[]).map(kind =>
    `<label class="${kind}"><input type="checkbox" id="${kind}"${kind === "sameVerdict" ? "" : " checked"}>
      ${labels[kind]} <strong>${counts[kind]}</strong></label>`).join("");
  return `<h1>${title[verdict]} <small>${verdict}</small></h1>
    <p class="model"><b>filter / ${escape(model.chain)}</b>　${model.family === "ipv6" ? "IPv6" : "IPv4"} · ${escape(model.proto.toUpperCase())}
    ${model.chain === "OUTPUT" ? "" : "　入接口 " + escape(model.inIface ?? "未提供")}
    ${model.chain === "INPUT" ? "" : "　出接口 " + escape(model.outIface ?? "未提供")}</p>
    <div class="endpoints">${endpoints(report.region)}</div>
    <p>总步数 <b>${budget.stepsUsed} / ${budget.maxTotalSteps}</b>　单包上限 ${budget.maxSteps} 步　已分配 ${budget.regionsUsed} / ${budget.maxRegions} 格</p>
    <small>左侧　${escape(report.leftUri)}　　右侧　${escape(report.rightUri)}</small>
    <h2>按组合数筛选 <small>来源 × 目的 × 源端口 × 目的端口</small></h2>
    <div class="filters">${filters}</div>
    ${diagnostics(report.diagnostics)}
    <h2>共 ${cells.length} 格${firstDifference === null ? "" : `　首差在格 ${firstDifference}`}
      ${counts.unknown === "0" ? "" : `<span class="pending">仍有 ${counts.unknown} 个组合未知</span>`}</h2>
    <div class="cells">
      ${report.cells.map((item, i) => cell(item, i, cells[i]!, i === firstDifference, i === expanded)).join("")}
      <p class="empty">当前筛选下没有格子。勾选上方类别可查看对应路径。</p>
    </div>
    <footer>格号从 0 开始，行号从 1 开始。组合数仅描述给定条件下的模型范围，不能据此判断实际流量或服务可达性。</footer>`;
}

export function actionable(projection: Projection) {
  return "cells" in projection && projection.cells.some(row => row.kind !== "unknown");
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
    .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 0 12px 16px }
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
  <header><span>范围比较　·　${escape(filename)}</span><b>外部报告，未复算</b></header>
  ${content(report, projection)}${controls}
  </body></html>`;
}
