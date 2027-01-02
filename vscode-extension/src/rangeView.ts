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
type First = { index: number; steps: number } | null;
type RangeProjection = {
  counts: Record<Kind, string>; cells: Row[]; ctstate?: CtState;
  firstGained: First; firstLost: First; pathChanged: number[];
  matrix: { sources: string[]; ports: number[]; indices: number[][] } | null;
};
export type Projection = RangeProjection | { inputError: true };

// Raw report strings are text only. Matrix labels use the engine's formatted
// addresses, numeric ports and indices, and fixed vocabulary.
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
function witness(region: Region, proto: string, src = region.src[0]!, dport = region.dport[0]!) {
  const address = (ip: string) => {
    const value = endpoint(ip);
    return value.includes(":") ? `[${value}]` : value;
  };
  return `${proto.toUpperCase()} ${address(src)}:${region.sport[0]} → ${address(region.dst[0]!)}:${dport}`;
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

function diagnostics(items: Diagnostic[], local: boolean) {
  if (!items.length) return "";
  const missingState = (d: Diagnostic) => d.code === "state" && d.message === "supply ctstate for conntrack state conditions";
  const missingInput = (d: Diagnostic) => d.code === "interface" && d.message === "supply inIface for inbound interface conditions";
  const state = items.some(missingState), inbound = items.some(missingInput);
  const fields = [
    state && "连接状态 <code>ctstate</code>（NEW、ESTABLISHED 或 RELATED，每个状态单独生成报告）",
    inbound && "入接口 <code>inIface</code>（填写实际接口名）",
  ].filter(Boolean).join("和");
  const hint = local && fields
    ? `<p>「直接比较范围」只接受五项查询。请在 CLI 的查询 JSON 中补充${fields}，运行 <code>compare-range</code>，再用「打开范围比较报告」导入完整的 JSON 报告。</p>`
    : state ? "<p>请按场景在查询中指定 NEW、ESTABLISHED 或 RELATED，每个状态分别生成报告。</p>" : "";
  return `<section class="diagnostics"><h2>诊断</h2>${hint}${items.map(d => {
    let missing = "";
    if (d.code === "interface") {
      if (d.message === "supply outIface for outbound interface conditions") missing = "缺少出接口 outIface";
      if (missingInput(d)) missing = "缺少入接口 inIface";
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
  const packet = `报告代表包　<code>${witness(region, model.proto)}</code>`;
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
  return `<section class="sample">${packet}
    <small>取各区间的起始值。下方是报告中这个包的原始路径。</small>
    <div class="actions">
      <button data-action="copy" data-index="${i}" title="复制给 CLI compare 使用的单条查询数组">复制代表包</button>
      <button data-action="locate" data-index="${i}" title="核对两份原始规则并定位代表包的停止行">复算代表包并定位</button>
    </div>
    <small>复制的 JSON 供命令行 compare 使用（--family ${model.family}），不能导入「比较两版」。</small></section>`;
}

function cell(item: Cell, i: number, projection: RangeProjection, expanded: boolean, report: Report) {
  const { kind, count } = projection.cells[i]!;
  const { model, budget, firstDifference } = report;
  const { reason, left, right } = item;
  const result = reason ? reasons[reason.kind] :
    `${escape(left!.outcome.verdict)} → ${escape(right!.outcome.verdict)}`;
  const pathChange = projection.pathChanged.includes(i) ? " · 仅路径变化" : "";
  const detail = reason ? `<p class="reason">${reason.side ? sides[reason.side] + " · " : ""}${reasons[reason.kind]}
    <code>${reason.kind}</code><br>${unknownHint(item, budget)}</p>` : "";
  return `<details class="${kind}"${expanded ? " open" : ""} id="cell-${i}">
    <summary><b>格 ${i}${i === firstDifference ? " · 首差" : ""}</b>　<strong>${labels[kind]}</strong>　${result}${pathChange}
      <span class="weight">${count} 个组合</span>
      <span class="endpoints">${endpoints(item.region)}</span></summary>
    <div class="packets">${reason ? "" : sample(item.region, i, model)}</div>
    ${detail}<div class="paths">${path("left", left, item.leftSteps)}${path("right", right, item.rightSteps)}</div>
    </details>`;
}

function directions(report: Report, projection: RangeProjection, ready: boolean) {
  const { firstGained, firstLost, pathChanged, counts } = projection;
  const stop = (trace: Trace) => `${escape(trace.outcome.verdict)} · 第 ${trace.stopSpan.line} 行`;
  function first(kind: "gained" | "lost", point: First) {
    const title = `首次${labels[kind]}`;
    if (!point) {
      return `<section><b>${title}</b>　${counts.unknown === "0" ? "未出现" : "尚未确认"}</section>`;
    }
    const { index, steps } = point;
    const item = report.cells[index]!;
    const label = `格 ${index} · 累计 ${steps} 步`;
    const link = ready ? `<button data-cell="${index}" aria-controls="cell-${index}">${label} · 查看路径</button>` : label;
    return `<section class="${kind}"><strong>${title}</strong>　${link}
      <div>左 ${stop(item.left!)} → 右 ${stop(item.right!)}</div></section>`;
  }
  const also = pathChanged.length ? ` 另有 ${pathChanged.length} 格仅路径变化，归在「动作未变」。` : "";
  const scope = projection.matrix ? "筛选仅影响详情，矩阵保持完整。" : "筛选仅影响详情。";
  return `<div class="directions">${first("gained", firstGained)}${first("lost", firstLost)}</div>
    <p class="hint">按报告原序累计两侧步数，含中断开销。${scope}${also}</p>`;
}

// MoonBit has already bounded each axis and mapped every pair to a validated
// rectangle. Rendering must not infer unseen combinations from axis summaries.
function matrixView(report: Report, projection: RangeProjection, ready: boolean) {
  const { matrix, cells } = projection;
  if (!matrix) {
    return `<p class="hint">区间视图 · 仅当目的地址和源端口固定，且来源地址和目的端口各不超过 16 个时展示矩阵。</p>`;
  }
  const { sources, ports, indices } = matrix;
  const instructions = ready
    ? "Tab 进入矩阵，方向键只移动焦点。按 Enter 或点选组合查看所选包和原格详情。切回同一标签可从上次位置继续。完整格可分别复算所选包与代表包。"
    : "按格号对照下方详情。勾选对应类别，展开原格查看证据。";
  const rows = indices.map((row, r) => {
    const source = endpoint(sources[r]!);
    const values = row.map((index, c) => {
      const { kind } = cells[index]!;
      const { left, reason } = report.cells[index]!;
      const text = kind === "sameVerdict" ? (left!.outcome.verdict === "ACCEPT" ? "仍放行" : "仍丢弃") : labels[kind];
      const hint = reason ? reasons[reason.kind] : projection.pathChanged.includes(index) ? "仅路径变化" : "";
      const description = `${source}，目的端口 ${ports[c]}，${text}，格 ${index}${hint ? "，" + hint : ""}`;
      const value = `<strong>${text}</strong> 格 ${index}`;
      const content = ready
        ? `<button data-cell="${index}" aria-controls="cell-${index}" aria-label="${description}"
            title="${description}" tabindex="${r || c ? -1 : 0}">${value}
            <code hidden>${witness(report.region, report.model.proto, sources[r]!, ports[c]!)}</code></button>`
        : `<span aria-describedby="cell-${index}" title="${description}">${value}</span>`;
      return `<td class="${kind}" data-index="${index}">${content}</td>`;
    }).join("");
    return `<tr><th scope="row"><code>${source}</code></th>${values}</tr>`;
  }).join("");
  const selection = ready ? `<template id="matrix-selection">
    <section class="selection">
      <b>所选包 · 格 <span></span></b>　<code></code>
      <small>用旧版和新版原件核对所选包的两侧路径。切回报告可预览并复制复核信息，或只交接定位码。单包结果不能证明整格。</small>
      <p class="last-check" role="status"></p>
      <div class="actions"><button data-action="point">复算所选包并定位</button>
        <button class="copy-check" hidden>复制所选包复核信息…</button>
        <button class="handoff" hidden>交接所选包定位码…</button>
        <button class="back">返回矩阵</button></div>
    </section>
  </template>` : "";
  return `${selection}<h2 id="matrix-title">来源地址 × 目的端口 <small>${sources.length} × ${ports.length}</small></h2>
    <p class="hint" id="matrix-help">${instructions}</p>
    ${ready ? `<div class="actions"><button id="receive-point">接收所选包定位码…</button>
      <small>手动输入定位码，再核对两份原件。定位码不含路径、规则或结论。</small></div>` : ""}
    <div class="table-scroll" role="region" aria-labelledby="matrix-title"${ready ? "" : ' tabindex="0"'}>
      <table class="matrix" aria-labelledby="matrix-title" aria-describedby="matrix-help">
        <thead><tr><th scope="col">来源地址</th>${ports.map(p => `<th scope="col">${p}</th>`).join("")}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function interfaceName(name?: string) {
  return name === undefined ? "未指定（省略参数）" : `“<code>${escape(name)}</code>”`;
}

function content(report: Report, projection: Projection, local: boolean) {
  if ("inputError" in projection) {
    return `<h1>策略输入错误</h1><p>这份报告仅有诊断，没有范围裁决。</p>${diagnostics(report.diagnostics, local)}`;
  }
  const { counts, cells } = projection;
  const ready = actionable(projection);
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
    <h2>按组合数筛选 <small>来源 × 目的 × 源端口 × 目的端口</small>
      ${counts.unknown === "0" ? "" : `<span class="pending">仍有 ${counts.unknown} 个组合未知</span>`}</h2>
    <div class="filters">${filters}</div>
    <p class="hint">${countingHint(report, cells, counts)}</p>
    ${diagnostics(report.diagnostics, local)}
    ${directions(report, projection, ready)}
    ${matrixView(report, projection, ready)}
    <h2>共 ${cells.length} 格${firstDifference === null ? "" : `　首差在格 ${firstDifference}`}</h2>
    <div class="cells">
      ${report.cells.map((item, i) => cell(item, i, projection, i === expanded, report)).join("")}
      <p class="empty">当前筛选下没有格子。勾选上方类别可查看对应路径。</p>
    </div>
    <footer>格号从 0 开始，行号从 1 开始。组合数仅描述给定条件下的模型范围，不能据此判断实际流量或服务可达性。</footer>`;
}

export function actionable(projection: Projection) {
  return "cells" in projection && projection.ctstate === undefined && projection.cells.some(row => row.kind !== "unknown");
}

export function rangeHtml(filename: string, report: Report, projection: Projection, local = false) {
  const nonce = randomBytes(16).toString("hex");
  const ready = actionable(projection);
  // No report data enters this script. Copy requests echo only the selected
  // coordinates and a transient host token, never the displayed summary.
  const controls = ready ? `<script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.querySelectorAll('button[data-action]').forEach(button => {
      button.addEventListener('click', () => {
        vscode.postMessage({ action: button.dataset.action, index: Number(button.dataset.index) });
      });
    });
    // A fresh render has its own scope, even when identical bytes are reopened.
    const scope = '${randomBytes(16).toString("hex")}';
    const matrix = [], filters = [...document.querySelectorAll('.filters input')];
    let entry, selection, pending;
    function cancelReceipt() {
      if (!pending) return;
      pending = undefined;
      vscode.postMessage({ action: 'forget' });
    }
    function save() {
      // The tab stop, active control and selected packet can all differ.
      const active = document.activeElement;
      const focus = active === entry ? 'matrix' : selection?.target.contains(active) ? 'detail' :
        filters.find(f => f === active)?.id ?? null;
      const point = selection ? { index: selection.index, row: selection.row,
        column: selection.column, open: selection.target.open } : null;
      vscode.setState({ scope, filters: filters.map(f => f.checked), tab: matrix.indexOf(entry), focus, point });
    }
    function enter(button) {
      if (entry === button) return;
      if (entry) entry.tabIndex = -1;
      entry = button;
      button.tabIndex = 0;
    }
    function selectPoint(button, target, filter) {
      const cell = button.closest('td');
      const index = Number(button.dataset.cell);
      const row = cell.parentElement.rowIndex - 1, column = cell.cellIndex - 1;
      const view = document.getElementById('matrix-selection').content.firstElementChild.cloneNode(true);
      const current = { view, target, index, row, column, listening: false };
      view.querySelector('span').textContent = button.dataset.cell;
      view.querySelector('code').textContent = button.querySelector('code').textContent;
      const point = view.querySelector('[data-action="point"]');
      if (target.className === 'unknown') {
        point.remove();
        view.querySelector('.copy-check').remove();
        view.querySelector('.handoff').remove();
        view.querySelector('small').textContent = '原格未知，无法复算所选包。请查看下方原因。';
      } else {
        current.showCheck = (text, token) => {
          view.querySelector('.last-check').textContent = text;
          if (current.token === token) return;
          current.token = token;
          for (const [selector, action] of [['.copy-check','copyCheck'], ['.handoff','handoff']]) {
            const old = view.querySelector(selector);
            const copy = old.cloneNode(true);
            old.replaceWith(copy);
            copy.hidden = !token;
            if (token) copy.addEventListener('click', () => {
              if (current !== selection || copy !== view.querySelector(selector) ||
                  document.hidden || !target.open || !filter.checked) return;
              vscode.postMessage({ action, index, row, column, token });
            });
          }
        };
        point.addEventListener('click', () => {
          if (current !== selection || !target.open || !filter.checked) return;
          cancelReceipt();
          current.listening = true;
          current.showCheck('');
          save();
          vscode.postMessage({ action: 'point', index, row, column });
        });
      }
      view.querySelector('.back').addEventListener('click', () => {
        if (current !== selection) return;
        button.focus();
      });
      target.querySelector('.packets').prepend(view);
      selection = current;
    }
    document.querySelectorAll('button[data-cell]').forEach(button => {
      const inMatrix = button.hasAttribute('tabindex');
      if (inMatrix && button.tabIndex === 0) entry = button;
      if (inMatrix) {
        matrix.push(button);
        button.addEventListener('focus', () => {
          enter(button);
          // Automatic focus scrolling can leave a partially visible column clipped.
          button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        });
      }
      button.addEventListener('click', () => {
        cancelReceipt();
        if (selection?.listening) vscode.postMessage({ action: 'forget' });
        selection?.view.remove();
        selection = undefined;
        const target = document.getElementById('cell-' + button.dataset.cell);
        const filter = document.getElementById(target.className);
        filter.checked = true;
        if (inMatrix) {
          enter(button);
          selectPoint(button, target, filter);
        }
        target.open = true;
        target.querySelector('summary').focus();
        if (matrix.length) save();
        target.scrollIntoView({ block: 'start' });
      });
      if (!inMatrix) return;
      button.addEventListener('keydown', event => {
        const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
        if (!Object.hasOwn(move, event.key)) return;
        event.preventDefault();
        const [dr, dc] = move[event.key];
        const cell = button.closest('td');
        const row = button.closest('table').rows[cell.parentElement.rowIndex + dr];
        const next = row?.cells[cell.cellIndex + dc]?.querySelector('button');
        next?.focus();
      });
    });
    // Use only the current, checked DOM. Never persist text, a file, a trust
    // decision or a result. Restoring the display cannot invoke a button.
    function exact(value, keys) {
      return value && typeof value === 'object' && !Array.isArray(value) &&
        Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value,k));
    }
    // During webview startup Chromium can drop the initial focus back to
    // BODY after rendering. Retry once, only in a still-focused document
    // and only before any user input or further navigation.
    let returning;
    function stopReturn() { returning = undefined; }
    function focusOnReturn(control) {
      control.focus();
      returning = control;
      window.setTimeout(() => {
        const target = returning;
        stopReturn();
        if (target && !document.hidden && document.hasFocus() &&
            document.activeElement === document.body && target.getClientRects().length) target.focus();
      }, 200);
    }
    function restore(s) {
      if (!exact(s, ['scope','filters','tab','focus','point']) || s.scope !== scope ||
          !Number.isSafeInteger(s.tab) || s.tab < 0 || s.tab >= matrix.length ||
          !Array.isArray(s.filters) || s.filters.length !== filters.length || Object.keys(s.filters).length !== filters.length ||
          !filters.every((_,i) => Object.hasOwn(s.filters,i) && typeof s.filters[i] === 'boolean')) return;
      const focusedFilter = filters.find(f => f.id === s.focus);
      const point = s.point;
      if (!focusedFilter && s.focus !== null && s.focus !== 'matrix' &&
          !(s.focus === 'detail' && point !== null)) return;
      if (point !== null) {
        if (!exact(point, ['index','row','column','open']) || typeof point.open !== 'boolean' ||
            !Number.isSafeInteger(point.index) || point.index < 0 || point.index >= 260 ||
            ![point.row,point.column].every(n => Number.isSafeInteger(n) && n >= 0 && n < 16)) return;
        const row = matrix[0].closest('table').rows[point.row + 1];
        const button = row?.cells[point.column + 1]?.querySelector('button');
        const target = document.getElementById('cell-' + point.index);
        if (!button || !matrix.includes(button) || Number(button.dataset.cell) !== point.index || !target) return;
        target.open = point.open;
        selectPoint(button, target, document.getElementById(target.className));
      }
      filters.forEach((f,i) => { f.checked = s.filters[i]; });
      enter(matrix[s.tab]);
      if (focusedFilter) focusOnReturn(focusedFilter);
      else if (s.focus === 'matrix') focusOnReturn(entry);
      if (!selection) return;
      const { target, index, row, column } = selection;
      if (s.focus === 'detail' && document.getElementById(target.className).checked) {
        focusOnReturn(target.open ? selection.view.querySelector('.back') : target.querySelector('summary'));
        target.scrollIntoView({ block: 'start' });
      }
      if (target.className !== 'unknown') {
        selection.listening = true;
        vscode.postMessage({ action: 'recall', index, row, column });
      }
    }
    if (matrix.length) {
      document.getElementById('receive-point').addEventListener('click', () => {
        if (document.hidden) return;
        cancelReceipt();
        if (selection) {
          selection.listening = false;
          selection.showCheck?.('');
        }
        pending = crypto.randomUUID().replaceAll('-', '');
        vscode.postMessage({ action: 'receive', request: pending });
      });
      // A retained document may miss the host's invalidation while hidden.
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          stopReturn();
          cancelReceipt();
          selection?.showCheck?.('');
        }
        else if (selection?.listening) {
          const { index, row, column } = selection;
          vscode.postMessage({ action: 'recall', index, row, column });
        }
      });
      for (const event of ['pointerdown', 'keydown', 'click', 'wheel']) {
        document.addEventListener(event, stopReturn, { capture: true, passive: true });
      }
      document.addEventListener('focusin', () => {
        if (document.activeElement !== document.body) stopReturn();
        save();
      });
      filters.forEach(f => f.addEventListener('change', save));
      document.querySelectorAll('details').forEach(d => d.addEventListener('toggle', () => {
        if (selection?.target === d) save();
      }));
      window.addEventListener('message', ({data}) => {
        if (pending && data?.request === pending && data.action === 'receiveDone') pending = undefined;
        if (!document.hidden && pending && data?.request === pending && data.action === 'restorePoint') {
          const {index, row, column, token} = data;
          if (!exact(data, ['action','request','index','row','column','token']) ||
              ![row,column].every(n => Number.isSafeInteger(n) && n >= 0 && n < 16) ||
              typeof token !== 'string' || !/^[a-f0-9]{32}$/.test(token)) return;
          const button = matrix[0].closest('table').rows[row + 1]?.cells[column + 1]?.querySelector('button');
          if (!button || !matrix.includes(button) || Number(button.dataset.cell) !== index ||
              document.getElementById('cell-' + index).className === 'unknown') return;
          pending = undefined;
          button.click();
          selection.listening = true;
          selection.showCheck('仅定位到所选包，尚未完成复算。');
          vscode.postMessage({ action: 'restored', index, row, column, token });
          return;
        }
        if (document.hidden || !selection?.listening || data?.action !== 'lastCheck' ||
            data.index !== selection.index || data.row !== selection.row ||
            data.column !== selection.column || typeof data.text !== 'string') return;
        const token = typeof data.token === 'string' && /^[a-f0-9]{32}$/.test(data.token) && data.text
          ? data.token : undefined;
        selection.showCheck(data.text, token);
      });
      restore(vscode.getState());
    }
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
    .filters, .paths, .endpoints, .directions { display: grid; gap: 8px; grid-template-columns: repeat(2, minmax(0, 1fr)) }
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
    .packets { display: grid; gap: 8px; margin: 0 12px }
    .packets:has(.selection):has(.sample) { grid-template-columns: repeat(2, minmax(0, 1fr)) }
    .packets > * { min-width: 0; margin-bottom: 12px }
    .packets small { display: block }
    .selection { border-left: 2px solid var(--accent); padding-left: 10px }
    .last-check:empty { display: none }
    .last-check { white-space: pre-line }
    .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0 }
    button { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground);
      padding: 4px 12px; border: 1px solid var(--vscode-button-border,transparent); border-radius: 3px;
      cursor: pointer; font: inherit }
    button:hover { background: var(--vscode-button-secondaryHoverBackground) }
    button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px }
    .directions { margin-top: 1em }
    .directions section { padding: 8px 12px; border-left: 2px solid var(--edge); background: var(--vscode-textCodeBlock-background) }
    .directions button { color: var(--accent); background: none; border: none; padding: 0; text-decoration: underline }
    .directions div { margin-top: .25em }
    .table-scroll { overflow-x: auto; scroll-padding-inline-start: 10em }
    .table-scroll:focus-visible { outline: 1px solid var(--vscode-focusBorder) }
    .matrix { border-spacing: 3px; width: 100%; text-align: center }
    .matrix th { color: var(--muted); font-weight: normal; padding: .3em }
    .matrix th:first-child { position: sticky; left: 0; background: var(--vscode-editor-background);
      text-align: left; width: 9em; min-width: 8em; max-width: 9em }
    .matrix td { padding: 0 }
    .matrix button, .matrix span { display: block; width: 100%; box-sizing: border-box; white-space: nowrap;
      padding: .35em .65em; background: var(--vscode-textCodeBlock-background); color: var(--vscode-foreground) }
    .matrix button:hover, .matrix button:focus { background: var(--vscode-list-hoverBackground) }
    .matrix button:focus-visible { outline-offset: -1px }
    .matrix .sameVerdict strong { font-weight: normal }
    .matrix .gained, .matrix .lost { background: var(--vscode-list-inactiveSelectionBackground) }
    .paths section { padding: 9px 12px; border-left: 2px solid var(--accent); background: var(--vscode-textCodeBlock-background) }
    ol { padding-left: 1.75em; margin: 4px 0 0 } li::marker { color: var(--muted) }
    footer { border-top: 1px solid var(--edge); padding: 1em 0 }
    ${Object.keys(labels).map(k => `body:has(#${k}:checked) details.${k} { display: block }
      body:has(#${k}:checked) .cells:has(.${k}) .empty { display: none }`).join("\n")}
    @media(max-width: 740px) {
      .filters { grid-template-columns: repeat(2, minmax(0, 1fr)) }
      .paths, .endpoints, .directions, .packets:has(.selection):has(.sample) { grid-template-columns: minmax(0, 1fr) }
      .weight { float: none; display: block }
      .matrix button, .matrix span { padding: .3em .45em }
      .matrix strong { display: block }
    }
    @media(max-width: 300px) {
      .table-scroll { scroll-padding-inline-start: 6.5em }
      .matrix th:first-child { width: 5.5em; min-width: 5.5em; max-width: 5.5em }
    }
  </style></head><body>
  <header><span>范围比较　·　${escape(filename)}${report.format === "fwcheck-range-steps-v1" ? "　·　紧凑报告" : ""}</span><b>${local ? "本机计算 · 固定版 MoonBit Wasm" : "外部报告，未复算"}</b></header>
  ${local ? "<p>左侧为所选旧版，右侧为新版。复算时沿用本次原件。编辑后请重新比较。</p>" : ""}
  ${content(report, projection, local)}${controls}
  </body></html>`;
}
