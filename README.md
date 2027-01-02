# Moon-Fwcheck-Playgrounds

**GitHub Releases · v0.13.0**　发布后可选[完整试用包（ZIP）](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.13.0/Moon-Fwcheck-Playgrounds-0.13.0.zip)或[仅安装扩展（VSIX）](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.13.0/Moon-Fwcheck-0.13.0.vsix)。请对照[同版校验清单](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.13.0/SHA256SUMS.txt)核对 SHA-256。若[发布页](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.13.0)尚未开放，可用 [v0.12.0](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.12.0)。

**改完防火墙规则，哪些流量的裁决变了？哪些地址刚刚失去访问权限？** 这里用 MoonBit 社区包把离线抓包、规则比较、策略验证和 VS Code 定位串起来。你可以从合成样例开始，也可以用自己的两版规则和脱敏输入，在本地复验同一份报告。

**第一次使用选 ZIP**。v0.13.0 包内有扩展、[中文上手说明](docs/quickstart.txt)、[三套回放演示](#选一个演示)、[五组 M18 范围样例](#打开范围比较报告)和[四份 M19 报告及核对材料](#紧凑报告和固定连接状态)。已有演示可只升级 VSIX。v0.12.0 不含矩阵选包、定位码交接和直接比较范围。

[比较两版规则](#直接比较两版规则) · [打开范围比较报告](#打开范围比较报告) · [看懂未裁决](#为什么有时无法裁决) · [区分既有违反和新增回归](#区分既有违反和新增回归) · [复核判定依据](#怎样复核判定依据)

**从 iptables 迁移到 nftables？** [P23 源码试用](bridges/migration/)可用两份本地规则核对固定 IPv4 TCP 流量的全部目的端口，区分新增、收回、未变和未知。nftables 侧固定到 `d1db814`。它和 [Windows 只读 MCP 实验](bridges/mcp/README.md)都只随源码提供，不在 VSIX 或试用包中。

## 第一次用，先装 VS Code 扩展

查看示例和已有报告只需要桌面版 VS Code 1.96 或更新版本。**无需打开终端或安装 Python、Node.js、MoonBit。** 分析在本机完成，不发送数据包，也不修改防火墙。

1. 把完整试用包 ZIP 解压到一个文件夹。找到 `moon-fwcheck.vsix`，保留旁边的演示文件夹和 `moon-fwcheck-range`。
2. 打开 VS Code，点左侧「扩展」→ 右上角「…」→「从 VSIX 安装」，选择解压后的 `moon-fwcheck.vsix` 或单独下载的 `Moon-Fwcheck-0.13.0.vsix`。如果出现「重新加载窗口」，点它。
3. 点左侧的 **Moon-Fwcheck 盾牌** →「打开示例」。第 4 行先放行，因此第 5 行的丢弃不会生效。悬停在其中一行可以同时看到两条规则，点侧栏行号即可来回定位。
4. 在侧栏搜索 `192.0.2.10 443`。第 4 行写的是 `192.0.2.0/24`，也会被找到。点「试用数据」看三条查询的结果，第一条由第 4 行放行。想看原因再展开「执行路径」。

有自己的文件时，点「打开规则」选择 `.v4` 或 `.v6`，再点「导入 JSON 追踪」选择[这样的查询数组](bridges/mooncap/fixtures/packets.json)。每批最多 64 项，可以按 IP、端口或裁决筛选。[扩展使用说明](vscode-extension/README.md)。

## 30 秒看懂一次规则删除

**删掉两条 DROP，为什么只有一条查询变了？** 打开[改编自 OpenStack Neutron 的前后两版](bridges/minimal-consumer/cases/)，用「打开规则」和「导入 JSON 追踪」各查一次。第 2 项 UDP 53 从第 6 行丢弃变成第 3 行默认放行。另一条被删的规则早已被第 4 行遮蔽。

[公开案例库](bridges/minimal-consumer/cases/)收录 5 个项目、10 份规则和 36 条查询。另有 Moby 网桥隔离、Kubernetes 服务端口、Flannel 双栈转发和 go-iptables 地址配对。案例在[仓库源码](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/archive/refs/heads/main.zip)里，试用包只附带合成演示和范围比较样例。

## 为什么有时无法裁决

**同一个包，只改入站接口，结果会变吗？** 在盾牌里打开 [Moby 网桥规则](bridges/minimal-consumer/cases/fixtures/moby/internal.v4)，导入[配套查询](bridges/minimal-consumer/cases/fixtures/moby/internal.json)。第 1、5 项的地址、端口、协议、出站接口和入口链完全相同。

| 入站接口 `inIface` | 停止位置 | 原因 |
| --- | --- | --- |
| 第 1 项 `br-on` | 第 7 行 `ACCEPT` | 通过隔离检查，返回 `BRIDGE` 链后匹配同桥放行规则 |
| 第 5 项未填写 | 第 10 行未裁决 | 先进入 `ISOLATE` 链，缺少接口信息，无法判断丢弃条件是否成立 |
| 在副本中给第 5 项补上 `"inIface":"br-off"` | 第 10 行 `DROP` | 入站接口和目的网段条件都匹配 |

执行路径由跳转和返回决定。第 10 行可能先于第 7 行执行。**未裁决时，请先核对停止行缺少的条件。** 如果遇到[连接状态匹配](bridges/minimal-consumer/cases/fixtures/moby/published.v4#L4)，当前模型无法验证该状态，补齐接口也不能据此断言放行或丢弃。

## 直接比较两版规则

安装扩展后，点盾牌 →「比较两版」。依次选择旧版、新版和查询 JSON。可以用 `moon-fwcheck-replay` 里的 `before.v4`、`after.v4`、`packets.json`。筛选「仅路径变化」，展开保留原编号 `#4` 的查询，点「首次分歧」和「停止位置」。两侧都在第 6 行出现分歧，分别在第 6、8 行放行。

每批可比较 1–64 条同一地址族的 TCP 或 UDP 五元组，固定从 `filter/INPUT` 开始。预览会标明未保存的文件，编辑后点刷新重算。缺少链声明而推定的默认放行会单独标出，不计入新增或收回放行。[如何筛选和交换两版](vscode-extension/README.md#直接比较两版规则)。

Windows、Linux 和 macOS 上使用同一套离线 iptables 规则模型。请选两个独立文件，避免用同一文件的不同路径代表两版。扩展不读取或修改本机防火墙，也不解析 macOS PF 或原生 nftables 规则。

**直接比较范围（0.13.0）**　在受信任的 Windows 本机窗口，可用[两份已保存的规则和一行范围查询](vscode-extension/README.md#直接比较范围)生成临时报告。须另备指定摘要的 `moonrun.exe` 和 Moon-Fwcheck 0.5.0 `main.wasm`。两者均未附带，查看已有报告无需这些文件。

**预览仅覆盖本批查询。** 换成 `moon-fwcheck-policy` 里的 SSH 规则，沿用原四条查询，结果全部相同。下一节的范围报告会指出这四条查询漏掉了哪些地址。

## 选一个演示

**建议先看 SSH 权限变化。** 四条样本查询的结果都没变，但整个 `192.0.2.128/25` 网段失去了 SSH 访问权限。

1. 在盾牌侧栏点「打开回放报告」，选择解压目录中的 `moon-fwcheck-policy/policy.json`。
2. 展开第 1 项，找到「收回放行 · 192.0.2.128/25」。点「停止位置」。左侧旧版第 8 行放行，右侧新版第 3 行默认丢弃。

| 你想核对什么 | 解压后的文件夹 | 打开的文件 | 先看这里 |
| --- | --- | --- | --- |
| [改动后哪些地址不再符合要求？](bridges/policy/) | `moon-fwcheck-policy` | `policy.json` | 第 1 项，管理网 SSH 的首个反例 `192.0.2.128` |
| [IPv4 和 IPv6 混在一起，记录顺序还对吗？](docs/replay.md#p8-双栈演示) | `moon-fwcheck-capture` | `capture.json` | 第 2 和第 66 条，分别查看 IPv6 UDP 和 IPv4 TCP |
| [两版都放行，依据变了吗？](docs/replay.md) | `moon-fwcheck-replay` | `replay.json` | 第 4 个包，停止位置从第 6 行移到第 8 行 |

换一套演示时，再点「打开回放报告」，选择对应文件夹**顶层**的清单。展开记录，点「首次分歧」和「停止位置」对照两侧源码。

## 打开范围比较报告

**从 v0.12.0 起支持普通和紧凑范围报告。** 未指定连接状态时，可以复制完整格的代表包，并在双栏中定位规则。[安装扩展](#第一次用先装-vs-code-扩展)后，打开完整试用包中 `moon-fwcheck-range` 文件夹，试下面两组样例。查看报告只需选一个 `report.json`，无需安装生成报告的命令行工具。

**四个样本都没变，整个网段也没变吗？** 在盾牌侧栏点「比较两版」，依次选择 [10-ssh](vscode-extension/test/fixtures/m18/10-ssh/) 中的 `before.v4`、`after.v4` 和 `packets.json`。四条查询全相同。再点「打开范围比较报告」，从刚才的目录选 `report.json`。固定目的地址、协议和两端端口后，每个组合对应一个来源地址。256 个来源中有 255 个收回放行。勾选「动作未变」可看到唯一保留放行的 `192.0.2.10`。这里的新规则与上面缩到 `/25` 的策略演示不同。

**有一个端口收回放行，另一个端口还能通过吗？** 打开 [05-budget-7/report.json](vscode-extension/test/fixtures/m18/05-budget-7/report.json)。在 `filter/FORWARD`，IPv6 UDP 从 `lan0` 转到 `wan0`。目的端口 53 从第 7 行放行变为第 4 行默认丢弃。展开格 2，端口 54 还没开始追踪，7 步总预算就已用完，无法判断是否放行。生成方可提高 `maxTotalSteps` 后重试。勾选「动作未变」可查看端口 52，两版都丢弃。

![Moon-Fwcheck 0.11.0 扩展的范围比较报告，格 1 收回放行，格 2 仍未知](docs/range-report.png)

上图来自扩展 0.11.0。0.11.1 在按钮前列出了具体的代表包。展开格 1，点 **复算代表包并定位**，依次选 `before.v6` 和 `after.v6`，对照左侧第 7 行 `-A` 和右侧第 4 行 `:FORWARD`。格 2 缺少完整追踪，不能复制或定位。格号从 0 开始。

| 手头的 JSON | 在哪里用 |
| --- | --- |
| `packets.json` | 「比较两版」的第 3 步，检查列出的样本 |
| `report.json` | 「打开范围比较报告」，查看已有结果 |
| 「复制代表包」得到的单条查询数组 | 命令行 `compare`，本例另传 `--family ipv6`。不能直接导入「比较两版」 |
| `templates/10-ssh.json` 和 `templates/05-budget-7.json` | 用自己的规则时，修改模板副本，再按[上手说明](docs/quickstart.txt)用支持 M18 的 `compare-range` 生成新报告 |

**外部报告，未复算。** [查看器](vscode-extension/README.md#打开范围比较报告)检查单份 JSON 内的区域覆盖、步数和结论。双栏定位复算代表包，选点时另查所选包，不能证明整个范围的结论或线上可达性。扩展不会打开报告中的 URI。

[11 组样例](vscode-extension/test/fixtures/m18/)的原件摘要已内置。其他报告要定位时，请先向生成方索取[独立交付的绑定摘要](bridges/vscode/README.md#生成和核对绑定摘要)，再选择左右两份原始规则。拿不到摘要仍可查看报告。复制代表包无需摘要。

### 首次新增与收回放行（P16 至 P21）

用扩展 0.13.0 打开整包 `moon-fwcheck-range` 下的 [09-ports-41/report.json](vscode-extension/test/fixtures/m18/09-ports-41/report.json)。32 个组合中新增放行 6 个、收回放行 2 个，其余 24 个动作未变。首次新增在格 3，累计 13 步。首次收回在格 5，累计 20 步。点「查看路径」看两侧怎样到达停止行。

在「来源地址 × 目的端口」中找 `192.0.2.2`。端口 22 对应格 5，放行变为丢弃。端口 24 对应格 7，两侧仍丢弃。点选或用 Tab、方向键和 Enter 打开详情。筛选仅影响详情列表，保留矩阵、原格号和累计值。

**P17 复算所选包**　选 `192.0.2.3` 行的 22 列。格 5 的原始证据来自代表包 `.2:22`。要查 `.3:22`，点「复算所选包并定位」，依次选同目录旧版 `before.v4`、新版 `after.v4`。成功时提示列出所选地址，左侧第 3 行放行，右侧第 2 行默认丢弃。「复制代表包」仍只复制 `.2:22`。详见[两包怎样分别核对](bridges/vscode/README.md#p17-复算矩阵中的所选包)。

**P18 回到报告**　双栏定位后，切回原来的「范围比较 · report.json」标签。在格 5 回看所选包的上次核对结果，点「返回矩阵」，按一次右方向键到 `.3:23`。换点或原件失效后请重新核对。详见[回到同一份报告](bridges/vscode/README.md#p18-回到同一份报告)。

**P19 首次选点前也能继续**　勾选「动作未变」，按 Tab 进入矩阵，右移一次。切到其他标签再回来，焦点留在首行 22 列。方向键只移动焦点，按 Enter 或点击才选包。选过包再操作筛选框，切回仍停在该筛选框。见[键盘走读](bridges/vscode/README.md#p19-先筛选再选包)及[P19 验收记录](docs/compatibility.md#p19-首次选点和筛选焦点)。

**P20 复制复核信息**　完成格 5 所选包的双侧复算后，切回原报告，点「复制所选包复核信息…」。在确认框核对所选 `.3:22`、代表 `.2:22`、旧版第 3 行 ACCEPT 和新版第 2 行默认 DROP。确认地址、端口可分享后点「复制」。纯文本省略本地路径、接口和原文。过期、未复算、未知或固定状态只读时不能复制核验结论。若收起格 5 再切回，可见时焦点留在标题。见[操作与限制](bridges/vscode/README.md#p20-复制复核信息)和[P20 验收记录](docs/compatibility.md#p20-所选包复核信息)。

**P21 让同事复算同一包**　切回格 5，另点「交接所选包定位码…」，确认后只复制一行定位码。同事在自己的 09 报告矩阵上方点「接收所选包定位码…」，手动输入，按顺序选本地旧、新规则。核对预览的所选包和代表包，再点「复算并定位」。外部报告须另取可信绑定摘要。定位码不含路径、规则或结论，无法证明整格。见[交接步骤](bridges/vscode/README.md#p21-交接和接收所选包)和[P21 复跑与限制](docs/p21.md)。

**P22 核对两端原件**　使用第六轮 P21 验收包时，先按[独立摘要与离线回归](docs/p22.md)确认包型。即使裁决相同，接收时也要区分所选 .3 和代表 .2。另有[双人跨机验收空表](docs/p22-handoff.md)。当前已完成本机命令行安装与隔离演练，真人跨机仍待验。

换成 [13 步报告](vscode-extension/test/fixtures/m18/08-ports-13/report.json)，只能确认新增，仍有 24 个组合未知。[12 步报告](vscode-extension/test/fixtures/m18/07-ports-12/report.json)中两个方向都尚未确认。未知不能计为未变。超出 [16 × 16 限制](bridges/vscode/README.md#p16-按方向核对范围报告)或另外两轴变化时，直接看区间与精确计数。

### 紧凑报告和固定连接状态

点「打开范围比较报告」，从完整试用包的 `moon-fwcheck-range/m19` 中选择[四份对照报告](vscode-extension/test/fixtures/m19/)中的任意一份。

- **紧凑报告**　可直接打开 [Moon-Fwcheck v0.3.7 预发布版](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.7)用 `compare-range --format compact-json` 生成的报告。未指定连接状态时，完整格仍可复制代表包和复算定位。绑定摘要须使用紧凑报告原件。
- **固定连接状态**　打开 [related.json](vscode-extension/test/fixtures/m19/related.json) 或[同一查询的紧凑报告](vscode-extension/test/fixtures/m19/related-compact.json)。在 `RELATED` 条件下，TCP 80–81 从放行变为丢弃。[省略状态](vscode-extension/test/fixtures/m19/missing.json)后，这个例子只能得到未知。[budget.json](vscode-extension/test/fixtures/m19/budget.json) 保留了状态，但 5 步预算不足以完成右侧追踪，结果仍未知。带状态的报告可查看已有路径，不能复制代表包或复算定位。复查时将 `model.ctstate` 原值传给 `--ctstate`。本例按[上游 M19 示例](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/22f268a1a9c86242fde2bf9df34ba166f8835980/docs/m19.md#回放差异)用生成报告的同版 CLI 分别对两份规则执行 `trace --ctstate RELATED`。

**离线复算这四份样例（v0.13.0 整包或源码）**　[核对说明](vscode-extension/test/fixtures/m19/README.md#离线核对)和三份 UFW 输入与报告放在一起。进入该目录，准备 Python 3.10+、`moonrun`、可信 M19 构建和独立取得的摘要，运行 `python -I verify.py --cli PATH_TO_MAIN_WASM --sha256 TRUSTED_SHA256`。核对通过退出 `0`。v0.12.0 ZIP 只附四份报告。

## 区分既有违反和新增回归

打开整包里的 `moon-fwcheck-policy/policy.json`，展开第 1 项。「新增回归」是旧版符合、新版违反的地址。点「代表包 · 新版首个反例」定位两侧的停止行。沿着下方的「旧版」和「新版」步骤核对这一个地址的执行路径。

想在同一项要求下看到三类来源，按[三类来源演示](bridges/policy/README.md#同一项要求的三类来源)在本地生成报告，打开 `_build/p13-origins-demo/regressions.json`。这个演示需单独生成，保留清单旁的所有文件。

| 新版违反的来源 | SSH 样例中的地址 | 如何理解 |
| --- | --- | --- |
| 新增回归 | `192.0.2.2/31` | 旧版放行。点「回归代表包」看旧版第 4 行放行、新版第 2 行默认丢弃 |
| 既有违反 | `192.0.2.0/32` | 点「新版首个反例」看两版都在第 2 行默认丢弃 |
| 无法归因 | `192.0.2.1/32` | 旧版需要入站接口信息，无法确认之前是否放行 |

三类地址合计仍是 **1 项要求违反**。新版未裁决的地址另列。`policy.json` 按新版结果选出代表包，并对照它在两版中的路径。要看独立的「回归代表包」，需打开包含对应回放证据的 `regressions.json`。

**新增回归一定意味着失去放行吗？** 取决于要求。规则从 `DROP` 改为 `REJECT` 时，精确要求 `DROP` 会出现回归，要求 `NO_ACCEPT` 仍然符合。两版都拒绝流量。

**扩展 0.13.0** 在两种报告里单列新增放行、收回放行和拒绝方式变化。用[两个地址的 SSH 对照](bridges/policy/README.md#按网段核对放行变化)查看 `.0` 改为 REJECT、`.1` 新增放行的区别。未裁决或依赖推定默认放行的地址单列。

## 怎样复核判定依据

先看入口链、报文条件和停止行，再看查询覆盖了哪些地址。单包追踪解释这一次执行，策略报告按给定要求检查整个来源范围。两者都无法单独证明线上服务是否中断。

- **公开回归。** [首批 36 条查询](bridges/minimal-consumer/cases/catalog.json)中，32 条有确定裁决，1 条缺入站接口，3 条涉及未建模的连接状态。[给第 5 项补上 `br-off`](#为什么有时无法裁决)是额外对照，不计入 36 条。查询与预期由本项目编写。
- **历史跨平台复现。** [v0.11.1 提交 `9132a95` 的 23 项验收](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52647442463)全部通过，含 Wasm、JS、VS Code 定位和另一台机器上的离线复验。
- **真实内核对照。** [WSL2 隔离实测](docs/kernel/)覆盖原 36 项中的 28 项，INPUT、FORWARD 各 14 项。裁决、规则或默认策略类型和停止行均一致。缺接口、依赖连接状态或直接查子链的 8 项保留排除原因。另测 1 条补接口查询和 4 条 SSH 放行变化查询。在本仓根目录用 `python scripts/check_kernel.py` 离线复核计数。
- **外部评测边界。** [主仓的内核对照](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/647faa3f88667149d45aecb4e528a66965894641/docs/baseline.md)另用 4 份样例检查了 13 条 `INPUT` 查询。[外部留出集](docs/holdout.md)尚未封存，不能用上述回归结果估算生产准确率。

## 项目与复验

本仓是 [Moon-Fwcheck](https://github.com/Dieci-Faust/Moon-Fwcheck) 的下游实验仓。七个独立模块分别从 Mooncakes 引入依赖，主仓保持零第三方依赖。可以[自行构建 VSIX](bridges/vscode/README.md#在仓库根目录构建)，也可以用下面的命令复验报告。

[跨机评审](docs/review.md) · [路线图与下一步](ROADMAP.md) · [开发交接](agent.md) · [兼容性实测](docs/compatibility.md) · [开发日志](docs/development-log.md)

### 在本地生成和复验

安装 [MoonBit](https://www.moonbitlang.com/download/)、Python 3.10+ 和 Node.js 24.5+。本版源码中的策略、编辑器和最小调用方需要 Mooncakes 上的主包 0.5.0。复验旧组合请使用 v0.12.0 标签。首次运行要能访问 Mooncakes 和 [v0.3.0 CLI 发布附件](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0)。先用 `moon -C bridges/mooncap update` 刷新索引，再任选一组命令。每组第二条都使用本地依赖和缓存的 CLI。

**回放新增回归**　下面的[标准四地址演示](bridges/policy/README.md#首个反例和新增回归)使用无接口条件的旧规则。运行后打开 `_build/regressions/regressions.json`，查看第 1 项。

```sh
python scripts/regressions.py
python scripts/regressions.py --offline --verify _build/regressions
```

两条命令都**预期退出 4**。点「新版首个反例」看 `192.0.2.0`，两版都在第 2 行丢弃。点「回归代表包」（v0.6.1 中为「新增回归」）看 `192.0.2.2`，旧版第 3 行放行，新版第 2 行丢弃。它是回归范围 `192.0.2.2/31` 中数值最小的源地址。这份演示在本地生成。

**交给另一台机器复核**　[变更评审](docs/review.md)使用评审者提供的检查程序、旧规则和要求。以下命令运行内置四地址演示，均**预期退出 4**。若目录中已有旧版记录，请先看[如何复验旧记录](docs/review.md#复验旧记录)。

```sh
python scripts/review.py
python scripts/review.py --offline --verify _build/review
```

控制台只输出统计。`complete=true` 表示证据完整。唯一的要求同时包含既有违反和新增回归，`existingViolationChecks`、`regressedChecks` 各为 1。交接时用 `review.json` 的 SHA-256 [核对独立重建](docs/review.md#交给另一台机器)。要在 VS Code 查看具体地址与规则，打开同目录的 `regressions.json`。

**验证策略要求**　以四包回放的新版规则为起点，再把 SSH 允许来源从 `192.0.2.0/24` 缩至 `/25`。管理网样本来自 `.10`，这次修改没有改变四个样本的裁决或路径。独立声明要求整个 `/24` 放行，验证发现 `192.0.2.128/25` 失去权限。反例 `.128` 在第 8 行分歧，旧版放行，新版走到第 3 行的默认丢弃。

```sh
python scripts/policy.py
python scripts/policy.py --offline --verify _build/policy
```

两条命令都**预期退出 4**，报告在 `_build/policy/policy.json`。3 项要求中 2 项符合、1 项违反。复验成功会保留这项违反。新版全部符合返回 `0`，无违反但有未裁决返回 `3`。即使违反早已存在，新版仍返回 `4`。要区分已有问题和新增回归，见[四地址示例](bridges/policy/README.md#首个反例和新增回归)及[退出码说明](bridges/policy/README.md#退出码)。

**回放双栈抓包**　合成的 66 条 Ethernet II 记录分成三批。打开 `_build/capture/capture.json`，应有 33 个裁决变化、17 个路径变化、16 个相同、0 个未裁决。第 2 条从放行变为丢弃，第 66 条的放行依据改变。

```sh
python scripts/replay.py --demo-capture
python scripts/replay.py --offline --verify _build/capture
```

**回放四个包**　打开 `_build/replay/replay.json`，找到 2 个裁决变化、1 个路径变化和 1 个相同。第 4 个包正是双栈演示中第 66 条所示的管理网 SSH 场景。

```sh
python scripts/replay.py
python scripts/replay.py --offline --verify _build/replay
```

`replay.py` 返回 `0` 只说明报告已生成或复验成功，仍可能有裁决变化或未裁决的记录。以上演示再次运行会核对已有文件。使用自己的输入时请用 `--out` 指向新目录。

## 换成自己的输入

### 评审候选规则

使用 `--candidate` 或 `--candidate-commit` 时，**生成和复验都必须传入 `--baseline`**。基线目录由评审者提供，包含旧规则 `before.v4` 和独立要求 `requirements.json`。漏传基线或传入空值会返回 `2` 和 `error="input"`，保留已有报告。

**同一份 SSH 候选，为什么可以得到两个结论？** 下面两组命令都使用 `bridges/policy/fixtures/after.v4`，分别选择两套旧规则和独立要求。先按[本地准备步骤](#在本地生成和复验)安装工具。每组生成和复验使用同一目录，若目录已存在，请为该组另选新目录。

先检查四地址基线，两条命令都应返回 `0`。

```sh
python scripts/review.py --baseline bridges/policy/fixtures/four --candidate bridges/policy/fixtures/after.v4 --out _build/ssh-30
python scripts/review.py --baseline bridges/policy/fixtures/four --candidate bridges/policy/fixtures/after.v4 --offline --verify _build/ssh-30
```

再检查管理网基线，两条命令都应返回 `4`。

```sh
python scripts/review.py --baseline bridges/policy/fixtures --candidate bridges/policy/fixtures/after.v4 --out _build/ssh-24
python scripts/review.py --baseline bridges/policy/fixtures --candidate bridges/policy/fixtures/after.v4 --offline --verify _build/ssh-24
```

| 同一份新规则使用的基线 | 实际核对的要求 | 结果 |
| --- | --- | --- |
| [管理网](bridges/policy/fixtures/) | 共 3 项，含整个 `192.0.2.0/24` 的 SSH 放行要求 | `4`，其中 `192.0.2.128/25` 失去 SSH 权限 |
| [四地址](bridges/policy/fixtures/four/) | 仅要求 `192.0.2.0/30` 能访问 TCP 22 | `0`，这 4 个地址全部符合 |

`/30` 只覆盖 `.0` 到 `.3`，没有检查 `.128` 到 `.255`。退出 `0` 只表示所选要求全部符合。复验时返回 `4` 表示证据一致，新版仍有确定违反。也可[从指定 Git 提交读取一份规则](docs/review.md#从-git-提交读取)。

### 其他输入

- **[两版规则和离线抓包](docs/replay.md#使用自己的输入)**　经典 PCAP 或单节 PCAPNG，1–256 条、最多 1 MiB。支持 RAW 或 Ethernet II 下未分片的 IPv4/IPv6 TCP、UDP。遇到损坏或不支持的记录会整份拒绝。复验默认使用保存的快照与查询，加 `--pcap FILE` 可逐条核对五元组，无法据此证明两个文件字节相同。
- **[两版规则和独立要求](bridges/policy/README.md#自定义要求)**　每次 1–16 项，限 IPv4 TCP、`filter/INPUT`，每项固定目的地址、源端口和目的端口，源地址可用 CIDR。已有 `policy.json` 时可[从原包生成新增回归回放](bridges/policy/README.md#从已有报告生成新增回归回放)。扩展复算地址集合和所选包的路径，完整范围复验请对相应生成器使用 `--verify 报告目录`。
- **分享前**　仅使用获授权、已脱敏的输入。报告保留规则和地址。回放只解释给定查询，范围验证只覆盖声明的条件，两者都不能证明真实服务可达。

## 社区包怎样协作

[![Mooncakes integrations](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml/badge.svg?branch=main)](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml)

下表三个模块的 0.2.0 版依赖 `Dieci-Faust/moon_fwcheck@0.5.0`，均支持 Wasm 和 JS。IPSet、MoonCap、SARIF、Moon-Nftcheck 四项独立实验仍依赖主包 0.3.0。回放和策略验证沿用已核对摘要的 v0.3.0 CLI。

**在自己的 MoonBit 项目中使用**　对应版本在 Mooncakes 上架后，选择一条命令，再用 `moon tree --json` 核对版本和来源 `registry`。见[独立验收步骤](docs/mooncakes.md)和[旧版 0.1.0 安装记录](docs/compatibility.md#mooncakes-下游导入)。

| 用途 | 安装命令 | 调用示例 |
| --- | --- | --- |
| [按来源网段计算回归和放行变化](https://mooncakes.io/docs/Dieci-Faust/fwcheck_policy) | `moon add Dieci-Faust/fwcheck_policy@0.2.0` | [导入 /engine](bridges/policy/MOONCAKES.md) |
| [查询规则并定位到编辑器坐标](https://mooncakes.io/docs/Dieci-Faust/fwcheck_vscode) | `moon add Dieci-Faust/fwcheck_vscode@0.2.0` | [导入 /engine](bridges/vscode/MOONCAKES.md) |
| [把示例规则的诊断和追踪转为 SARIF](https://mooncakes.io/docs/Dieci-Faust/fwcheck_consumer) | `moon add Dieci-Faust/fwcheck_consumer@0.2.0` | [导入 /example](bridges/minimal-consumer/MOONCAKES.md) |

**在本仓运行实验**　从仓库根目录执行以下命令。

| 独立实验 | 负责什么 | 复现命令 |
| --- | --- | --- |
| [P1 最小调用方](bridges/minimal-consumer/) | 只导入主仓根包，解释第 5 行为何被第 4 行遮蔽 | `python scripts/check_consumer.py` |
| [P1 公开案例](bridges/minimal-consumer/cases/) | 在 Wasm 和 JS 逐条比对裁决、声明的默认策略、未裁决原因与停止行 | `python scripts/check_cases.py` |
| [P2 IPSet](bridges/ipset/) | `tc-adventureking/ipset@0.3.4` 归并地址清单。12 项变 6 项，40 个样例裁决一致，另有跨规则归并改变裁决的反例 | `python scripts/check_consumer.py ipset` |
| [P3 MoonCap](bridges/mooncap/) | `usagi-star/mooncap@0.1.0` 解码离线记录，保留方向、顺序和重复项 | `python scripts/check_consumer.py mooncap` |
| [P4 SARIF 汇流](bridges/sarif/) | MoonBit 合并完整 run，`bobzhang/jsonschema@0.1.7` 校验结构，再与原件逐字段对照，检出丢失的路径 | `python scripts/check_consumer.py sarif` |
| [P5/P12/P15 VS Code](bridges/vscode/) | 双版预览对照 CLI，定位首次分歧、停止位置及解析错误，完整选中 `BAD🌙`。核对 11 份范围比较报告。构建扩展需 npm | `python scripts/check_consumer.py vscode` |
| [P7/P9/P10/P13/P14 策略验证](bridges/policy/) | 用 IPSet 计算回归并选包，按要求区分违反来源、放行和拒绝方式变化 | `python scripts/check_consumer.py policy` |
| [Moon-Nftcheck 联合回放](bridges/nftcheck/) | 用 `Dieci-Faust/moon_nftcheck@0.1.0` 追踪 nftables 单链、多链和同优先级链，与 iptables INPUT 逐包对照 | `python scripts/check_consumer.py nftcheck` |

**为什么 HTTPS 在入口链放行后仍被丢弃？** 运行 `moon -C bridges/nftcheck run . --target wasm`，查看 `multichain.nft` 的第 2 条查询。iptables 在第 6 行放行。nft 在第 11 行放行后继续到另一张表，被第 3 行的默认策略丢弃。[用自己的文件或 MoonCap 管道复现](bridges/nftcheck/README.md#用自己的文件)。这项离线实验随源码提供，v0.13.0 扩展仍只处理 iptables。

只想运行 MoonBit 示例，可执行 `moon -C bridges/minimal-consumer run . --target wasm` 或替换为上表其他模块的目录。另有可读标准输入的 [地址归并](bridges/ipset/README.md#用自己的清单)、[查询转换](bridges/mooncap/README.md#复用离线转换器)和 [SARIF 合并与核对](bridges/sarif/README.md#合并与核对)命令。

[三平台 CI](.github/workflows/minimal-consumer.yml) 与跨机复验统一使用 [MoonBit 1.0.0-rc3](.github/actions/review-tools/install_moonbit.py)。CI 检查七个模块的 Wasm 和 JS 输出，并运行 P6–P9 端到端验收。离线复核内核计数，并用打包后的 VSIX 打开 11 组策略与回归报告，核对违反来源与放行变化。每个平台都安装当前 VSIX，检查空窗口和已有工程里的实际选区、文件变化和刷新行为。主分支另用两台固定工具版本的 Ubuntu 机器重建 P10 评审，并实际下载四份产物，用下载的扩展复核演示。测试通过表示示例结果与预期一致，包含上面刻意保留的策略违反。完整命令见[接手说明](agent.md)。

## 后续工作与反馈

- [独立评测初筛](docs/holdout.md)合并主仓 M10、本仓公开样例、[Moon-Nftcheck 回放](bridges/nftcheck/)和 [Moon-Netpol 联合示例](https://github.com/Dieci-Faust/Moon-Netpol/tree/5c3ea66a9b2b76036e780f4f5cb64b3497c07e6d/examples/playgrounds)的已见规则。公开案例的查询和预期由本仓编写，只作回归测试。外部候选需另行复核与封存。
- [体验维护 #2](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/issues/2) 关注首次试用。欢迎记录安装、定位、[切换评审基线](#评审候选规则)和离线复验时第一次卡住的步骤、耗时和需要的提示。请只分享脱敏记录，勿上传真实规则、抓包、完整报告或本机路径。
- [P11 公共拓展包 #1](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/issues/1) 等待第二个独立维护的调用方，届时再评估提取 MoonBit 公共包的收益。

[历史回放 CLI v0.3.0](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0) · [Mooncakes 接口](https://mooncakes.io/docs/Dieci-Faust/moon_fwcheck) · [在线工作台](https://dieci-faust.github.io/Moon-Fwcheck/)

## 许可证

Playgrounds 和 VS Code 扩展采用 [MIT 许可证](LICENSE)。上游组件及另附许可的样例和规范文件保留各自的许可证。

> 如果哪天我们碰面，你觉得这个项目帮上了忙，可以请我喝杯奶茶。
