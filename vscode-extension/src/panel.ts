// The webview has no resource roots, storage, or direct file access. Only
// indices and snapshot identifiers go back to the host for navigation.
export function panelHtml(nonce: string): string {
  if (!/^[a-zA-Z0-9+/_-]+={0,2}$/.test(nonce)) throw new Error("Invalid webview nonce");
  return String.raw`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Moon-Fwcheck 规则检查</title>
<style nonce="${nonce}">
:root {
  --muted: var(--vscode-descriptionForeground);
  --edge: var(--vscode-panel-border, var(--vscode-widget-border, #8885));
  --accent: var(--vscode-textLink-foreground);
  --hover: var(--vscode-list-hoverBackground);
  --mono: var(--vscode-editor-font-family, monospace);
}
* { box-sizing: border-box }
[hidden] { display: none !important }
body {
  color: var(--vscode-foreground);
  background: var(--vscode-sideBar-background);
  font: var(--vscode-font-size)/1.5 var(--vscode-font-family);
  margin: 0;
  padding: 0 12px 14px;
  overflow-wrap: anywhere;
}
button, input, select { font: inherit; color: inherit; min-width: 0; border-radius: 4px }
button, summary { cursor: pointer }
button {
  background: transparent;
  padding: 5px 7px;
  border: 1px solid transparent;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
button:disabled, input:disabled { opacity: .6; cursor: default }
button:hover:enabled, summary:hover { background: var(--hover) }
button:focus-visible, summary:focus-visible, input:focus, select:focus {
  outline: 1px solid var(--vscode-focusBorder);
  outline-offset: 1px;
}
input, select {
  background: var(--vscode-input-background);
  color: var(--vscode-input-foreground);
  border: 1px solid var(--vscode-input-border, transparent);
  padding: 5px 7px;
  width: 100%;
}
input::placeholder { color: var(--vscode-input-placeholderForeground) }
select { background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground) }
.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground) }
.primary:hover:enabled { background: var(--vscode-button-hoverBackground) }
.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground) }
.secondary:hover:enabled { background: var(--vscode-button-secondaryHoverBackground) }
.primary, .secondary { border-color: var(--vscode-button-border, transparent) }
.link, summary { color: var(--accent) }
svg { display: inline-block; width: 15px; height: 15px; vertical-align: -3px; margin-right: 5px; flex: none }
h2, h3, p { margin: 0 }
h2, h3 { font-size: 1em; font-weight: 600 }
.note, .meta, summary { font-size: .92em }
.note, .meta { color: var(--muted) }
.note { margin: 5px 0 }
.error { color: var(--vscode-errorForeground) }
.warning { color: var(--vscode-editorWarning-foreground) }
.info { color: var(--vscode-editorInfo-foreground) }
.bar { display: flex; align-items: center; gap: 5px; flex-wrap: wrap }
.bar > button { flex: 1 1 auto }
header { padding-top: 9px }
#compareTools { margin-top: 6px }
#current { margin: 10px 0; gap: 7px }
#filename { font-weight: 600; flex: 1; unicode-bidi: plaintext }
.badge {
  display: inline-block;
  background: var(--vscode-badge-background);
  color: var(--vscode-badge-foreground);
  font-size: .9em;
  border-radius: 10px;
  padding: 1px 6px;
  line-height: 1.4;
}
#intro { margin: 21px 0; max-width: 38em }
#intro h2 { font-size: 1.12em; margin-bottom: 7px }
#intro p { margin-bottom: 14px }
#stateMessage { margin: 6px 0 }
.search { position: relative }
.search svg { position: absolute; top: 8px; left: 7px; color: var(--muted); pointer-events: none }
#query { padding-left: 27px; padding-right: 26px; height: 31px }
#clear { position: absolute; right: 2px; top: 2px; padding: 1px 5px; font-size: 16px }
#import { flex: 2 1 auto }
#tools { margin: 10px 0 6px }
[role=tablist] { display: flex; border-bottom: 1px solid var(--edge); margin-bottom: 8px }
[role=tab] { flex: 1 1 auto; color: var(--muted); padding: 7px 2px; border-radius: 0; border-bottom-width: 2px }
[role=tab][aria-selected=true] { color: var(--vscode-foreground); border-bottom-color: var(--vscode-focusBorder); font-weight: 600 }
[role=tab] span:not(#traceTitle):not(:empty) { font-size: .9em; margin-left: 4px; font-variant-numeric: tabular-nums }
article { padding: 10px 0; border-bottom: 1px solid var(--edge) }
article:first-child { padding-top: 3px }
article p, article h3 { margin: 3px 0 }
article .meta { display: flex; align-items: baseline; gap: 7px; flex-wrap: wrap }
.jump, .step { text-align: left; display: block; width: 100%; padding: 4px 5px; margin: 2px 0 }
.jump { border-left: 2px solid var(--edge); border-radius: 0 }
.jump:hover:enabled { border-left-color: var(--accent) }
.jump > span, .step:enabled { color: var(--accent) }
.step .note { display: block; margin: 3px 0 0 }
code { font-family: var(--mono); font-size: 1em; color: var(--vscode-foreground); unicode-bidi: plaintext }
.jump code { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; margin-top: 3px; white-space: pre-wrap; line-height: 1.5 }
details { margin: 5px 0 0 }
summary { padding: 3px 0 }
.more { width: 100%; margin-top: 5px; color: var(--accent) }
form { display: grid; gap: 7px; margin: 6px 0 9px }
.ports, .filters { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,76px),1fr)); gap: 6px }
label { display: block; color: var(--muted); font-size: .95em }
label input, label select { display: block; margin-top: 2px; font-family: var(--mono) }
#packet { padding-bottom: 4px; border-bottom: 1px solid var(--edge) }
#packet > summary { font-size: 1em; font-weight: 600 }
#batchMessage { margin: 7px 0 4px }
#counts { margin-bottom: 7px }
.filters { grid-template-columns: minmax(0, 1fr) minmax(80px, 35%) }
.pass { color: var(--vscode-testing-iconPassed, var(--accent)) }
.deny { color: var(--vscode-testing-iconFailed, var(--vscode-errorForeground)) }
.endpoint { display: block; margin: 3px 0 }
.reuse { margin-left: auto; padding: 1px 3px; font-weight: normal; color: var(--accent) }
.path { border-left: 1px solid var(--edge); padding-left: 5px }
footer { margin-top: 15px; padding-top: 8px; border-top: 1px solid var(--edge) }
footer button { padding: 5px 3px }
@media(max-width:240px) {
  body { padding: 0 7px 10px }
  button { padding: 5px 4px }
  button svg { display: none }
  .filters { grid-template-columns: 100% }
}
</style>
</head>
<body>
<header>
  <div class="bar">
    <button class="primary" id="open"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true"><path d="M1.5 13.5v-11h5l2 2h5v2m-12 7 2-7h12l-2 7z"/></svg>打开规则</button>
    <button class="secondary" id="sample">打开示例</button>
    <button class="secondary" id="check" disabled>检查</button>
  </div>
  <div class="bar" id="compareTools">
    <button class="secondary" id="compare" title="选旧版、新版和查询 JSON，在本机预览变化"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="2"/><circle cx="13" cy="13" r="2"/><path d="M3 5v5q0 3 3 3h2m-2-2 2 2-2 2M13 11V6q0-3-3-3H8m2-2L8 3l2 2"/></svg>比较两版</button>
    <button class="link" id="replay" title="打开带清单的回放或策略报告包">打开回放报告</button>
  </div>
  <div class="bar">
    <button class="secondary" id="compareRange" title="在受信任的 Windows 本机窗口选择两份规则，用固定版 MoonBit Wasm 计算">直接比较范围</button>
    <button class="link" id="rangeReport" title="查看 compare-range 的普通或紧凑 JSON。固定连接状态的报告为只读。">打开范围比较报告</button>
  </div>
  <div id="current" class="bar" hidden><span class="badge" id="family"></span><span id="filename"></span></div>
  <p id="stateMessage" role="status" hidden></p>
</header>
<main>
  <section id="intro">
    <h2>从哪里开始</h2>
    <p><b>查一份规则</b>　打开 .v4 或 .v6 文件。没有文件时点「打开示例」→「试用数据」。</p>
    <p><b>对比样本</b>　点「比较两版」，依次选旧规则、新规则和查询文件（如 packets.json）。结果只覆盖这些样本。</p>
    <p><b>看整个网段</b>　有固定版 Wasm 时点「直接比较范围」，选旧、新规则并填写查询和总步数。已有 JSON 时点「打开范围比较报告」。</p>
    <p class="note">试用包的 moon-fwcheck-range/10-ssh 里，两种方式可以对照着试。</p>
    <p class="note">在本地分析，不修改系统防火墙。</p>
  </section>
  <div id="workspace" hidden>
    <div class="search">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="6.5" cy="6.5" r="5"/><path d="m10 10 4.5 4.5"/></svg>
      <input id="query" aria-label="搜索规则" aria-describedby="searchHelp" placeholder="搜索 IP、端口、协议、动作、链" autocomplete="off" spellcheck="false">
      <button id="clear" aria-label="清空搜索" hidden>×</button>
    </div>
    <p id="searchHelp" class="note">空格连接多个条件，须同时满足。搜索包含取反项，实际裁决请看追踪。</p>
    <div class="bar" id="tools">
      <button class="primary" id="import"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M2 7v6.5h12V7M8 1v9m-4-4 4 4 4-4"/></svg>导入 JSON 追踪</button>
      <button class="secondary" id="demo" title="用三条内置查询追踪当前规则">试用数据</button>
    </div>
    <p class="note">单个查询或 1–64 项数组 · 试用数据含 3 项</p>
    <nav role="tablist" aria-label="规则检查与追踪">
      <button role="tab" id="issueTab" aria-selected="true" aria-controls="issues">问题<span id="issueCount"></span></button>
      <button role="tab" id="searchTab" aria-selected="false" aria-controls="hits" tabindex="-1">搜索<span id="hitCount"></span></button>
      <button role="tab" id="traceTab" aria-selected="false" aria-controls="traces" tabindex="-1"><span id="traceTitle">单包追踪</span><span id="traceCount"></span></button>
    </nav>
    <section id="issues" role="tabpanel" aria-labelledby="issueTab">
      <p class="note" id="problemStatus" role="status"></p>
      <div id="problemList"></div>
    </section>
    <section id="hits" role="tabpanel" aria-labelledby="searchTab" hidden>
      <p class="note">输入 IP 查所在网段，输入 80:90 查端口范围。可组合协议、动作、链和注释词。仅查规则中写出的条件。</p>
      <p class="note" id="hitStatus" role="status"></p>
      <div id="hitList"></div>
    </section>
    <section id="traces" role="tabpanel" aria-labelledby="traceTab" hidden>
      <details id="packet" open>
        <summary>编辑单包查询</summary>
        <form id="simulate" autocomplete="off">
          <p id="scope" class="note">从 filter / INPUT 开始追踪</p>
          <label>源 IP<input id="src" spellcheck="false" required></label>
          <label>目的 IP<input id="dst" spellcheck="false" required></label>
          <div class="ports">
            <label>协议<select id="proto"><option value="tcp">TCP</option><option value="udp">UDP</option></select></label>
            <label>源端口<input id="sport" type="number" min="0" max="65535" step="1" value="49152" required></label>
            <label>目的端口<input id="dport" type="number" min="0" max="65535" step="1" value="443" required></label>
          </div>
          <button id="send" class="primary" type="submit">追踪单包</button>
        </form>
      </details>
      <p id="batchMessage" role="status"></p>
      <div id="results" hidden>
        <p class="note" id="counts"></p>
        <div class="filters">
          <input id="filter" type="search" aria-label="筛选追踪结果" placeholder="筛选地址、端口、结论" title="按查询字段和裁决筛选。数字匹配端口，#编号定位原查询，多个条件用空格分开。" autocomplete="off" spellcheck="false">
          <select id="verdict" aria-label="按裁决筛选">
            <option value="">全部裁决</option>
            <option>ACCEPT</option><option>DROP</option><option>REJECT</option>
            <option value="assumed">推定放行</option><option value="unknown">未裁决</option>
          </select>
        </div>
        <p class="note" id="filterStatus" role="status"></p>
        <div id="traceList"></div>
      </div>
    </section>
  </div>
</main>
<footer class="bar" id="advancedTools" hidden>
  <button class="link" id="advanced">手动输入 JSON</button>
</footer>
<script nonce="${nonce}">
"use strict";
const vscode = acquireVsCodeApi();
const el = id => document.getElementById(id);
const post = (type, data = {}) => vscode.postMessage({ type, ...data });
const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
let state = { revision: -1, issues: [] };
let batch, matches, searchTimer;
let associations = new Map();

function node(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function status(id, text, error) {
  const field = el(id);
  field.textContent = text;
  field.hidden = !text;
  field.classList.toggle("error", !!error);
}

function selectTab(tab) {
  for (const item of tabs) {
    const selected = tab === item;
    item.setAttribute("aria-selected", String(selected));
    item.tabIndex = selected ? 0 : -1;
    el(item.getAttribute("aria-controls")).hidden = !selected;
  }
}

tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => {
    selectTab(tab);
    if (tab.id === "searchTab") el("query").focus();
  });
  tab.addEventListener("keydown", event => {
    const keys = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    const next = tabs[(keys[event.key] + tabs.length) % tabs.length];
    selectTab(next);
    next.focus();
  });
});

for (const type of ["open", "sample", "check", "import", "demo", "advanced", "compare", "replay", "rangeReport", "compareRange"]) {
  el(type).addEventListener("click", () => post(type, { revision: state.revision }));
}

function jumpButton(caption, data, text) {
  const button = node("button", undefined, "jump");
  button.append(node("span", caption));
  if (text) {
    button.title = text;
    button.append(node("code", text.trimStart()));
  }
  const revision = state.revision;
  button.addEventListener("click", () => post("jump", { ...data, revision }));
  return button;
}

// Keep the original indices even when the list is filtered or shown in chunks.
function list(container, rows, render, size = 12) {
  container.replaceChildren();
  let offset = 0;
  function appendPage() {
    const end = Math.min(offset + size, rows.length);
    const fragment = document.createDocumentFragment();
    while (offset < end) {
      fragment.append(render(rows[offset], offset));
      offset++;
    }
    if (offset < rows.length) {
      const more = node("button", "显示更多 · 还有 " + (rows.length - offset) + " 项", "more");
      more.addEventListener("click", () => {
        more.remove();
        appendPage();
      });
      fragment.append(more);
    }
    container.append(fragment);
  }
  appendPage();
}

function relation(issue) {
  const a = "第 " + issue.line + " 行";
  const b = "第 " + issue.relatedLine + " 行";
  if (issue.code === "FW001") return b + "先匹配，" + a + "不会生效";
  if (issue.code === "FW002") return b + " 已覆盖" + a + "，动作相同";
  if (issue.code === "FW003") return a + "与" + b + "部分重叠，动作冲突";
  return a + "与" + b + "相关";
}

function renderIssues() {
  const rows = state.issues;
  el("issueCount").textContent = state.busy ? "…" : state.error ? "" : rows.length;
  status("problemStatus", state.busy || state.error ? "" :
    rows.length ? "点击行号可定位规则" : "当前规则未发现问题");
  associations = new Map();
  rows.forEach((issue, index) => {
    for (const line of [issue.line, issue.relatedLine]) {
      if (!line) continue;
      if (!associations.has(line)) associations.set(line, []);
      associations.get(line).push(index);
    }
  });
  list(el("problemList"), rows, (issue, index) => {
    const tone = ["warning", "error", "info"].includes(issue.severity) ? issue.severity : "info";
    const card = node("article");
    const label = { warning: "警告", error: "错误", info: "提示" }[tone];
    card.append(node("h3", label + " · " + issue.code, tone));
    if (issue.relatedLine && issue.code !== "FW001") card.append(node("p", relation(issue)));
    card.append(node("p", issue.message));
    card.append(jumpButton("第 " + issue.line + " 行 · " + (issue.code === "FW001" ? "不会生效" : "问题位置"),
      { kind: "issue", index }, issue.text));
    if (issue.relatedLine) {
      card.append(jumpButton("第 " + issue.relatedLine + " 行 · " + (issue.code === "FW001" ? "先匹配" : "关联位置"),
        { kind: "related", index }, issue.relatedText));
    }
    return card;
  });
}

function renderHits() {
  const rows = matches?.hits ?? [];
  el("hitCount").textContent = matches && !matches.error ? rows.length : "";
  status("hitStatus", matches?.error || (matches ? "找到 " + rows.length + " 条规则" :
    el("query").value.trim() ? "搜索中…" : "试试 tcp 443"), matches?.error);
  list(el("hitList"), rows, (hit, index) => {
    const row = node("article");
    row.append(jumpButton("第 " + hit.line + " 行", { kind: "hit", index, query: matches.query }, hit.text));
    const linked = associations.get(hit.line);
    if (linked) {
      const i = linked[0], issue = state.issues[i];
      const kind = issue.relatedLine && hit.line === issue.line ? "related" : "issue";
      const note = issue.relatedLine ? relation(issue) : issue.message;
      row.append(jumpButton(issue.code + " · " + note, { kind, index: i }));
      if (linked.length > 1) row.append(node("p", "另有 " + (linked.length - 1) + " 项，见问题列表", "note"));
    }
    return row;
  });
}

function search(immediate = false) {
  clearTimeout(searchTimer);
  const query = el("query").value.trim(), revision = state.revision;
  matches = undefined;
  el("clear").hidden = !el("query").value;
  renderHits();
  if (!query || !state.file) return;
  searchTimer = setTimeout(() => post("search", { query, revision }), immediate ? 0 : 160);
}

el("query").addEventListener("input", () => {
  selectTab(el(el("query").value.trim() ? "searchTab" : "issueTab"));
  search();
});
el("query").addEventListener("keydown", event => {
  if (event.key === "Enter") {
    selectTab(el("searchTab"));
    search(true);
  }
  if (event.key === "Escape") el("clear").click();
});
el("clear").addEventListener("click", () => {
  el("query").value = "";
  search();
  selectTab(el("issueTab"));
  el("query").focus();
});

function resetPacket(v6) {
  el("src").value = v6 ? "2001:db8:1::10" : "192.0.2.10";
  el("dst").value = v6 ? "2001:db8:2::20" : "198.51.100.20";
  el("proto").value = "tcp";
  el("sport").value = "49152";
  el("dport").value = "443";
  el("scope").textContent = "从 filter / INPUT 开始追踪";
}

function copyPacket(packet) {
  el("src").value = packet.sourceIp;
  el("dst").value = packet.destinationIp;
  el("proto").value = packet.protocol.toLowerCase();
  el("sport").value = String(packet.sourcePort);
  el("dport").value = String(packet.destinationPort);
  el("scope").textContent = "仅带入五元组。使用 filter / INPUT，未指定接口。";
  el("packet").open = true;
  el("src").focus();
}

// Native number/required validation can prevent the submit event entirely.
// Neither error path should leave the last decision under the new query.
function invalidPacket() {
  if (!state.file || batch?.busy) return;
  showBatch({ id: batch?.id ?? 0, traces: [], error: "请填写源和目的 IP，端口须是 0 到 65535 的整数" });
}
el("simulate").addEventListener("invalid", invalidPacket, true);
el("simulate").addEventListener("submit", event => {
  event.preventDefault();
  if (!state.file || batch?.busy) return;
  const proto = el("proto").value;
  const sourcePort = el("sport").value.trim();
  const destinationPort = el("dport").value.trim();
  if (!["tcp", "udp"].includes(proto) ||
      !/^\d+$/.test(sourcePort) || !/^\d+$/.test(destinationPort) ||
      Number(sourcePort) > 65535 || Number(destinationPort) > 65535) {
    return invalidPacket();
  }
  post("simulate", { revision: state.revision, packet: {
    src: el("src").value.trim(), dst: el("dst").value.trim(), proto,
    sport: Number(sourcePort), dport: Number(destinationPort),
  } });
});

const labels = { ACCEPT: "放行", DROP: "丢弃", REJECT: "拒绝", assumed: "推定放行", unknown: "未裁决" };
const verdict = trace => trace.implicitDefaultAccept ? "assumed" : trace.outcome.verdict ?? "unknown";
const hasPorts = packet => ["tcp", "udp"].includes(packet.protocol.toLowerCase());

// The engine renders all eight IPv6 groups. The browser's local URL parser
// gives us one spelling for compressed, expanded and IPv4-mapped addresses.
function address(value) {
  if (!value.includes(":") || !/^[0-9a-f:.]+$/i.test(value)) return value;
  try {
    return new URL("https://[" + value + "]").hostname.slice(1, -1);
  } catch {
    return value; // A search term can also be a partial address.
  }
}
const endpoint = (ip, port) => (ip.includes(":") ? "[" + address(ip) + "]" : ip) + ":" + port;

function pathStep(step, i, index, id) {
  const event = step.event;
  const action = event.action;
  const kinds = { matched: "匹配", skipped: "跳过", uncertain: "不确定", endOfChain: "链末尾" };
  const line = step.range ? "第 " + (step.range.line + 1) + " 行" : "无位置";
  const label = ["第 " + (i + 1) + " 步", line, step.chain, kinds[event.kind] ?? event.kind,
    action?.kind.toUpperCase(), action?.target].filter(Boolean).join(" · ");
  const button = jumpButton(label, { kind: "step", index, step: i, id });
  button.className = "step";
  button.disabled = !step.range;
  if (event.reasons?.length) {
    button.append(node("span", event.reasons.map(r => [r.kind, ...(r.conditions ?? [])].join(" ")).join("、"), "note"));
  }
  return button;
}

function traceRow({ trace, index }) {
  const id = batch.id, packet = trace.packet, result = verdict(trace);
  const provisional = result === "unknown" || result === "assumed";
  const tone = result === "ACCEPT" ? "pass" : provisional ? "warning" : "deny";
  const row = node("article");
  const heading = node("h3", undefined, "meta");
  heading.append(node("span", "#" + (index + 1) + " · " + packet.protocol.toUpperCase()),
    node("strong", provisional ? labels[result] : result, tone));
  if (hasPorts(packet)) {
    const reuse = node("button", "带入表单", "reuse");
    reuse.addEventListener("click", () => copyPacket(packet));
    heading.append(reuse);
  }
  const endpoints = hasPorts(packet)
    ? endpoint(packet.sourceIp, packet.sourcePort) + " → " + endpoint(packet.destinationIp, packet.destinationPort)
    : address(packet.sourceIp) + " → " + address(packet.destinationIp);
  row.append(heading, node("code", endpoints, "endpoint"), node("p", trace.summary || trace.outcome.message));
  const context = [trace.table && ("表 " + trace.table + (trace.tableIndex === undefined ? "" : " [" + trace.tableIndex + "]")),
    trace.entryChain && ("链 " + trace.entryChain),
    packet.inIface && ("入接口 " + packet.inIface), packet.outIface && ("出接口 " + packet.outIface)]
    .filter(Boolean).join(" · ");
  if (context) row.append(node("p", context, "meta"));
  if (trace.stopRange) {
    const caption = result === "assumed" ? "规则片段参考位置" : "停止位置";
    row.append(jumpButton(caption + " · 第 " + (trace.stopRange.line + 1) + " 行",
      { kind: "stop", index, id }, trace.stopText));
  } else {
    row.append(node("p", "无可定位的停止位置", "note"));
  }
  if (trace.steps.length) {
    const details = node("details");
    const path = node("div", undefined, "path");
    details.append(node("summary", "执行路径 · " + trace.steps.length + " 步"), path);
    details.addEventListener("toggle", () => {
      if (details.open && !path.childElementCount) {
        list(path, trace.steps, (step, i) => pathStep(step, i, index, id), 24);
      }
    });
    row.append(details);
  }
  return row;
}

function renderTraces() {
  if (!batch?.traces?.length) return;
  const terms = el("filter").value.trim().toLowerCase().split(/\s+/).map(address);
  const kind = el("verdict").value;
  const filtered = [];
  for (const [index, trace] of batch.traces.entries()) {
    const result = verdict(trace);
    if (kind && kind !== result) continue;
    const p = trace.packet;
    // The stop line may be a skipped rule, a comment or an uncertain match.
    // Its literal action and ports are not the query's outcome or endpoints.
    const src = address(p.sourceIp), dst = address(p.destinationIp);
    const text = [src, dst, p.inIface, p.outIface, trace.table, trace.entryChain,
      p.protocol, labels[result], result, trace.summary].join(" ").toLowerCase();
    if (terms.every(term => {
      if (/^#\d+$/.test(term)) return term === "#" + (index + 1);
      if (/^\d+$/.test(term)) return hasPorts(p)
        ? Number(term) === p.sourcePort || Number(term) === p.destinationPort : term === p.protocol;
      if (/^(\d+\.){3}\d+$/.test(term) || term.includes("::") || term.split(":").length === 8)
        return term === src || term === dst;
      if (term === "tcp" || term === "udp") return term === p.protocol;
      if (Object.hasOwn(labels, term.toUpperCase()) || Object.values(labels).includes(term))
        return term === result.toLowerCase() || term === labels[result];
      return text.includes(term);
    })) filtered.push({ trace, index });
  }
  status("filterStatus", filtered.length ? "显示 " + filtered.length + " / " + batch.traces.length + " 项" :
    "没有符合筛选条件的查询");
  list(el("traceList"), filtered, traceRow);
}

el("filter").addEventListener("input", renderTraces);
el("verdict").addEventListener("change", renderTraces);

function showBatch(message) {
  const started = message?.id !== batch?.id;
  batch = message;
  const traces = message?.traces ?? [];
  const busy = !!message?.busy;
  for (const id of ["send", "demo", "import", "advanced"]) el(id).disabled = busy;
  el("traceTitle").textContent = traces.length ? "追踪" : "单包追踪";
  el("traceCount").textContent = busy ? "…" : traces.length || "";
  el("packet").open = !busy && !traces.length;
  el("results").hidden = !traces.length;
  el("traceList").replaceChildren();
  el("filter").value = "";
  el("verdict").value = "";
  if (!message) {
    status("batchMessage", "");
    return;
  }
  if (started) selectTab(el("traceTab"));
  status("batchMessage", message.error || (busy ? "正在追踪…" :
    [message.name, "共 " + traces.length + " 个查询"].filter(Boolean).join(" · ")), message.error);
  if (!traces.length) return;
  const totals = { ACCEPT: 0, DROP: 0, REJECT: 0, assumed: 0, unknown: 0 };
  for (const trace of traces) totals[verdict(trace)]++;
  el("counts").textContent = Object.entries(totals).filter(([, n]) => n)
    .map(([key, n]) => labels[key] + " " + n).join(" · ");
  renderTraces();
}

window.addEventListener("message", ({ data }) => {
  if (!data || !Number.isSafeInteger(data.revision)) return;
  if (data.type === "state") {
    if (data.revision < state.revision) return;
    const changed = data.revision !== state.revision;
    const switched = data.file !== state.file || data.family !== state.family;
    if (data.family !== state.family) resetPacket(data.family === "ipv6");
    state = data;
    el("current").hidden = !data.file;
    el("intro").hidden = !!data.file;
    el("workspace").hidden = !data.file;
    el("advancedTools").hidden = !data.file;
    el("check").disabled = !data.file || !!data.busy;
    el("filename").textContent = data.file || "";
    el("family").textContent = data.family === "ipv6" ? "IPv6" : "IPv4";
    status("stateMessage", data.error || (data.busy ? "正在检查…" : ""), data.error);
    renderIssues();
    if (changed) {
      showBatch(undefined);
      search();
      if (switched || !el("query").value.trim() || el("traceTab").getAttribute("aria-selected") === "true") {
        selectTab(el("issueTab"));
      }
    } else {
      renderHits();
    }
  } else if (data.revision === state.revision && state.file) {
    if (data.type === "hits" && data.query === el("query").value.trim()) {
      matches = data;
      renderHits();
    } else if (data.type === "batch" && (!batch || data.id >= batch.id)) {
      showBatch(data);
    }
  }
});
post("ready");
</script>
</body>
</html>`;
}
