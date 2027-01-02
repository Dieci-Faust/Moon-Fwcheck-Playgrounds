# 下游兼容性记录

2026-12-26 · 基线为 [`Dieci-Faust/moon_fwcheck@0.3.0`](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0)。当时 P1 仅依赖此版。[三个模块的本地候选](mooncakes.md)改用主包 0.5.0。下面列出的其他包用于独立试验。

## P23 迁移审核

**2027-01-02 UTC · R15.5。** 两个 Git 模式及 0.4.0、0.5.0 本地归档各在 Windows 的 Wasm 和 JS 上重跑，20 份报告与 22 项拒绝保持一致。仍归档 `d1db814` 的 nftables 输入，不代表已与新版 Nftcheck 配对。

**2027-01-02 UTC · 第十四轮。** Windows 本机以[指定摘要的候选包](../bridges/migration/README.md#使用本地候选包)、固定基线和工作树候选构建 Wasm、JS。六份程序的 20 份报告与 22 项拒绝逐例核对，标准输出和退出码一致。ZIP 路径不需要 fw 仓库，仍核对 nft 的传递依赖与固定提交。只做本地演练，未验证注册表。CI 配置只增加来源检查，完整跨仓复验另跑。

**2027-01-02 UTC · 第十三轮。** Windows 本机沿用第十一轮工具链[复跑两种查询](../bridges/migration/README.md#对照主仓的强类型查询)。默认仍归档 `5467c55`，候选在 `3551897` 上覆入三份主仓源码，nft 均用 `d1db814`。两版 Wasm 和 JS 各 9 项通过。与 `4ba172b` 原程序逐字节核对，六份 release 构建的 20 份报告和 22 次拒绝均保持标准输出及退出码，同一后端的错误流也一致。每端逐点核对 1,310,720 个端口。文件入口另验 32 次，固定 M10 公开清单 28 项通过。摘要及反例见本机 `_build/r13-20270102/p23/handoff.md`。未验 POSIX 或远端 CI。

2027-01-02 UTC · Windows 本机，Moon 和 moonrun 0.1.20261218，moonc v1.0.0-rc3+59b6157b9，Python 3.12.6，Node 26.13.0。[复跑和限制](../bridges/migration/) · [脚本](../scripts/p23.py)。证据在 `_build/p23-20270102/`。

- `review/` 的模块图和双端包图确认只解析本地三模块。两个开发归档分别为主仓 `5467c55` 和 Moon-Nftcheck `d1db814`。nft 的传递依赖也解析到前者。Wasm、JS 调试和发布各 8 项 MoonBit 测试通过。
- `check2.txt` 对照双端发布构建。20 份报告的原始输出及退出码双端一致，按手写条件逐端口检查 1,310,720 点，覆盖区间、动作、nft 来源及行列、分类总数和两方向首证。每端 22 项错误均退出 2，标准输出为空。两文件各 262,144 字节通过，再加一字节拒绝。nft 8,192 段和 8,388,608 次检查边界通过，各加一拒绝。旧侧单独增加切点可使交集达到 8,194 段。
- `cli/` 分别留存默认、两格、总六步、非法预算和错误规则的入口结果。两格和六步时均已证实 22 新增，8001 仍未知。未运行远端 CI、其他系统或真实网络验证。稳定依赖及发布保持原样。
- `acceptance/` 复跑上述 20 例时额外逐份核对自比总步数和交集的全部起点。同动作相邻区间也保留各自切点。另验证错误步数、合并区间及清理失败的处置。

## P22 原件兼容与隔离演练

2027-01-01 UTC · Windows 11 x64，VS Code CLI 1.151.1，moonc 1.0.0-rc3+59b6157b9，Python 3.12.6，Node 24.24.0、26.13.0，npm 11.20.0。[独立摘要与复跑](p22.md) · [双人跨机空表](p22-handoff.md)。下表相对本仓 `_build/p22-aa4850b/`。未改扩展或发布版本。

| 证据范围 | 实测与限制 |
| --- | --- |
| 不可改原件 | accepted 与 GitHub 18394106595 两套 ZIP、目录、VSIX、入包清单在运行前后相符。各 81 个文件、80 条摘要和 22 个扩展成员。抽换另一 ZIP、追加字节、交换清单、交换 VSIX、一起交换两者、改规则换行、给报告追加 LF、加未列文件，每套 8 次均拒绝，见 `reject-6omewc41/summary.json`。 |
| 实际安装 | `receipt-69ww8luk/{accepted,github}/` 各用独立配置及扩展目录，以 VS Code 自带 CLI 在 Node 模式安装、列举 `dieci-faust.moon-fwcheck@0.12.0`，核对 17 个实际 dist 文件。见 `cli.log` 和 `installed.json`。两次安装均有 `url.parse()` 弃用警告。没有启动图形窗口、激活界面或碰真实剪贴板。 |
| 旧接收链 | 两包分别用 Node 26 的 `clean26.log`、Node 24 的 `node24-retry.log`。检查包内与独立三演示、可信源码、P17–21、M18、M19 及四地址评审。原 `clean24.log` 虽命名为 24，Windows 子进程实际为 26，保留但不计入 24。重跑先在父进程切换 PATH，断言 24.24.0。 |
| 同机模拟 | `pair-ghgu1pfs/`（Node 26）、`pair-_hv92nbx/`（Node 24）分别冻结相同端点脚本，每版本双向共四个端点进程。每方向 07–09 各复算 6、8、32，拒绝 26、24、0 个未知。另有一个外部绑定正控。两版本、两个方向的 47 行码文件 SHA-256 均为 `1ac17ad0047db6685d4c3309895502ccae41f69a0c6468c540a6e4f317fdb51a`。首轮 `pair-il2qxr4i/` 和开发中间件留档，`pair-bfbkhjl4/` 两方向运行间增加了同轨迹错序检查，最终两版均另起目录重跑。 |
| 主仓第六轮与试验件 | `cli-10ea34y0/` 只用第六轮。`cli-8og802x9/` 和 `cli-qy8ifoun/` 分别加测启动交接 `triple-dryrun` 的只读视图和 `callback-dryrun` 的同步回调。另用 `paired-01` 归档、`m21-ready.md` 指定的 `pair-02/candidate` 再测，见 `cli-qo_44svg/`。各自 `summary.json` 记录 Native、Wasm 摘要、32 组命令、输入摘要、stdout、stderr 和退出码。每组均匹配。仅指上述归档构建。候选的根接口增量仍待主仓裁决，本仓不作性能或合入判断。 |
| 独立新副本 | `src/` 重建七模块，每后端 158 项。12 组双版预览、32 包与 64 条路径、11 份 M18、36 条公开查询、P6–9 和 P13/P14 通过。P10 四地址离线生成、复验均完整且按预期退出 4。Node 24、26 各通过 152 项，零跳过，零 TODO。M19 材料、核验器及打包测试分别 4、5、16 项，M19 独立复算四报告和双侧追踪相符。重建 VSIX 与整包 ZIP 和 accepted 字节一致。策略演示与策略模块日志初次同名，新建时停止，保留 `compat-early-stop.log`，改用 `demo-policy.log` 续跑。 |

**两种原件的差异。** 外层仅 VSIX 和入包清单不同。两个生成模块各有 22 处指数前导零差异。按原字节分别验证、加载、运行。09 原件改 LF 后两种分区均可生成相同报告。`BAD` 在旧侧或新侧均位于第 3 行第 33 列，新侧另有 `!-s` 时第 18 列的分隔符诊断在左侧错误之后。CRLF 与 LF 不改变这些诊断，接收仍须按原件字节校验。

**隔离桩与独立只读复核。** 09 格 5 的 13 与 9 都是左第 3 行 `-A`、右第 2 行 `:INPUT`，但只有 13 的所选来源是 .3，代表始终是 .2。整条换成另一条合法码会预览 .2，按约定取消。只改行号会在预览前失败。07 和 08 共同已判点串码、错序后重算码、格 7 同轨迹错序、缺绑定、旧授权、迟到回执、确认时更换三份文件之一均无新成功结果。按复核意见将 Worker 请求计数提前到调用前，覆盖两次取消选择文件、实际恢复回执及外部正控双端对照。

**已知体验问题。** 预览确认时模拟编辑或保存无关文件，两包均只结束任务，无成功消息、警告或选区。停止编辑、重试可以复算。05 格 1 的 UDP 53 左第 7 行 ACCEPT、右第 4 行默认 DROP，通知中所选 `2001:db8:1:0:0:0:0:10` 和代表 `2001:db8:1::10` 数值相同。本轮仅记录原件行为，未放宽绑定、路径复核或硬链接保护。

**模拟问答和真实待验。** 一位只读子智能体看过项目材料后，提出「只有定位码，64 位摘要从哪取」和「同格同结果，.2 能当 .3 吗」。根据提示文字，它能说明要取消、独立取得绑定、核对所选与代表。此为文字走读，未做盲测或 Computer Use。图形宿主空窗口／已有工程、真人安装到手选全过程、键盘焦点、原生确认框、隔离剪贴板、非 Windows 和双人跨机均待验。独立真人反馈数为 0，见[逐项空表](p22-handoff.md#出现差异时)。

## P21 交接与接收

**2027-01-01（UTC） · 总验收。** 当前只用 [`accepted/` 的候选与独立摘要](p21.md#本机候选)。以下早期 `final/` 记录按原件保留。两包的 VSIX 仅宿主 `range.js` 有变化。该修复覆盖等待选格、末次报告检查时的取消，以及系统已开始写入剪贴板时的提示。制包和接收的共用检查另补同组混入跳过项、成功 TODO 和失败 TODO 的拒绝用例。

- 七个模块 Wasm、JS 各 158 项。Node 24.24.0、26.13.0 各 152 项，零跳过、零 TODO。M19 材料、核验器和打包反例分别通过 4、5、16 项。两版 Node 均从无 `dist` 和 `node_modules` 的独立副本接收，见 `_build/p21-e1e2c6d/accepted/clean24.log` 和 `clean.log`。
- 重打 ZIP 一致。替换旧组件、包标识和成员后，120 次预期拒绝与 3 项正控通过，见 `_build/p21-e1e2c6d/run-d7f8760a/summary.json`。单独解包复跑宿主和页面脚本 83 项通过，见 `_build/p21-review/accepted-check/independent.tap`。
- 独立重编后的宿主与包内字节相同。定向测试 42 项及额外 11 项通过。换回 `final/` 旧宿主，新增取消测试四项全部失败，见 `_build/r6pg-flow-accept-36a2e6c7/`。主仓 M25.2 从包内原件及查询模板复核 07–09，两个模式各有 46 个已判点与 50 个未知点。
- 本次使用模拟宿主和剪贴板。旧包的实际安装和焦点实验记录不能代替新包的真人或跨平台验收。接收时无关文档的编辑或保存也可能导致取消。同一 IPv6 地址在复核信息中可能用两种缩写显示。

### 早期候选与宿主记录

2027-01-01（UTC） · Windows x64、VS Code 1.151.1、MoonBit 1.0.0-rc3+59b6157b9、Node 26.13.0 和 24.24.0、npm 11.20.0、Python 3.12.6。基线、定位码定义、候选原始摘要及复跑命令见[专项交接](p21.md)。下面的 `V` 指本机 `_build/p21-e1e2c6d/final/`。另保留初次构建、复审失败及后续重跑证据。

### 复算与发行物检查

| 层次 | 本机实测 |
| --- | --- |
| 源码 | 以工作树文件实际字节建立新副本。七模块 Wasm、JS 各 158 项，编辑器各 70 项。单独运行 `moon fmt`、`moon fmt --check` 和 `moon info --target all`，与第五轮重新生成的接口相比只新增 `range_point_preview`。旧工作区有一份缺少 P17 接口的忽略文件，未用它作基准。见 `_build/p21-e1e2c6d/mbti-diff.txt`。 |
| 原检查链 | Node 24、26 各 148/148。12 组 CLI 预览、09 的 32 次实际查询和 64 条路径及坐标通过。M18 11 份、M19 四份、36 条公开查询、P6–P9 与 P13/P14 通过。P10 仅离线生成及复核四地址示例，两次退出 4，证据完整。Python M19 材料、核验器和打包反例通过 4、5、15 项。 |
| 三档逐点 | 07、08、09 共 96 点。分别 6、8、32 个点可复制两行、交接、独立输入定位码并从原件重新复算。另 26、24、0 个未知点连同有效格式的校验值也不能复算。未指定状态的紧凑报告和 IPv6 沿用原字节要求，固定状态只读。 |
| 独立复审 | 未参与实现的复审者用自行构造的定位码、真实文件、编译后的宿主与页面脚本核对接收。42/42 通过，最终 VSIX 解包后重跑仍全部通过。覆盖同格两包实际路径不一致、缺可信绑定、错误回执、阶段性换点、迟到编辑、取消、过期及三档全点。见 `_build/p21-review/final/independent.tap`。 |
| 归档与接收 | 两份接收副本均无 `dist` 和 `node_modules`，Node 24、26 分别通过。ZIP、目录和重打结果一致。81 个文件、80 项内部摘要、22 个 VSIX 成员通过。M19 四报告退出 4/4/3/3，双侧追踪 0/0。见 `V/clean.log`、`V/clean24.log`、`V/doc-receive.log`。 |
| 旧件混搭 | P20 分别换入 `range.js`、`rangeTrust.js`、`rangeView.js`、`worker.mjs`、`engine.mjs`。合计 16 个单件替换（含焦点修复前的页面）、5 种身份异常、3 种成员异常和 6 份完整旧 VSIX。每种均在生成目录、生成 ZIP、用原摘要接收、重写内部清单并重新计算 VSIX 摘要后接收四处拒绝。3 个正控与 120 次拒绝全部相符。见 `_build/p21-e1e2c6d/run-42a1405c/summary.json`。 |

**复审修复。** 最后一次报告读取和脏别名扫描之间的文件替换可能早于通知。加上三份文件的末次元数据核对，并让规则监听覆盖整个末检。复审者又在最后一个异步元数据读取返回前写入规则并发通知，修复后左右两种写入均无选区、无成功提示。用户在文档加载期间切走时也不再把双栏抢回来。见 `_build/p21-review/first/report.tap`、`fifth/extra.tap`、`sixth/report.tap`。发送确认标题补入来源和端口，正文保持与复制内容逐字相同。

**首次打包失败。** P20 测试用 `aaaa` 子串查找泄漏的临时令牌，碰巧匹配了随机页面标识。见 `_build/p21-e1e2c6d/source-directory.log`。改为直接核对消息前后导航状态，另建 `_build/p21-e1e2c6d/verified/` 生成第一份可用候选。该目录保留为焦点修复前的对照。

**重建后短暂失焦。** 481 像素两次出现筛选框回到 BODY，一次发生在首次勾选后，一次在已有选点和入口 14 时。保存的选点和唯一入口都正确。见 `verified/ui-481-1104f2`、`verified/ui-481-1fce60`。在页面桩模拟初次聚焦后焦点丢失，先复现失败，再补一次启动期恢复。若 200 毫秒后文档仍有焦点、当前落在 BODY、原控件仍可见且没有进一步操作，才重试一次。键鼠操作、滚动、切走、其他控件获得焦点均取消补焦。见 `_build/p21-e1e2c6d/focus-red.log` 和 `focus-green.log`。不持续监控或强制夺取焦点。

### 实际宿主与模拟走读

| 类型 | 做了什么 |
| --- | --- |
| 实际安装 | 原始 VSIX 在独立扩展目录安装，空窗口、已有工程均通过。核对发现的包与构建文件、旧入口、双栏、过期及脏硬链接。见 `V/source-host.log`。该测试没有操作 P21 原生输入或确认框。 |
| 实际宿主内的合成操作 | 先核候选摘要，再只对隔离解包副本加观察脚本，文件选择、输入、确认及剪贴板均用桩。220 和 481 CSS 像素各经历 11 次后续加载，含另开接收报告。两行复制、交接、接收均先取消再确认。前两种取消零写入，确认各写一次并逐字匹配预览。取消接收无选点、无回执，确认后重选格 5 行 3 列 1。实际选区为旧第 3 行 `-A`、新第 2 行 `:INPUT`。复核返回、唯一入口 13 → 14、筛选、可见折叠标题及隐藏项。见 `V/ui-220-572015/host.log`、`V/ui-481-0ba7ff/host.log`。 |
| 失焦复验 | 另在 481 像素独立解包最终 VSIX，合成事件主动把焦点从筛选框移到 BODY。三次都记录到文档仍有焦点，随后恢复到原 `sameVerdict` 筛选框，交接、接收、折叠均通过。见 `V/forced-481-48ef21/host.log`。尚未确定首次失焦的宿主内部原因，失焦超过补焦时限或窗口不再聚焦时不保证自动恢复。 |
| Computer Use | 修复前后各用独立的 481 像素配置，目视核对所选、代表、交接按钮、新报告中的接收按钮和接收后的结果。尝试点击「返回矩阵」和按 Tab，观察记录未确认桌面事件送达。实际流程由合成事件完成。 |
| 无头 Chrome | 复审者用最终包的 worker 页面和模拟 VS Code API，220、481 两种宽度 × 12–16 五档字号，10 组交接和 640 次可见性及唯一 Tab 检查通过。另核 41 种错误状态、三档 96 点和 28 项补焦及防抢焦。初次探针反向遍历终点误写为 31，修正为 0 后重跑。见 `_build/p21-review/final/chrome.log`。 |
| 模拟新手 | 独立上下文先问同格如何区分、分享什么、哪里输入、怎样知道是本地复算。读过实际界面和宿主预览文字后，能说出 `.3` 与 `.2`、左 ACCEPT 3 与右默认 DROP 2、仅定位与复算成功的区别。追问报告选错或换序何时提示，补入[预览前的错误处理](../bridges/vscode/README.md#p21-交接和接收所选包)。能说明如何核对和何时取消。 |

**未验项。** 无真人从安装到手选文件、输入定位码、确认、粘贴、Tab 和 Enter 的完整记录。未读写真实系统剪贴板。原生对话框、跨机、macOS、Linux 和本轮远端 CI 待验。自动化和模拟问答均不计入两名独立真人体验。未运行会创建临时提交的 P10 包装验收。没有操作 SSH、宿主防火墙、集群或独立留出集。

## P20 所选包复核信息

2027-01-01（UTC） · Windows x64，VS Code 1.151.1，MoonBit 1.0.0-rc3+59b6157b9，Node 26.13.0，npm 11.20.0，Python 3.12.6。开始时 `main` 工作区干净，HEAD 和第四轮注释标签 `checkpoint-2027-01-01-r4` 解引用都为 `edb374c2800bcde2b9624b90be528682de492841`。先读第五轮总目标，写[本仓验收条件](../ROADMAP.md#p20-复制所选包的复核信息)，再复现、实现和复审。[操作说明及复制样例](../bridges/vscode/README.md#p20-复制复核信息)适用于本轮候选。

### P20 原件与候选

**本地只用 `_build/p20-edb374c/verified/` 中的最终候选。** 上一级保留首次走读包和失败证据。候选仍标 0.12.0，使用隔离配置。公开版、P16–P19 和既有构建没有替换。

| 原件 | 原始 SHA-256 |
| --- | --- |
| P20 最终 `P20-candidate.zip` | `98c73123c89f12443d23813019207f6ff8b08945d177cf51feacc59f2764748a` |
| P20 最终 `P20-candidate/moon-fwcheck.vsix` | `c4501fa289545b4e271a970468636cd7691f581a41161daa80049e725a07c59d` |
| [第四轮主线 Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/53106656190) 的[外层归档](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/53106656190/artifacts/18388496727) | `99d59e45c202465d52392e3847218d543d1eeeb393b3659ac2af36a8fce0acb0` |
| 第四轮 CI 归档内 VSIX | `8c905e82a471b4304912202ecc8be39df08d0402dd0bbbb3aa9104edf83a72cb` |
| [本机 P19 最终 VSIX](#p19-候选与复跑) | `e5ce05fad87f45692a7e30a65908f8209e0e1f201f09f524ed4f51281170921a` |

第四轮主线 23/23 通过。CI 摘要及差异取自第四轮交接的内存核对记录，本轮未联网取回 CI 原件。本机 P19 重新计算原始摘要。第四轮两套包 81 个文件中只有 VSIX 及其校验单不同。22 个 VSIX 成员中 19 个相同，`engine.mjs`、`policy.mjs` 各差 22 个指数补零字符，`shield.svg` 差 4 个回车符。每份原件单独核验，不能归一化后代替原始摘要。

### P20 复现与边界

- **先复现。** 在核过摘要的 P19 解包副本上，09 选索引 13，收起仍可见的格 5，再切走切回。220 和 481 CSS 像素都从 SUMMARY 落到 BODY，矩阵入口仍为 13。见本机 `_build/p20-edb374c/repro/{220,481}.log`。最初探针把 BODY 的样式名当标签名，保留该日志并修正识别后重跑。页面桩的七项旧对照通过，新标题与复制按钮测试失败，见 `red-focus.log`、`red-host.log`。
- **按包授权。** [宿主](../vscode-extension/src/range.ts)在[双侧复算](../bridges/vscode/engine/range_replay.mbt)和两栏定位都成功后才保留结果。复制请求只接收动作、原格号、行列和宿主临时随机值。核对结果、代表包标签和预览文本均来自宿主。换点、重试、关闭或重开使旧结果失效，切走撤销旧按钮，返回只回看仍有效的同点结果。[页面](../vscode-extension/src/rangeView.ts)不持久化凭据或结果。收起时只恢复可见标题，筛选和唯一 Tab 入口单独保留。
- **确认前后。** 预览前与确认复制后分别复查报告身份及原始摘要、两侧原件身份、真实路径、时间戳与摘要、脏别名、打开的文档及版本。临写前再检查同一面板、复核记录、有效凭据和变更通知。取消不写，切回不会自动追踪或复制。只分享两个包的地址、端口、协议、格号、裁决和行号及范围提示。接口、路径、原文、摘要不导出。接收者仍需取得可信输入才能独立复算。系统接收写入请求之后无法撤回，文件检查和系统剪贴板之间没有跨进程原子保证。
- **复审修复。** 独立测试在最后一次异步检查返回前插入报告事件或硬链接编辑，发现可能写出旧结论。另有 Windows 大小写路径误报过期、保留页面在隐藏期间错过回看。分别增加通知计数、记录解析后的真实路径、重新可见时只请求回看。再补同点重试与复制重叠的失败，允许重试撤销待确认的复制。见 `late-red.log`、`retry-red.log` 和 `_build/p20-review/final/final.log`。独立 23/23 通过，含确认前、中、后各四种重试或换点、三档逐点和额外 32 次带合成绝对路径和接口名的外部报告检查。

### P20 验收结果

| 层次 | 实测结果 |
| --- | --- |
| 本地构建与程序测试 | 从基线归档叠加本轮文件，在新副本构建。七模块 Wasm 和 JS 各 157 项，其中编辑器各 69 项。Node 127/127，Python M19 包、核验器和打包分别 4、5、14 项。首轮四个不接受 `--cli` 的模块去掉该参数后通过，保留 `dev-*-rerun.log`。12 组预览、09 的 32 个查询及 64 条路径与坐标、36 项公开查询、P6–P9 和 P13/P14 通过。P10 离线生成、复验都返回预期的 4，证据完整。 |
| 07、08、09 | 逐一检查 96 个组合的原格、地址、端口、裁决及位置。已判 6、8、32 个均确认后模拟写一次，未知 26、24、0 个均拒绝。09 格 5 选 `.3:22`、代表 `.2:22`，旧第 3 行 ACCEPT，新第 2 行默认 DROP。固定状态只读、旧面板、异报告和额外消息字段无法导出。 |
| 实际安装宿主 | 在两份独立配置中安装未插桩的同一 VSIX，空窗口和已有工程都通过。核对安装文件、双栏选区、过期报告和未保存的硬链接编辑。见 `verified/source-host.log`。此项未操作新复制确认框。 |
| 真实 VS Code 内的合成事件 | 校验 VSIX 后只在临时解包副本注入观察脚本。选择器返回样例原件，取消、确认和剪贴板由桩模拟。两种宽度各重建七次，格 5 可见且收起时焦点为 SUMMARY，隐藏时无焦点请求。双栏实际选中旧第 3 行 `-A`、新第 2 行 `:INPUT`。取消零写入，确认一次且文字与预览相同。返回 13 → 14 后筛选焦点保持，改选格 6 清除旧结果。见 `verified/ui-220-543d2e/host.log` 和 `verified/ui-481-c99bd4/host.log`。 |
| 无头 Chromium | 实际 worker 页面配模拟 VS Code 接口，宽 220、481，字号 12–16。32 个按钮正反向共 640 次可见性与唯一入口检查通过。另测折叠、隐藏、复制可见性与消息字段、41 种无效状态、三档全部选点。解包后独立运行三套 Node 测试 86/86。见 `_build/p20-browser/candidate-had_u57h/`。 |
| 净副本接收 | 接收前无 `dist`、`node_modules`。ZIP、目录与解压后 81 个成员一致，80 项内部摘要通过，独立重打 ZIP 原字节一致。M19 复算四份原报告退出 4/4/3/3，左右追踪 0/0。见 `verified/clean.log`。 |
| 混搭与旧包 | [打包](../scripts/package_playgrounds.py)与[接收](../scripts/check_artifacts.py)要求 P20 宿主、页面两组各自实际运行。独立替换 P16 的 worker/range，P17 的 range/rangeView/engine/input，P18 的 rangeView，P19 的 rangeView/range/input。加五种身份、三种成员异常和公开版及 P16–P19 五份完整旧 VSIX。每组均在生成 ZIP、生成目录、用原摘要接收、重算 VSIX 和内部清单后接收四处拒绝。3 个成功对照、92 个预期拒绝全部符合，见 `_build/p20-mix/run-b6e15d6b/summary.json`。旧版按其当轮可信检出复核。 |

**界面走读与模拟新手。** 新手先问如何选中具体包、如何知道同事会看到什么，又追问「返回时未重新复算」是否会复制已变更的原件结论。初包用 Computer Use 目视确认格 5 两包、结果和两个不同的复制入口。补充页面提示和[先读我](quickstart.txt)后重建，在独立配置重走同一路径，看到收起标题的焦点框、原件检查提示和右栏选区。模拟新手能分别说明两包、双侧结果、确认前后的文件检查、取消与失效重试，也知道不能推断整格。

**未验证。** Computer Use 尝试点击按钮和 Shift+Tab，观察日志未确认桌面输入送达。没有真人从安装、手选文件、Tab、Enter 到系统确认框与粘贴的完整记录。全程只模拟剪贴板，未验证实际系统剪贴板、跨平台、跨机或本轮线上 CI。未运行会临时提交的 P10 包装测试。下一步在隔离桌面、合成样例和隔离剪贴板上补足这条人工流程。

### P20 提交前复验

2027-01-01（UTC）在 Windows 新建 `_build/p20-final-08221522/`，依照[下方命令](#p20-复跑)分别构建和接收。两份副本来自第四轮基线归档和本轮 16 个改动文件，保留原候选及所有旧包。

- 构建副本中编辑器 Wasm、JS 各 69 项通过。执行 `moon info --target wasm,js` 和 `moon fmt` 后，编辑器模块的 29 个受跟踪源码、接口和配置文件均未变。Node 26.13.0 与主线同系列的 Node 24.24.0 分别通过 127 项。重建三套演示并重新打包，ZIP 和 VSIX 均与[最终候选](#p20-原件与候选)逐字节相同。
- 接收副本无本地扩展构建。原包 81 个文件、80 项内部摘要相符，两版 Node 的接收检查均通过。M19 离线四份报告退出码依次为 4、4、3、3，双侧追踪均为 0。Python 包材料、离线验证和打包回归分别通过 4、5、14 项。未重测图形宿主，远端 CI 及其产物单独验收。

### P20 复跑

在仓库根目录用 PowerShell 7 运行。以下命令只核对本机最终包，接收端从可信检出运行测试。目录须全新，CLI 为既有离线原件。

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$env:PYTHONUTF8 = '1'
$env:npm_config_offline = 'true'
$v = '_build/p20-edb374c/verified'
$zip = '98c73123c89f12443d23813019207f6ff8b08945d177cf51feacc59f2764748a'
$vsix = 'c4501fa289545b4e271a970468636cd7691f581a41161daa80049e725a07c59d'
if ((Get-FileHash "$v/P20-candidate.zip").Hash -ne $zip) { throw 'ZIP SHA-256' }
if ((Get-FileHash "$v/P20-candidate/moon-fwcheck.vsix").Hash -ne $vsix) { throw 'VSIX SHA-256' }
$out = "$v/receive-$([guid]::NewGuid().ToString('N'))"
Expand-Archive -LiteralPath "$v/P20-candidate.zip" -DestinationPath "$out/moon-fwcheck-vsix"
foreach ($n in 'replay','policy','capture') {
    Copy-Item -Recurse -LiteralPath "$v/source/_build/$n-demo" -Destination "$out/moon-fwcheck-$n"
}
python -B scripts/check_artifacts.py $out --vsix-sha256 $vsix --regressions "$v/source/_build/review-demo"
python -I "$out/moon-fwcheck-vsix/moon-fwcheck-range/m19/verify.py" --cli _build/m19-offline-0d9341f/tools/m19/main.wasm --sha256 6ef42745e1b7c67625d9e7fe920241bd928ad97b42f3d9f176017342b915091a
```

**从源码另建副本。** 在含 P20 的干净新副本中预置七个模块的注册表依赖 `.mooncakes`、npm 离线缓存、固定版 v0.3.0 CLI 和 VS Code。不要复制旧的 `dist`、VSIX、`node_modules` 或模块构建。以下路径以本机从仓库根开始为例。`export.py`、`ui.py`、`probe.cjs` 和混搭脚本仅保留在本机验收目录。其他机器可从含改动的新副本直接执行 `Push-Location` 后的命令，分别指定已核验的本机 CLI 和宿主。

```powershell
$fresh = 'rerun-' + [guid]::NewGuid().ToString('N').Substring(0,8)
python -B "$v/export.py" $fresh
foreach ($m in 'vscode','policy','sarif','mooncap','minimal-consumer','ipset','nftcheck') {
    Copy-Item -Recurse -LiteralPath "bridges/$m/.mooncakes" -Destination "$v/$fresh/bridges/$m/.mooncakes"
}
$cli = (Resolve-Path '_build/fwcheck-v0.3.0.wasm').Path
$env:VSCODE_EXECUTABLE_PATH = (Resolve-Path 'vscode-extension/_build/vscode-test/vscode-win32-x64-archive-1.151.1/Code.exe').Path
Push-Location "$v/$fresh"
try {
    foreach ($m in 'policy','minimal-consumer','ipset','nftcheck') { python -B scripts/check_consumer.py $m }
    foreach ($m in 'mooncap','sarif','vscode') { python -B scripts/check_consumer.py $m --cli $cli }
    foreach ($n in 'replay','policy','capture') { python -B "scripts/check_$n.py" --cli $cli }
    python -B scripts/check_regressions.py --cli $cli --vsix vscode-extension/_build/moon-fwcheck.vsix
    npm.cmd --prefix vscode-extension run test:host
    python -B scripts/test_m19_kit.py
    python -B scripts/test_m19_verify.py
    python -B scripts/test_package_playgrounds.py
    python -B scripts/package_playgrounds.py --directory _build/P20-candidate
    python -B scripts/package_playgrounds.py
} finally { Pop-Location }
```

**本机复现实验。** 沿用上方的 `$v`、`$zip`、`$vsix`。在本仓根目录分别运行，生成的观察副本或接收目录均另起新名。UI 脚本依赖本机窗口布局和缓存的 VS Code，解包后替换文件选择、确认与剪贴板接口，只对观察副本操作。

```powershell
python -B "$v/receive.py" ("clean-" + [guid]::NewGuid().ToString('N').Substring(0,8)) $zip $vsix
python -B _build/p20-mix/mix.py "$v/source" "$v/P20-candidate.zip" $zip $vsix
python -B _build/p20-browser/check-candidate.py "$v/P20-candidate/moon-fwcheck.vsix" $vsix
foreach ($width in 220,481) { python -B "$v/ui.py" P20-candidate $width $vsix }
```

## P19 首次选点和筛选焦点

第四轮跨仓复审用 Node 24 独立重打候选，VSIX 和 ZIP 摘要与下方记录一致。无头 Chromium 复跑 220、481、1024 三种宽度的键盘和鼠标流程。额外发现选中 13 后收起格 5 再重建，可见的标题会失去焦点，转入 [P20](../ROADMAP.md#p20-复制所选包的复核信息)。构建时的补丁只记录 P19 开发工作树，不含后加的复审文档。

2027-01-01（UTC） · Windows x64，VS Code 1.151.1，MoonBit 1.0.0-rc3+59b6157b9，Node 26.13.0，npm 11.20.0，Python 3.12.6。开始时 `main` 工作区干净，HEAD 与注释标签 `checkpoint-2027-01-01-r3` 解引用均为 `8746954e1c13067b3b6f21559f1d2108bbcfac86`。先记录[验收路径](../ROADMAP.md#p19-首次选点前的状态和焦点)，再从[键盘走读](../bridges/vscode/README.md#p19-先筛选再选包)验证同一面板的重建。未改引擎、报告格式、规则样本、宿主信任边界或已发布附件。

### P19 从反例到修复

[页面测试桩](../vscode-extension/test/range.test.cjs)原先把四个筛选框与所有详情都置为关闭。现在读取 worker 实际输出的 `checked` 和 `open`，模拟焦点事件与 `activeElement`。09 初始勾选新增、收回和未知，仅格 3 展开。将校准后的测试与核过摘要的 P18 原包中的脚本放在独立副本中，五个既有对照通过，三个新反例失败，见本机 `_build/p19-8746954/red.log`。

| 同一 09 面板重建前 | P18 | P19 |
| --- | --- | --- |
| 仅勾选「动作未变」 | 勾选丢失 | 四项均勾选，焦点在筛选框，入口 0 |
| 勾选后右移 0 → 1，未选包 | 入口回到 0 | 首行 22 列，入口与焦点都在 1，仍只展开格 3。没有选点，也没有回看或复算请求 |
| 选 13，返回后右移至 14，再聚焦筛选框 | 重新聚焦矩阵 | 只聚焦或实际切换后都回到对应的筛选框。入口 14 唯一，选点仍为 13 |

[页面](../vscode-extension/src/rangeView.ts)分开保存筛选、唯一 Tab 入口、当前焦点和可为空的选点。只接受当前面板标识、固定字段、合法布尔数组、存在的入口及白名单内的焦点。选点须按实际行列反查原格，全部校验完才恢复显示。状态中无路径、查询文本、摘要或核对结果。只有有效的已选完整格才向[宿主](../vscode-extension/src/range.ts)请求回看，按精确坐标接收文字。未选包、未知、隐藏或过期、换点、旧按钮、原件替换、编辑、同字节重开、不同报告和迟到消息分别保留拒绝或清除路径。筛选隐藏详情不会使原件重新可信。紧凑报告仍可恢复，固定状态和全未知报告保持只读。

### P19 宿主与体验

- **安装测试。** 使用未插桩的同一份 VSIX，`npm --prefix vscode-extension run test:host` 在全新扩展目录和独立配置安装，空窗口、已有工程均在每个进程原 90 秒时限内通过。测了双侧选区、未保存硬链接编辑、报告变化与旧操作。这些命令级结果单独记录在本轮根目录 `source-host.log`。
- **真实宿主内的合成操作。** 对已核验 VSIX 的临时解包副本插入 Webview 观察脚本，文件选择器按顺序返回包内 `before.v4`、`after.v4`，扩展、worker、面板隐藏与重建、双栏定位由实际 VS Code 运行。用 DOM `focus()`、`click()` 和合成方向键检查焦点、唯一入口、所选包和主机消息。09 只筛动作未变时点 13 自动勾选收回放行。格 5 的 `.3:22` 与代表包 `.2:22` 分开显示，选中左第 3 行 `-A` 和右第 2 行 `:INPUT`。返回时显示上次 ACCEPT → 默认 DROP，不再追踪。筛选后重新聚焦唯一入口到 23 列，点详情里的「返回矩阵」回到 22 列，改选格 6 后旧文字清空。
- **窄屏复审。** 独立审阅发现只看焦点会漏掉部分遮挡。修正前 220 CSS 像素的实际宿主中，索引 1 的右缘约 247，滚动区右缘约 205，见 `ui-220-b8c302/host.log`。现在聚焦时滚到最近可见位置，300 像素以内缩窄固定首列。在最终 VSIX 上用无头 Chromium 加载实际 worker HTML，模拟 VS Code 状态接口，220、481 两种宽度与 12–16 像素五档字号下，32 个按钮正反向共 640 次可见性检查通过。另测 41 种无效状态、旧按钮和迟到结果。独立解包的页面、宿主及所选包 Node 测试 69 项通过。见 `_build/p19-review/candidate-z8kp8ujj/`。
- **界面走读。** Computer Use 对缓存版窗口报窗口归属不符，改用本机安装的同版 VS Code 和新测试配置，目视核对筛选数字、双栏选区、两个包、上次核对文字与回到「动作未变」的焦点框。尝试滚动、点击返回、Enter 和 Tab，页面探针只确认合成事件，见 `ui-481-bf1424/host.log`。模拟新手先问是否联网、筛选数量和移动是否等于选包，随后追问只看动作未变为何可选格 5、Tab 与返回按钮分别到哪一列。补充[包内说明](quickstart.txt)并复走后，能解释筛选只控制详情、Tab 到 23、返回到 22、换包须另核对。
- **待验。** 尚无真人从安装、手选两份原件、切回到用 Tab 和 Enter 改选的完整记录。合成聚焦不验证键盘实际遍历顺序。未测其他平台、跨机复现或远端 CI，未跑会创建临时提交的 P10 包装测试。以上均未计入独立真人试用人数。

### P19 候选与复跑

**只用 `_build/p19-8746954/verified/` 内的最终候选。** 本轮根目录的初包保留供对照。根据模拟新手追问补充「先读我」，加测 Tab 与返回按钮后在第二个新副本重建，VSIX 摘要相同。版本号仍为 0.12.0。与 P18 相比，包内运行代码仅 `dist/rangeView.js` 改变，另有扩展说明和 `shield.svg` 的 Windows 检出换行差异（LF 301 字节，CRLF 305 字节，归一后相同）。请用同批摘要，勿套用其他系统构建的摘要。

| 文件 | 本机独立计算的 SHA-256 |
| --- | --- |
| `P19-candidate.zip` | `cb1b2ef8accf60e790114227d622b6e4fa09fac7f0791e24db052dc7974805a8` |
| `P19-candidate/moon-fwcheck.vsix` | `e5ce05fad87f45692a7e30a65908f8209e0e1f201f09f524ed4f51281170921a` |

**验收记录**

- `verified/ui-220-d09589/host.log` 和 `verified/ui-481-bcb157/host.log` 各记录五次重建。依次检查只改筛选、移动未选、双栏切回、聚焦筛选框和切换筛选。实际面板宽 220、481 CSS 像素，页面宽 213、464。修正后首行 22 列按钮左右边界约 139–205、215–295，均在固定首列与滚动区右缘之间（允许 1 像素舍入）。右移至 14 后，切换筛选未把焦点移回矩阵。
- `verified/source-vscode.log` 记录编辑器引擎 Wasm、JS 各 69 项，发布输出逐字节一致。七模块合计每端 157 项，其余六个模块日志在本轮根目录。Node 110 项通过，无跳过。12 组预览、09 的 32 个实包（含 20 个非代表包）、64 条 CLI 轨迹与 UTF-16 坐标、11 份 M18、36 条公开查询通过。M19 包、核验器及打包 Python 测试分别为 4、5、12 项。P6–P9 演示、P13/P14 两个入口与伪造反例通过，P10 本地离线生成与复验均为完整证据、退出 4。
- `verified/clean.log` 使用无本地 `dist`、无 `node_modules` 的新源码副本。ZIP、解压与目录 81 个成员相同，80 项内部摘要通过。07、08、09 各 32 个组合，已判分别为 6、8、32，未知为 26、24、0。96 项逐一核对方向和格号，46 项按实际查询核对两侧追踪，50 项拒绝复算。另用已核实的 M19 本地归档构建核对四份报告原字节，退出 4/4/3/3，左右追踪均退出 0。
- `verified/mixed.log` 和 `_build/p19-mix/run-d67dd8b4/summary.json` 有 3 个成功对照和 60 次预期拒绝。单独换入 P16 的 worker 或 range、P17 的 range、rangeView、engine 或 input、P18 的 rangeView，同时替换构建目录和 VSIX。另测 Id、Publisher、Version、无身份、重复身份以及额外、空、缺失成员。15 组均在创建 ZIP 和目录前拒绝，接收端先用原摘要拒绝，再重算 VSIX 摘要与内部清单，仍按对应原因拒绝。独立重打 ZIP 的摘要相同。
- 第三轮[接收端](../scripts/check_artifacts.py)只读首个 Identity，在重算摘要后会接受带第二条身份的扩展，见 `_build/p19-mix/duplicate.log`。现在与[打包端](../scripts/package_playgrounds.py)共用唯一身份及完整成员核对。外部摘要仍须先独立验证。两端用可信检出的测试，保留全量宿主状态和 P18 引擎、页面用例，分别检查 P18 和 P19 页面用例确实执行。仅替换 P18 页面即触发四条 P19 失败。

**复核现有候选。** 在本仓根目录用 PowerShell 7 运行，使用可信源码及本机已核实的 CLI。前两项摘要固定取自上表。接收命令只执行核对过的包和可信检出的测试。

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$v = '_build/p19-8746954/verified'
$zipSha = 'cb1b2ef8accf60e790114227d622b6e4fa09fac7f0791e24db052dc7974805a8'
$vsixSha = 'e5ce05fad87f45692a7e30a65908f8209e0e1f201f09f524ed4f51281170921a'
if ((Get-FileHash "$v/P19-candidate.zip").Hash -ne $zipSha) { throw 'ZIP SHA-256' }
$out = "$v/receive-$([guid]::NewGuid().ToString('N'))"
Expand-Archive -LiteralPath "$v/P19-candidate.zip" -DestinationPath "$out/moon-fwcheck-vsix"
foreach ($n in 'replay','policy','capture') {
    Copy-Item -Recurse -LiteralPath "$v/source/_build/$n-demo" -Destination "$out/moon-fwcheck-$n"
}
python -B scripts/check_artifacts.py $out --vsix-sha256 $vsixSha --regressions "$v/source/_build/review-demo"
python -I "$out/moon-fwcheck-vsix/moon-fwcheck-range/m19/verify.py" --cli _build/m19-offline-0d9341f/tools/m19/main.wasm --sha256 6ef42745e1b7c67625d9e7fe920241bd928ad97b42f3d9f176017342b915091a
```

**从源码重建。** 使用第三轮基线归档，仅覆盖本轮修改的已跟踪文件。本地 `verified/P19.patch` 保存相对该基线的源码、测试及文档差异。各副本只预置本机注册表依赖 `.mooncakes`、npm 离线缓存和固定 CLI。没有复制旧的 `dist`、VSIX、模块构建或 `node_modules`。以下是本机命令，`export.py` 等辅助程序只留在本地验收目录。在其他机器上从含本轮改动的全新副本进入 `Push-Location` 之后的步骤，另行指定本机已核验的 CLI、离线依赖与 VS Code 路径。已有同名附件时不用原工作区构建。

```powershell
$v = '_build/p19-8746954/verified'
$fresh = 'rerun-' + [guid]::NewGuid().ToString('N').Substring(0,8)
python -B "$v/export.py" $fresh
foreach ($m in 'vscode','policy','sarif','mooncap','minimal-consumer','ipset','nftcheck') {
    Copy-Item -Recurse -LiteralPath "bridges/$m/.mooncakes" -Destination "$v/$fresh/bridges/$m/.mooncakes"
}
$env:npm_config_offline = 'true'
$env:PYTHONUTF8 = '1'
$cli = (Resolve-Path '_build/fwcheck-v0.3.0.wasm').Path
$env:VSCODE_EXECUTABLE_PATH = (Resolve-Path 'vscode-extension/_build/vscode-test/vscode-win32-x64-archive-1.151.1/Code.exe').Path
Push-Location "$v/$fresh"
try {
    foreach ($m in 'minimal-consumer','ipset','policy','nftcheck') { python -B scripts/check_consumer.py $m }
    foreach ($m in 'mooncap','sarif','vscode') { python -B scripts/check_consumer.py $m --cli $cli }
    python -B scripts/check_cases.py
    node scripts/check_case_editor.mjs
    foreach ($n in 'm19_kit','m19_verify','package_playgrounds') { python -B "scripts/test_$n.py" }
    foreach ($n in 'replay','policy','capture') { python -B "scripts/check_$n.py" --cli $cli }
    python -B scripts/check_regressions.py --cli $cli --vsix vscode-extension/_build/moon-fwcheck.vsix
    npm --prefix vscode-extension run test:host
    python -B scripts/package_playgrounds.py --directory _build/P19-candidate
    python -B scripts/package_playgrounds.py
} finally { Pop-Location }
```

P10 使用[上一轮的离线生成与复验命令](#p17-从源码复跑)，在新副本运行时单独检查两次返回 4，不将该业务退出码视作测试失败。本机还有以下对照，仍在本仓根目录执行。UI 脚本按本机窗口大小及缩放选择 220、481 像素，实际宽度不符会失败。每次生成新目录，混搭检查只读取前三轮保留的旧候选。

```powershell
python -B "$v/ui.py" P19-candidate 220 $vsixSha
python -B "$v/ui.py" P19-candidate 481 $vsixSha
python -B _build/p19-mix/mix.py "$v/source" "$v/P19-candidate.zip" $zipSha $vsixSha
python -X utf8 _build/p19-review/check-candidate.py "$v/P19-candidate/moon-fwcheck.vsix" $vsixSha
```

## P18 双栏定位后回到报告

2027-01-01（UTC） · Windows x64，VS Code 1.151.1，MoonBit 1.0.0-rc3+59b6157b9，Node 26.13.0，Python 3.12.6。先读第三轮总目标并记录[本仓范围与反例](../ROADMAP.md#p18-页面生命周期)。基线 `0d9341fd2029d4b822ca149dc87d8d41e8e94869`，沿用 P17 打包复审后的未提交工作及十份未跟踪原件和测试。内置引擎仍使用已发布的 0.3.0。

### P18 现场复现与界面

用 P17 候选的相同 HTML 重建页面，格 5 已选组合消失，唯一 Tab 入口从 13 回到 0。另用全新 VS Code 配置，在临时解出的扩展中替换两次文件选择的返回值并插入 DOM 观察脚本。原面板生命周期、页面逻辑、后台线程、定位和双栏编辑器由实际宿主执行。文件固定为 09 的旧版 `before.v4` 和新版 `after.v4`。两版的面板均在定位后隐藏，在切回时重新载入脚本一次。未修改候选文件。

| 观察点 | P17 | P18 |
| --- | --- | --- |
| 方向键至索引 9，点 13，勾选动作未变 | 展开格 5，选 `.3:22` | 同左，代表包为 `.2:22` |
| 定位 | 左第 3 行，右第 2 行 | 旧版匹配 ACCEPT，新版跳过第 3 行，按第 2 行默认 DROP |
| 切回 09，宽度从 305 缩至 220 CSS 像素 | 无选点、详情关闭、勾选丢失，入口 0 | 保留原选点、展开及筛选。上次核对显示本包的裁决和行号，入口 13 |
| 返回后右移 | 原返回按钮丢失 | 焦点 13 → 14，只有一个 Tab 入口。页面宽 213，无整页横向溢出 |

另在宽度 963 → 481 的隔离窗口重复。用 Computer Use 目视确认左栏旧版 `-A` 与右栏新版 `:INPUT` 选区，切回后看到「上次核对 · 返回时未重新复算」、两个包和代表包原始路径。我尝试使用返回控件和 Enter，探针只记录到合成的返回、右移事件。按钮与键盘的 DOM 断言通过，桌面真实输入能否完整送达待人工复测。另将**未插桩的同一 VSIX** 正常安装到临时配置，单独运行 `npm --prefix vscode-extension run test:host`，空窗口与已有工程均在原 90 秒时限内通过。不把命令级选区测试当作页面往返证据。

模拟新手先问安装、定位、代表包与所选包、文件顺序、返回后继续查相邻端口。根据页面文字能解释旧版第 3 行与新版默认丢弃的原因，能区分上次结果与重新复算，知道右移后按 Enter。追问如何离线保存 `.3` 的完整轨迹，最初需要查源码指南。已在[包内说明](quickstart.txt)补入可信 CLI 核验和两条独立命令。再次走读能说明额外工具和适用边界。实跑两侧 `trace` 均退出 0，完整轨迹、所选地址端口与停止位置一致。上述体验未计入独立真人试用。

### P18 状态和安全边界

- [视图](../vscode-extension/src/rangeView.ts)只在同一面板恢复随机标识对应的格号、行列、筛选、展开和焦点。按当前矩阵检查字段、范围和归属。重新打开同一文件也有新标识。页面持久状态不含可信摘要、文件路径、原件或结果。恢复不模拟按钮操作。
- [宿主](../vscode-extension/src/range.ts)只在当前会话记住上一次核实的包及其两侧结论和位置。`recall` 按格号和行列取历史文字，`forget` 放弃旧操作。切回先核对原报告身份和摘要、已选规则的[文件标识、元数据](../vscode-extension/src/input.ts)、编辑版本和未保存别名。不根据页面值打开原件，不重放或复制。历史摘要不能证明此刻原件全文仍一致。重新请求定位时须重新选择规则，按原顺序核对全文、绑定及完整轨迹。
- 独立审阅发现，原件替换通知可能晚于返回，换点后原请求也可能继续选第二份规则。新增通知送达前的替换、硬链接脏编辑和首个选择框内换点的[宿主反例](../vscode-extension/test/state.test.cjs)，修复后通过复审。取消、过期和关闭不会沿用旧结果。[页面回归](../vscode-extension/test/range.test.cjs)覆盖紧凑报告、同格不同包、旧按钮、伪造状态和未知。固定状态只读。
- [MoonBit](../bridges/vscode/engine/range_replay.mbt)仍按完整追踪严格比较。仅当数值相等且除 IPv6 地址拼写外两条追踪完全一致时提示写法差异，仍然拒绝。另测[地址写法和裁决同时变化](../vscode-extension/test/point.test.cjs)，避免误报为单纯拼写差异。

### P18 本地候选与复跑

第三轮复审在打包前增加完整 VSIX 成员清单与扩展身份校验。加入额外文件或修改发布者时，目录和 ZIP 两种输出均会提前拒绝。两个新回归使 `python -B scripts/test_package_playgrounds.py` 增至 10 项。用同一候选重建，81 个成员及下方摘要均不变。首次选点前的状态与筛选控件焦点列入 [P19](../ROADMAP.md#p19-首次选点前的状态和焦点)。

只用 `_build/p18-local-0d9341f/verified/P18-candidate.zip` 或同名目录。其上一级为本轮开发记录，包含更新指南前的初次打包。最终版只调整 `先读我.txt` 及内部清单，VSIX 不变。公开版、P16、P17 和 P18 同为 0.12.0，请在隔离配置中按摘要区分。下列命令在本仓根目录用 PowerShell 运行，前两个摘要取自独立构建，M19 使用[上轮核实的离线归档构建](#m19-离线复算候选)。默认接收检查不需要 M19 CLI。

```powershell
$run = '_build/p18-local-0d9341f'
$kit = "$run/verified"
$zip = "$kit/P18-candidate.zip"
$zipSha = '65a2b26f372a491cf9e4cece20167b0621a04f384171f2bedb4a8123bda34172'
$vsixSha = '5e5fe1bcadaaa9477b445ab9f43c358be5f9bb5e50c0a80d37eb0f20294be9cb'
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256 -ErrorAction Stop).Hash -ne $zipSha) { throw 'ZIP SHA-256' }
$out = Join-Path $kit ('receive-' + [guid]::NewGuid().ToString('N'))
Expand-Archive -LiteralPath $zip -DestinationPath "$out/moon-fwcheck-vsix" -ErrorAction Stop
foreach ($name in 'replay','policy','capture') {
    Copy-Item -LiteralPath "$run/source/_build/$name-demo" -Destination "$out/moon-fwcheck-$name" -Recurse -ErrorAction Stop
}
python scripts/check_artifacts.py "$out" --vsix-sha256 $vsixSha --regressions "$run/source/_build/review-demo"
if ($LASTEXITCODE -ne 0) { throw 'P18 verification failed' }
python -I "$out/moon-fwcheck-vsix/moon-fwcheck-range/m19/verify.py" --cli _build/m19-offline-0d9341f/tools/m19/main.wasm --sha256 6ef42745e1b7c67625d9e7fe920241bd928ad97b42f3d9f176017342b915091a
if ($LASTEXITCODE -ne 0) { throw 'M19 verification failed' }
```

两种输出与干净解压共 81 个成员逐字节相同，80 项内部摘要通过。接收端仅在通过外部 VSIX 摘要、文件清单及原件核对后使用包内构建，测试和样例来自可信检出，无本地 `dist/` 也通过。打包及接收分别测试 P16 的 `worker.mjs`、`range.js` 和 P17 的 `range.js`、`rangeView.js`、`engine.mjs`、`input.js` 单项混入。构建与 VSIX 同时替换，目录和 ZIP 各拒绝 6 次。接收先用原摘要拒绝，再用独立计算的混搭摘要及重算清单触发行为或源码检查，各拒绝 6 次。保留[后台线程源码和整套宿主检查](../scripts/package_playgrounds.py)，并验证 P18 测试实际运行。

七个模块 Wasm、JS 各 157 项，编辑器各 69 项。Node 106 项含 26 项宿主状态、33 项范围报告、6 项所选包。三组 Python 回归 4、5、8 项。三档 96 个组合的格号和方向均通过，46 个已判、50 个未知拒绝复算。09 样例 32 个实际包、64 条完整轨迹与 UTF-16 坐标通过。12 组预览、36 项公开查询及坐标、11 份 M18、P6–P9 演示、P13/P14 两入口与伪造反例通过。P10 新目录离线生成和复验各退出 4，证据完整。M19 四份报告逐字节一致，退出 4/4/3/3，左右 RELATED 各为 0。

从源码复跑使用包含十份未跟踪文件的全新副本。按[模块验收](../agent.md#1-按模块验收)及[构建与演示命令](#p17-从源码复跑)执行，最后改用 `python scripts/package_playgrounds.py --directory _build/p18-candidate`，在没有同名文件的副本另执行不带参数的命令生成 ZIP。已有附件的工作区不直接运行构建。下列辅助脚本仅在本机保留，需有固定 CLI、VS Code 缓存、各轮本地候选与本轮副本。宿主测试在低负载时逐个执行。

```powershell
python _build/p18-local-0d9341f/probe17.py
python _build/p18-local-0d9341f/verified/roundtrip.py
python _build/p18-local-0d9341f/verified/mixed.py
```

对照日志在本机同一轮的 `p17-live/`、`live-18-e9049f78/`、`verified-ui/` 下的 `host.log`，未插桩安装日志在该轮根目录 `host.log`，最终混搭日志在 `mixed-487b4c/`。未验证独立真人手动安装、选文件和键鼠全程，Windows 文件符号链接权限受限，目录联接与硬链接已测。Python 3.10 只检查语法。未运行会临时提交的 P10 包装测试，未测其他平台、跨机或远端 CI。建议下一步在真实交互桌面复测切回后返回、连续换点和编辑原件。

## P17 所选包复算与焦点

2027-01-01（UTC） · 从 `0d9341fd2029d4b822ca149dc87d8d41e8e94869` 及此前 M19、P16、同版旧包复审的工作区继续。先核对主仓第二轮目标，在本仓写下[验收与边界](../ROADMAP.md#p17-区分所选包与原格代表包)，再处理焦点与复算。Windows x64，MoonBit `1.0.0-rc3+59b6157b9`、Node.js 26.13.0、Python 3.12.6。沿用 Moon-Fwcheck 0.3.0 与 VS Code 1.151.1，离线使用已安装依赖和本机缓存。

### P17 验收口径

- [复算所选包](../bridges/vscode/README.md#p17-复算矩阵中的所选包)与按原格复算代表包分开。交互仅传动作、格号、行列。[宿主](../vscode-extension/src/range.ts)限定所选面板，核对原件摘要、文件身份和编辑快照。[引擎](../bridges/vscode/engine/range_replay.mbt)从重新校验的报告确认原格和固定轴，核对左右代表包，再按所选坐标构造独立查询。实际追踪须与格中轨迹一致，只有来源地址和目的端口随所选点替换。返回实际追踪和重新计算的 UTF-16 位置。两包核对成功也不能推断整格。
- 独立审阅按矩形、规则和预算逐点核对 07、08、09。三档新增、收回、动作未变、未知分别为 0/0/6/26、2/0/6/24、6/2/24/0。46 个已确认组合，50 个仍未知。格 5 中所选包 `.3:22` 与原格代表包 `.2:22` 在旧版第 3 行放行，新版跳过第 3 行后在第 2 行默认丢弃。按审阅建议用格 7 `.2:24` 验证有序绑定，因两侧完整轨迹完全相同，仅比轨迹无法发现左右颠倒。
- [MoonBit 回归](../bridges/vscode/engine/range_point_wbtest.mbt)及 [worker 负例](../vscode-extension/test/point.test.cjs)覆盖同格不同地址和目的端口、紧凑 IPv6、未知与固定状态、越界和跨格、相同裁决但路径改变、只让所选包中断或遇不支持条件、只有代表包不符。[宿主状态测试](../vscode-extension/test/state.test.cjs)拒绝过期按钮、额外字段、替代所选地址的响应、外部绑定缺失及定位前的文件修改。
- 七模块 Wasm 与 JS 各 156 项通过，其中编辑器各 68 项。Node 97 项、12 组预览、11 份 M18 的 32 个完整格及 22 个未知格、36 条公开查询及坐标通过。[CLI 对照](../scripts/check_vscode.py)独立给出 09 的 32 个查询，逐包对照实际查询、左右 64 条完整轨迹及 UTF-16 停止坐标。20 个非代表包均按自身追踪。未对预算不足的格补判。

另从干净解压的 VSIX 读取引擎，用 `bridges/vscode/_build/fwcheck-v0.3.0.wasm` 独立执行 64 次 `trace`。CLI 的 SHA-256 与 [固定值](../scripts/fwcheck_cli.py)一致，为 `9cfbe970609c2362a595ebc93d067b6dc6517fbc13ffdf7d51ca3dcc912423c4`。实际查询、步骤、停止坐标均一致，记录在本机 `_build/p17-local-0d9341f/trace64/`。另分别替换三个索引，30 次非法值均被发布构建的 JS 引擎拒绝。

### P17 本机候选复验

本仓 `_build/p17-local-0d9341f/` 中的 `P17-candidate/` 为暂存目录，`P17-candidate.zip` 为完整 ZIP，`P17-candidate-clean/moon-fwcheck-vsix/` 为新目录解压副本。候选、P16 与公开版均使用 0.12.0 版本号，字节不同。请在独立配置中试用，只用下列摘要核对本次文件。

在本仓根目录用 PowerShell 复跑。脚本用本次独立构建的三个演示作对照。默认接收检查不需要状态 CLI。

```powershell
$run = '_build/p17-local-0d9341f'
$zip = "$run/P17-candidate.zip"
$zipSha = '5531328c18267453628bc210306167020bde06b6220fda6111ea87810f4e73ed'
$vsixSha = '3eef91fa8176c0fd03a287845f6b4574b73d9040ff8cbe5735084f57576d87fc'
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256 -ErrorAction Stop).Hash -ne $zipSha) { throw 'ZIP SHA-256' }
$out = Join-Path $run ('receive-' + [guid]::NewGuid().ToString('N'))
Expand-Archive -LiteralPath $zip -DestinationPath "$out/moon-fwcheck-vsix" -ErrorAction Stop
foreach ($demo in 'replay','policy','capture') {
    Copy-Item -LiteralPath "$run/source/_build/$demo-demo" -Destination "$out/moon-fwcheck-$demo" -Recurse -ErrorAction Stop
}
python scripts/check_artifacts.py "$out" --vsix-sha256 $vsixSha --regressions "$run/source/_build/review-demo"
if ($LASTEXITCODE -ne 0) { throw 'P17 verification failed' }
```

两种打包方式得到相同的 81 个成员，80 项内部摘要通过。用原公开 VSIX 和 P16 VSIX 分别搭配其自身构建和本轮构建，全部在产出前被拒绝。保留[防混包测试](../scripts/test_package_playgrounds.py)，增加带矩阵但不支持所选包的同版旧构建。接收检查对照可信构建摘要，验证所有 96 个坐标的格号及方向，核对 46 个已确认点的实际查询、完整轨迹和停止坐标，并拒绝复算 50 个未知点。三档各选一个非代表包实跑 VSIX 的后台线程。

另用[上轮核实过的 M19 构建](#m19-离线复算候选)运行以下独立检查。四份报告逐字节一致，分别退出 4、4、3、3，左右 `trace --ctstate RELATED` 各退出 0。M19 独立测试 4、5 项及防混包 3 项通过。三套旧演示、四地址评审和 P13/P14 两个入口及伪造反例通过。P10 新目录离线生成、复验均退出 4，证据完整。

```powershell
python -I "$out/moon-fwcheck-vsix/moon-fwcheck-range/m19/verify.py" --cli _build/m19-offline-0d9341f/tools/m19/main.wasm --sha256 6ef42745e1b7c67625d9e7fe920241bd928ad97b42f3d9f176017342b915091a
if ($LASTEXITCODE -ne 0) { throw 'M19 verification failed' }
```

### P17 宿主与后台线程混搭复审

2027-01-01（UTC） · Windows x64，Python 3.12.6、Node.js 26.13.0。在仓外临时副本中，将 P17 的 `dist/` 及 VSIX 中的 `range.js` 同时换成 P16 原件。修复前打包和接收均通过，但宿主缺少 `locateRangePoint` 命令。同法换成 P16 的 `worker.mjs` 时，原打包也通过，接收时才在所选包操作失败。

[打包端](../scripts/package_playgrounds.py)保留原有文件和引擎、视图检查，另按[构建脚本](../vscode-extension/scripts/stage.cjs)逐字节核对后台线程与当前源码，复用 [21 项宿主状态测试](../vscode-extension/test/state.test.cjs)检查本地可信构建。[接收端](../scripts/check_artifacts.py)先核对独立给定的 VSIX 摘要、包内文件和整包清单，再用当前检出的后台线程源码、测试和样例检查解出的构建。接收机无本地 `dist/` 时也通过。请沿用[本机候选复验命令](#p17-本机候选复验)，保留当前源码中的这些文件。

- 两种输出各验证七种负例。公开版和 P16 各搭配自身及 P17 构建，P17 搭配 P16 构建，另加上述两种同步混搭。14 次均退出 1，未创建输出。两个混搭包分别给定原候选摘要和独立核实的混搭摘要，前者均在摘要处拒绝，后者分别被宿主状态和后台线程检查拒绝。
- P17 目录与 ZIP 的全部 81 个成员同原候选一致，重打 ZIP 摘要仍为上文的 `5531328c…`。新目录及原候选干净解压副本通过三套演示、四地址评审和三档 96 个组合，46 个已确认、50 个未知。M19 四份报告离线复算逐字节一致，退出 4、4、3、3，两侧追踪均退出 0。[防混包回归](../scripts/test_package_playgrounds.py)扩至 5 项，与 M19 两组 4、5 项均通过。

此次未重跑真实 VS Code、其他平台及远端 CI。[P18 页面生命周期](../ROADMAP.md#p18-页面生命周期)由独立开发会话负责。

### P17 页面与体验

在 Windows 上单独执行 `npm --prefix vscode-extension run test:host`，用临时配置安装本次 VSIX。前两次空窗口均通过，已有工程在不同的既有演示处达到原 90 秒时限。待机器负载持续降低后再跑，启动前 CPU 约 4%，同一构建和原时限下空窗口及已有工程全部通过。见 `_build/p17-local-0d9341f/host.log`、`host-retry.log` 和 `host-idle.log`。空窗口实跑格 5 和格 7 的所选包命令，检查两侧选区和未知、文件顺序、格号不符等拒绝路径。已有工程另核对既有演示、报告与过期处理。目录联接与硬链接已覆盖。

在隔离测试宿主中，用解压候选的原 worker 输出创建 Webview。另加临时 DOM 断言，未改变候选文件。窄屏宽 305 CSS 像素，页面宽 298，表内可横向滚动。三档均复测从键盘到索引 9、点击 13 展开格 5、返回或直接聚焦 13、右移至 14。每一步矩阵都只保留一个 Tab 入口。另核对筛选恢复、最右列与固定来源列、直接聚焦和旧按钮。09 的 `.3:22` 仅发出 `{action:"point",index:5,row:3,column:1}`，07、08 同格显示原格未知且没有复算按钮。临时脚本和日志在本机 `_build/p17-local-0d9341f/component/`，不随包分发。

用 Computer Use 查看另一隔离窗口的相同组件，宽 963 CSS 像素，三档 DOM 断言也都通过，见同级 `display/host.log`。实见格 5 左栏为所选 `.3:22`、右栏为代表包 `.2:22`，两个复算入口分开，下方保留代表包的左右追踪。预算不足时可见“总步数已用完”和“无完整路径”，仅可返回。尝试点击「返回矩阵」后画面未见跳转，无法确认此次桌面点击是否送达。该项只记录合成事件通过。测试面板仅收取消息，未手动安装、用文件选择器选择原件或从按钮走完双栏定位。后续应在交互桌面从头复测，尤其是返回后紧接着按右方向键的焦点位置。

模拟新手先问如何选文件、核实地址和其余条件、区分 `.2` 与 `.3`、找到放行与丢弃依据、用可信原件独立复查。追问 `/31` 与原始路径归属后，已在[包内上手说明](quickstart.txt)解释该段覆盖两个地址，结果提示消失后可重新复算，另可单独运行[两条 trace 命令](../bridges/vscode/README.md#p17-复算矩阵中的所选包)。复问时能按实际页面文字解释两包、原格、规则顺序和未知限制。入口与接口显示在页面上方。详情中的原始路径始终属于代表包，所选包的成功提示不长期保存。模拟走读和合成事件均未计入真人体验。

本轮未验证两位独立使用者、Windows 文件符号链接、Linux、macOS、跨机及远端 CI。Python 3.10 只检查语法。跳过会临时暂存并提交的 `check_review.py`，P10 只在本机新目录验证离线生成和复验。

### P17 从源码复跑

以下命令在**全新且包含未跟踪源码的副本**根目录执行。先准备本仓固定工具及离线缓存、已核验的 CLI 和 VS Code 可执行文件。若已有历史附件，切勿在其构建目录重新运行 P5。其余六个模块按[模块验收](../agent.md#1-按模块验收)运行。安装测试使用全新配置，在低负载时单独运行。

```powershell
$env:npm_config_offline = 'true'
$cli = (Resolve-Path -LiteralPath 'bridges/vscode/_build/fwcheck-v0.3.0.wasm').Path
python scripts/check_consumer.py vscode --cli "$cli"
python scripts/check_cases.py
node scripts/check_case_editor.mjs
python scripts/test_m19_kit.py
python scripts/test_m19_verify.py
python scripts/test_package_playgrounds.py
python scripts/check_replay.py --cli "$cli"
python scripts/check_policy.py --cli "$cli"
python scripts/check_capture.py --cli "$cli"
python scripts/check_regressions.py --cli "$cli" --vsix vscode-extension/_build/moon-fwcheck.vsix
npm --prefix vscode-extension run test:host
python scripts/package_playgrounds.py --directory _build/p17-candidate
```

检查程序已变化，另在新目录运行 `python scripts/review.py --cli "$cli" --offline --out _build/review-demo`，再将 `--out` 换成 `--verify`。标准四地址样例两次均应退出 4 且证据完整。此前 P16、M19 的接收命令须配套使用当轮代码与材料。当前脚本会拒绝同版号旧扩展。

## P16 双向首次证据与小域矩阵

2027-01-01（UTC） · Windows x64，MoonBit `1.0.0-rc3+59b6157b9`、Node.js 26.13.0、Python 3.12.6、VS Code 1.151.1。在 `0d9341f` 和上一轮 M19 未提交成果上开发。先写[范围及验收表](../ROADMAP.md#p16-按方向解释放行变化)，再在独立源码副本中构建和打包。只用于本地开发。候选 VSIX 沿用 0.12.0 版本号，内容与公开附件不同，请用隔离配置和独立摘要区分。

### 复验这份候选

仓根下 `_build/p16-local-0d9341f/` 保存本机的 `P16-candidate/` 暂存目录、同名 ZIP、`P16-candidate-clean/moon-fwcheck-vsix/` 干净解压副本、`source/` 构建副本和日志。以下 PowerShell 命令用本次 ZIP 再解压一次，每次都建新目录。需有 Node.js、本仓验收脚本及构建副本中独立生成的三套演示。按接收端的目录约定，将三套演示放到解压目录旁作对照。若不再保留本机的四地址评审目录，可省略最后的 `--regressions` 及其参数。

```powershell
$run = '_build/p16-local-0d9341f'
$zip = "$run/P16-candidate.zip"
$zipSha = 'ce68877949033c6b768971513e19168571e59d24e10f5f2e431acafa3d5e137c'
$vsixSha = '954cdbb642f7592290317c49c7e065a0f78ba874fa8441eaabba8069c9c9ea84'
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256 -ErrorAction Stop).Hash -ne $zipSha) { throw 'ZIP SHA-256' }
$out = Join-Path $run ('receive-' + [guid]::NewGuid().ToString('N'))
Expand-Archive -LiteralPath $zip -DestinationPath "$out/moon-fwcheck-vsix" -ErrorAction Stop
foreach ($demo in 'replay','policy','capture') {
    Copy-Item -LiteralPath "$run/source/_build/$demo-demo" -Destination "$out/moon-fwcheck-$demo" -Recurse -ErrorAction Stop
}
python scripts/check_artifacts.py "$out" --vsix-sha256 $vsixSha --regressions "$run/source/_build/review-demo"
if ($LASTEXITCODE -ne 0) { throw 'P16 verification failed' }
```

接收检查通过全部 80 项内部摘要、三套演示、五份 M18 原查询及报告、四份 M19 报告与核对材料、四地址评审。另用[上轮来源已核实的 M19 构建](#m19-离线复算候选)复算新包，四次退出 4、4、3、3，原字节一致，左右追踪均为 0。接收检查本身无需支持状态的 CLI。

```powershell
python -I "$out/moon-fwcheck-vsix/moon-fwcheck-range/m19/verify.py" --cli _build/m19-offline-0d9341f/tools/m19/main.wasm --sha256 6ef42745e1b7c67625d9e7fe920241bd928ad97b42f3d9f176017342b915091a
```

**从源码重跑**　另取完整的本轮源码副本，包含下节所列六份 M19 文件和新增的 [MoonBit 测试](../bridges/vscode/engine/range_matrix_wbtest.mbt)。按[模块检查](../agent.md#1-按模块验收)和[构建指南](../bridges/vscode/README.md#在仓库根目录构建)运行，保留原工作区的 `vscode-extension/_build/moon-fwcheck.vsix`。以下命令在新副本根目录执行。主仓公开 v0.3.0 CLI 可由脚本按固定摘要准备。宿主在低负载下单独跑，保留原 90 秒时限。

```sh
python scripts/check_consumer.py vscode
python scripts/check_cases.py
node scripts/check_case_editor.mjs
python scripts/check_replay.py
python scripts/check_policy.py
python scripts/check_capture.py
python scripts/check_regressions.py --vsix vscode-extension/_build/moon-fwcheck.vsix
npm --prefix vscode-extension run test:host
python scripts/test_m19_kit.py
python scripts/test_m19_verify.py
python scripts/test_package_playgrounds.py
python scripts/package_playgrounds.py --directory _build/p16-candidate
```

重新构建须记录新摘要，若重做 P10，请为变更后的检查程序新建评审目录。当前源码会产出 P16 整包。下方 M19 联验记录对应当时留存的 ZIP 和模拟构建，复原该历史组合需要当时的源码及构建环境。已核对公开 ZIP、独立 VSIX、外部清单、本仓原构建位置的 VSIX、M19 ZIP、两步 CI 和 M19 原件及测试的前后摘要，均未变化。

### P16 同版旧包与接收检查

2027-01-01（UTC） · Windows x64，Python 3.12.6、Node.js 26.13.0。公开 VSIX 与 P16 候选的 `package.json` 相同，版本均为 0.12.0。复审时用原[打包脚本](../scripts/package_playgrounds.py)将旧版装入候选，命令成功，接收端才发现缺少矩阵。修复后在创建目录或 ZIP 前，逐字节核对包内 README 和清单列出的全部文件，再用本地可信 `dist/` 对 09 样例检查首次新增、首次收回、格号和矩阵显示。打包时不执行归档中的代码，不依赖某次构建的固定摘要。

- 在仓外临时副本中，旧 VSIX（SHA-256 以 `907adf52` 开头）搭配旧或新 `dist/`，以及 P16 VSIX 搭配旧 `dist/`，两种输出方式均退出 1，未创建输出。只把旧包内说明换成当前 README 后也被能力检查拒绝。新 [打包回归](../scripts/test_package_playgrounds.py) 用合成文件覆盖两种输出，实际打包另用原构建副本复验。
- P16 VSIX（`954cdbb6` 开头）配套构建两种方式均退出 0，目录和新 ZIP 的全部 81 个成员与原候选逐字节相同，其中含一份列出 80 项的清单。新 ZIP 的容器摘要不同，不能套用原 ZIP 摘要。原候选、公开版与 M19 旧包均保留。当前[接收脚本](../scripts/check_artifacts.py)按 P16 样例清单验收，历史 M19 整包请按[对应版本](#m19-两仓候选联合验收)复验。
- 新目录和原候选的干净解压副本均通过接收检查及四地址评审。接收端依据规则和三档各完成的 3、4、12 个原格，独立检查 96 个坐标的原格号与方向，保留 50 个未知组合。在临时副本中分别改错 07 的 `.7:23` 格号、08 的 `.0:24` 和 09 的 `.4:24` 方向，均在对应坐标失败。

协调会话另用原候选 ZIP 复验 96 个组合及 P10、M19。对 09 样例的 32 个包，用已核验的 v0.3.0 CLI（SHA-256 以 `9cfbe970` 开头）分左右执行 64 次追踪。其中 20 个包与所在格代表包的源地址不同。仅将已保存轨迹中的 `packet.sourceIp` 换成所选地址后，逐包对照完整轨迹均一致。该结论仅限这份完整样例。

本次未重跑编辑器宿主、跨平台和远端工作流。矩阵点击仍对应原格代表包，[所选包独立复算和焦点修复](../ROADMAP.md#p17-区分所选包与原格代表包)由 P17 承接。

### 证据与独立对照

| [报告](../bridges/vscode/README.md#p16-按方向核对范围报告) | 新增 / 收回 / 动作未变 / 未知 | 首次新增 | 首次收回 |
| --- | --- | --- | --- |
| 07-ports-12 | 0 / 0 / 6 / 26 | 尚未确认 | 尚未确认 |
| 08-ports-13 | 2 / 0 / 6 / 24 | 格 3，累计 13 步 | 尚未确认 |
| 09-ports-41 | 6 / 2 / 24 / 0 | 格 3，累计 13 步 | 格 5，累计 20 步 |

- 格号从 0 起。格 3 的代表包是 `.0:24`，左侧跳过第 3 行、按第 2 行默认丢弃，右侧第 3 行放行。12 步时左侧已花 2 步，右侧尚未开始。格 5 的 `.2:22` 左侧第 3 行放行，右侧跳过第 3 行、按第 2 行默认丢弃。格 7 的 `.2:24` 两侧仍默认丢弃。冒号后均指目的端口。完整的 32 个组合各用 v0.3.0 CLI 独立对照双侧轨迹，未给两份中断报告补判。
- 独立审阅逐点核对三份报告的 96 个组合，46 个已确认组合能通过原格定位，50 个未知组合拒绝复制。交换左右后先收回再新增，首格与累计步数随方向互换。内存转换紧凑格式后，36 个原格的投影和操作与普通格式一致。另核对 16 × 16、17 列、两轴以外发生变化、极大 IPv6 和固定状态只读。未发现阻断问题。
- 七模块 Wasm 和 JS 每后端各 152 项通过，其中编辑器 64 项。Node 88 项、12 组双版预览、11 份 M18 的 32 个完整格和 22 个未知格、M19 两组 4 和 5 项、36 项公开查询及坐标均通过。四套宿主演示、P13/P14 两入口及伪造负例通过。P10 单独离线生成并复验四地址评审，两次退出 4，证据完整。未跑会在临时库提交的完整 `check_review.py`。
- [安装测试](../vscode-extension/test/host.cjs)在低负载时首次运行即通过空窗口和已有工程。空窗口核对三档报告、用错报告摘要时同号格拒绝定位、格 3/5 两侧实际选区。另覆盖紧凑 M19、切回 M18、过期和未保存编辑。Windows 文件符号链接受权限限制，目录联接与硬链接已测。
- **窄屏组件实测**　在另一隔离测试宿主加载候选扩展，逐项核对其 `dist/` 与 VSIX 一致。将原 worker 生成的三份页面分别放入测试 Webview，临时加入 DOM 断言。视口宽 305 CSS 像素，页面宽 298，三个矩阵容器分别可横滚约 90、77、56 像素，最右列与固定来源列没有重叠。脚本先隐藏格 5 对应类别，再派发方向键事件移到 `.2:22`，触发点击后类别恢复、原格可见并聚焦摘要。另核对首次新增入口、右边界、格 7、未知格无操作按钮。三档均通过。临时测试与日志在 `_build/p16-local-0d9341f/component/runner/test.cjs` 和 `component/host.log`，不随候选分发。

### 新手体验与未验项

独立上下文的模拟新手先问选哪份文件、为什么有未知、22 端口如何定位、筛选是否影响首次步数，以及何时没有矩阵。实机用隔离配置直接载入解包的候选扩展。尝试盾牌入口后桌面输入响应不稳定，改由测试宿主调用公开的「打开范围比较报告」命令。用 Computer Use 观察到 41 步报告的两条首次证据、格 5 和格 7 的不同结果，13 步报告的 24 个未知，及放大窗口下 12 步报告的 26 个未知。工作区信任提示未确认。

模拟新手能说明这五点，追问同一格的 `.3:22` 如何验证。补上[非代表包的两条命令](../bridges/vscode/README.md#p16-按方向核对范围报告)，实跑均退出 0，确认从放行变为默认丢弃。复问时能区分矩阵所选组合、扩展复算的格首代表包和单独追踪的实际报文。模拟问答不计入独立使用者。

**体验验收仍有缺口。** [页面脚本测试](../vscode-extension/test/range.test.cjs)和窄屏组件实测使用合成事件。手动安装、从文件选择器到鼠标或键盘展开及窄屏横向滚动的完整流程尚未得到可靠实测。后续需在可交互桌面重走并做真人试用。未跑 Linux、macOS、远端 CI、跨机复现和外部评测。外部报告只提供模型证据，代表包复算不能证明整格成立。当前完整范围追踪仅收 ACCEPT、DROP，拒绝方式变化仍用预览和 P14 对照。

## M19 两仓候选联合验收

2027-01-01（UTC） · 在 Windows 上用 Playgrounds 的本地 ZIP 与主仓的 0.3.8 模拟构建复验。均为本机候选，下列摘要仅对应这两份文件。主仓模拟提交 `4c54a5011308b01af9527b974d32177151e52d43` 只存在于仓外临时副本。

从本仓根目录运行 PowerShell。先比对 ZIP 与 Wasm 的独立摘要，再将 ZIP 解压到新目录并运行包内的核对脚本。成功时四次范围比较分别退出 4、4、3、3，两次追踪均退出 0，脚本退出 0。

```powershell
$zip = '_build/m19-offline-0d9341f/M19-local-candidate.zip'
$cli = Join-Path $env:TEMP 'fw-m19-aa9fd05f/repo/_build/release/4c54a5011308b01af9527b974d32177151e52d43/main.wasm'
$zipSha = '70852764d08d18b070e5458956563f5d3a58f94009c6d3fa0410965b87f63338'
$cliSha = '7ed8ae6031f42b73960568ce818612b3402754a7c5f600c709e8e0d3bc795d0c'
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256 -ErrorAction Stop).Hash -ne $zipSha) { throw 'ZIP SHA-256' }
if ((Get-FileHash -LiteralPath $cli -Algorithm SHA256 -ErrorAction Stop).Hash -ne $cliSha) { throw 'Wasm SHA-256' }
$out = Join-Path $env:TEMP ('playgrounds-m19-' + [guid]::NewGuid().ToString('N'))
Expand-Archive -LiteralPath $zip -DestinationPath $out -ErrorAction Stop
python -I "$out/moon-fwcheck-range/m19/verify.py" --cli "$cli" --sha256 $cliSha
if ($LASTEXITCODE -ne 0) { throw 'M19 verification failed' }
```

**临时文件失效时**　从[固定公开提交的干净源码](../vscode-extension/test/fixtures/m19/README.md#离线核对)重建支持 M19 的 CLI，使用可信构建方提供的新路径与摘要。若需复验 0.3.8 的发布流程，请主仓重新生成并核对模拟候选。若 ZIP 丢失，按[打包步骤](../bridges/vscode/README.md#在仓库根目录构建)准备 VSIX 和三套演示，在新的 `--directory` 目录暂存，再将目录内的文件直接打成新的候选 ZIP。独立记录新的摘要，替换上方对应的路径和摘要。公开 v0.12.0 ZIP 缺少这套输入及脚本。

**保留六份新增文件**　此次尚未跟踪的文件为 `scripts/test_m19_kit.py`、`scripts/test_m19_verify.py`、`vscode-extension/test/fixtures/m19/verify.py` 及该脚本旁 `examples/compare/` 下的 `ufw-before.v4`、`ufw-after.v4`、`ufw-related.json`。仅导出已跟踪文件的差异会漏掉这六份。

## M19 离线复算候选

2026-12-31 · 从 Playgrounds `0d9341fd2029d4b822ca149dc87d8d41e8e94869` 的干净工作区开始。仅限本地开发候选。Windows x64，MoonBit `1.0.0-rc3+59b6157b9`、Python 3.12.6、Node.js 26.13.0、VS Code 1.151.1。

**输入与报告**　从 [Moon-Fwcheck `22f268a`](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/22f268a1a9c86242fde2bf9df34ba166f8835980/examples/compare) 的 Git 对象逐字节提取[旧规则、新规则、查询](../vscode-extension/test/fixtures/m19/README.md#来源与许可)，分别为 161、153、133 字节。上游 Apache-2.0 许可的 SHA-256 为 `c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4`，与范围样例共用的许可仅有 LF 和 CRLF 的区别。四份报告分别与本仓 v0.12.0 标签及原发布 ZIP 核对，字节一致。

**可信构建**　按完整提交号只读归档到独立临时目录，保持 LF，运行 `moon build --target wasm --release cmd/main`。下表仅记录本机这次构建，不作为其他构建的通用摘要。三个 CLI 的 `--version` 都是 `moon-fwcheck 0.3.7`。

| 来源 | 本次 main.wasm 的 SHA-256 | 实际结果 |
| --- | --- | --- |
| [M19 提交](https://github.com/Dieci-Faust/Moon-Fwcheck/commit/22f268a1a9c86242fde2bf9df34ba166f8835980) 与 [后续公开提交](https://github.com/Dieci-Faust/Moon-Fwcheck/commit/edc4929a51e2c5f88b28d604b37c9fb2abff3743) | `6ef42745e1b7c67625d9e7fe920241bd928ad97b42f3d9f176017342b915091a` | 两次独立构建均通过四报告和双侧追踪 |
| [旧标签 v0.3.7](https://github.com/Dieci-Faust/Moon-Fwcheck/commit/9a8fff8329e2f4e156ed7740cd0e89a836b35e8b) | `c0029851400d6d01e56d309359fca1b80136c800114a80808525ed72d20c9023` | 首次比较提示 `unexpected range field`，单独追踪拒绝 `--ctstate`，均退出 2 |

**干净解压**　从全新的 `--directory` 暂存目录制作本地 ZIP，在空目录解压。68 项内部摘要通过。与正式包相比，新增三份输入、`verify.py` 与说明，另更新 `先读我.txt`、`SOURCE.txt` 和 `SHA256SUMS`。包内没有 Wasm。原 ZIP、外部清单和 VSIX 保持原样，隔离重建和包内的 VSIX 均与原附件一致，SHA-256 为 `907adf52ecb2f288a92100c3f6b902a157eb951fb31898d1254736794dc72a1f`。[接收验收](../scripts/check_artifacts.py)用解压后的扩展重开三套演示、M18、M19 和四地址评审。

**复算与拒绝**　分别从解压的 `m19` 目录和目录外启动[核对脚本](../vscode-extension/test/fixtures/m19/verify.py)。普通与紧凑报告各退出 4，缺状态和总预算 5 各退出 3，四份输出逐字节一致。端口 80 两侧 `trace --ctstate RELATED` 均退出 0，包含来源、诊断及全部步骤的输出匹配。旧版第 4、5 行跳转后放行，新版第 4、5、3、2 行依次跳转、跳过、返回、默认丢弃。错误摘要、旧 CLI 和逐份追加换行的七个原件均被拒绝，核对脚本退出 2。独立复核发现 Windows 缺少 `moonrun` 时只报系统错误，修订后以空 `PATH` 实测提示具体工具名及搜索路径。

**回归**　[打包和接收](../scripts/test_m19_kit.py) 4 项、[脚本](../scripts/test_m19_verify.py) 5 项通过。CI 用标准库模拟命令返回值，覆盖退出码、标准错误、报告换行和保留相同裁决但替换轨迹的反例。七模块 Wasm 与 JS 每后端各 150 项通过，Node 83 项、12 组双版预览、11 份 M18、36 项公开查询坐标、P6–P9 和 P13/P14 通过。四地址 P10 演示离线生成与复验均返回 4，证据完整。

**宿主与未覆盖项**　前两轮安装测试在已有工程中触发 90 秒超时。单独重跑 `npm --prefix vscode-extension run test:host`，沿用原时限、VSIX 和测试，空窗口及已有工程均通过，包括紧凑 M19、切回 M18 和过期处理。本次仅做本地候选验收，未跑远端 Actions、Linux、macOS、跨机复现或手动新手体验，未计入独立使用者试用。未接触留出集。

## v0.12.0 发布附件和 Actions 构建

2026-12-31 · [发布提交 `c0a8cbc`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52917007597)的 23 个作业全部通过。匿名下载[正式附件](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.12.0)，对照同页的 [SHA256SUMS.txt](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.12.0/SHA256SUMS.txt) 核对 ZIP 与单独的 VSIX。包内 63 项摘要均一致，两份 VSIX 逐字节相同。用下载的扩展重开三套演示、两组 M18 样例、四份 M19 报告和本地合成的四地址评审。

正式附件采用通过安装测试的 Windows 构建。与同一提交的 Ubuntu 整包比较，仅 VSIX 和内部校验清单不同。解包后 `engine.mjs` 与 `policy.mjs` 各两行数字的指数补零方式不同，统一指数写法后内容相同。校验各自的下载时请使用对应来源的摘要。

## P15.4 紧凑报告与固定连接状态

2026-12-31 · 本地候选扩展 0.12.0，Windows x64、VS Code 1.151.1、MoonBit RC3、Node.js 26.13.0、Python 3.12.6。复测时的上一正式版为 [v0.11.1](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.11.1)。[本仓原提交的 23 个作业](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52649392208)已通过，以下结果来自本次 Windows 本地验证。

**实际界面**　用 Computer Use 在两个独立便携配置中分别载入解开的正式版和候选版 VSIX。从盾牌点「打开范围比较报告」，选择[同一批文件](../vscode-extension/test/fixtures/m19/)。正式版打开 `related.json` 时提示「模型字段、网卡名称或方向无效」，打开 `related-compact.json` 时提示「范围报告字段缺失或包含不支持的字段」。候选版重走原入口，两份都能打开，切换时保留所选目录。

| 模拟新手的问题 | 候选版实测 |
| --- | --- |
| 两份报告显示的结果相同吗？RELATED 意味着什么？ | 两者都标出「固定连接状态 RELATED · 只读」和「外部报告，未复算」。紧凑版另有格式标识。仅对与已有连接相关的流量，`192.0.2.10:42000` 到 `198.51.100.20` 的 TCP 80、81 从放行变为丢弃 |
| 哪条规则决定了结果？怎样复查？ | 首差格 0，代表包取端口 80，旧版第 5 行放行，新版第 2 行默认丢弃。没有复制或定位按钮，提示用同版 CLI 分别运行 `trace`，保留 `--ctstate RELATED`。取消再勾选「收回放行」，同一格隐藏后恢复 |
| 两份未知结果有何不同？ | `missing.json` 双侧第 5 行均缺少状态，0 步。按场景提供状态后重跑。`budget.json` 已给出状态，右侧到第 2 行之前用完 5 步总预算。页面建议提高 `maxTotalSteps`。两者均有 2 个组合未知 |

**模拟问答**　独立上下文的子智能体先提问，收到实测界面信息后能区分连接状态与访问变化、两个端口与一个来源、两类未知和筛选隐藏的结果。它追问如何确认规则顺序和 CLI 版本。报告只提供来源名称，试用包的 `moon-fwcheck-range/SOURCE.txt` 补充了生成提交及两份规则的顺序。外部报告需向生成方核实原件与版本。模拟问答和开发者操作均不计入[独立使用者反馈](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/issues/2)。未手动走安装向导。

**接口复测**　修订前，名为“未提供”的接口与省略的接口显示相同。用上游 IPv6 转发示例固定 UDP 53、`NEW`、出接口 `wan0`，从盾牌重新打开两份紧凑报告。修订版给实际接口名加引号。勾选「动作未变」展开格 0，双侧均跳过第 7 行，按第 4 行默认丢弃。提示使用 `--ctstate NEW` 和两个接口参数。省略入接口时，界面显示「未指定（省略参数）」，双侧第 7 行提示缺少入接口，0 步且结果未知。再打开 `related-compact.json`，提示使用 `--ctstate RELATED`，无需传接口。模拟新手能区分两种输入，也指出外部报告没有 CLI 版本号，复查前需向生成方确认。

**上游实测**　以 [`22f268a`](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/22f268a1a9c86242fde2bf9df34ba166f8835980) 的 Wasm CLI 生成 33 对报告。11 组 M18 查询各跑全局和局部分区，另将 UFW 的 `NEW`、`ESTABLISHED`、`RELATED`、缺状态、总步数 5 各跑两种分区，最后跑一组[四轴长路径](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/22f268a1a9c86242fde2bf9df34ba166f8835980/benchmarks/m164/check_output.py)。上游展开器逐字节还原全部普通报告，扩展读到的两种编码投影一致，11 份全局普通报告与 M18 存档相同。长路径普通版 16,777,216 字节、紧凑版 3,043,147 字节，均只收回 1 个组合的放行。

另用同一构建执行[上游单包复查](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/22f268a1a9c86242fde2bf9df34ba166f8835980/docs/m19.md#回放差异)。固定 `--ctstate RELATED`，端口 80 与 81 各查左右两侧。端口 80 的两条路径与原报告逐字段一致。端口 81 仅代表包的目的端口不同，两侧执行步骤、最终动作和停止位置均相同。

**覆盖校验**　两个来源与两个端口共有 4 个组合。先给两个来源共同分配 80，再按来源单独分配 81，虽然总体积正确且互不相交，却在端口尚未遍历完时改变了来源区间。新的相邻格检查与上游一致，拒收该排列。用 256 个来源各一格、每格两端口且总预算为零的合成报告对照同一版 JS 引擎修改前后，未知计数均为 512。预热 8 次后交替测 15 轮、每轮 6 次，单份 `rangeReport` 耗时中位数约从 2.57 ms 降至 1.22 ms。此数字只适用于本机这组输入。

**自动化**　七模块 Wasm 和 JS 每后端各 150 项，编辑器占 62 项。Node 83 项、12 组双版预览、M18 的 32 个完整格和 22 个未知格、26 项留出集初筛、回放及四地址评审复验均通过。真实宿主在空窗口和已有工程分别安装了候选包，检查 M19 紧凑报告、过期处理与切回 M18。开发 ZIP 内 63 项摘要通过，独立 VSIX 和包内 VSIX 相同。[接收端](../scripts/check_artifacts.py)用其中的扩展重开三套演示、两组 M18、四份 M19 与四地址评审。Windows 文件符号链接测试受本机权限限制，目录联接和硬链接已测。

## v0.11.1 发布附件和 Actions 构建

2026-12-29 · 校验[正式下载](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.11.1)时使用同页的 [SHA256SUMS.txt](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.11.1/SHA256SUMS.txt)。公开 ZIP 中的扩展与单独下载的 VSIX 逐字节相同，均来自通过本地安装测试的 Windows 构建。两者与 [Ubuntu 构建](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52647442463)的 VSIX 摘要不同。

比较两份整包，除 VSIX 和随之变化的内部校验清单外，其余文件均相同。解开 VSIX 比较，差异只出现在 `engine.mjs` 和 `policy.mjs` 各两行数值表中。Windows 写作 `1e+012`，Ubuntu 写作 `1e+12`。四张表逐项转换为双精度数后，二进制表示一致。两份构建均通过[样例复验](../scripts/check_artifacts.py)。

## P15.3 从样本预览到范围报告

2026-12-29 · 扩展 0.11.1，Windows x64、VS Code 1.151.1、MoonBit RC3。一个子智能体模拟第一次接触工具的使用者，提出安装、文件选择、计数和未知结果等问题。主智能体用 Computer Use 操作隔离的桌面窗口。两者均不计入[独立使用者反馈](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/issues/2)。

| 模拟使用者关心的问题 | 实际操作与结果 |
| --- | --- |
| 两个 JSON 选哪个？四个样本相同代表整个网段吗？ | 0.11.0 从样本转到报告时需要重新找目录。0.11.1 在「比较两版」第三步提示 `packets.json`，只对四个样本给出相同结论。「打开范围比较报告」从 `10-ssh` 开始，手动选 `report.json` |
| 255 是 IP 数还是组合数？复算的是谁？ | 只有来源变化时二者相等。页面列出唯一保留放行的 `192.0.2.10`。格 0 实际复算 `TCP 192.0.2.0:42000 → 198.51.100.20:22`，左第 8 行、右第 3 行 |
| 复制出来的内容交给谁？ | 在 `05-budget-7` 的格 1 点击复制，粘到查找框核对单元素数组，含 UDP 53、`FORWARD`、`lan0`、`wan0` 和 `maxSteps: 2`。命令行 `compare` 另传 `--family ipv6`。在扩展内点「复算并定位」，确认旧第 7 行与新第 4 行 |
| 端口 54 也会丢弃吗？ | 右侧分栏展开格 2。总步数 7/7，左侧尚未开始，双侧均为 0 步，无完整路径。页面提示尚不能确定是否放行，可提高本例总预算重新生成 |

**操作范围**　交互复测用独立配置载入解开的 VSIX。首次从仓库内查看示例时遇到 VS Code 信任提示，未授予信任，改在仓库外用解压副本复测。没有手动走「从 VSIX 安装」。最终构建由[宿主测试](../vscode-extension/test/host.cjs)在空窗口和已有工程中分别安装，核对两组原件和四个选区。

**最终构建**　[回归测试](../vscode-extension/test/range.test.cjs)补测等值 IPv6 文本、50000 步和 256 格上限，避免把同一地址显示为区间或建议超限。Wasm 和 JS 各 56 项、Node 75 项、双版预览 12 组通过。11 份报告的 32 个完整格与 CLI 两侧路径一致，22 个未知格均拒绝复制和定位。[整包验收](../scripts/check_artifacts.py)核对 59 项摘要、两份模板、独立 VSIX、三套演示与四地址评审。用 M18 的 Wasm CLI 分别读取 05、10 模板，均返回预期的差异退出码 4，输出与原报告逐字节相同。

## P15.1 与 P15.2 代表包复查

2026-12-29 · 源码版 0.11.0，Windows x64、MoonBit RC3、Node.js 26.13.0、Python 3.12.6、VS Code 1.151.1。沿用 Moon-Fwcheck 0.3.0 的公开根包和 CLI。固定 CLI 只用于验收。新功能在安装后离线运行。

| 复测 | 本地结果 |
| --- | --- |
| [代表包与定位](../bridges/vscode/engine/range_replay.mbt) | 编辑器 Wasm 和 JS 各 56 项，Node 72 项。11 组 54 个格中，32 个完整格的单包查询对应 64 条 CLI 路径，逐步相同，UTF-16 停止坐标一致。22 个未知格均拒绝复制和定位 |
| [来源](../vscode-extension/test/rangeTrust.test.cjs) | 11 组已知原件与 Python 生产方摘要逐一对照。已知报告不能用新摘要换掉原文。外部摘要须独立取得，改变顺序、BOM、换行或内容使原摘要失效 |
| [宿主](../vscode-extension/test/host.cjs) | 在空窗口和已有工程安装，05 格 1 选中第 7 行 `-A` 和第 4 行 `:FORWARD`，10 格 0 选中第 8 行 `-A` 和第 3 行 `:INPUT`。拒绝反序、过期和未保存的硬链接编辑。Windows 没有文件符号链接权限，另实测目录联接 |
| [打包和接收](../scripts/check_artifacts.py) | 开发 ZIP 内 57 项摘要通过，VSIX 与单独安装包一致。用包内扩展复核 05 和 10 两对原件、两包、四处坐标，重开原三套演示和四地址评审。12 组 P12 对照摘要与 11 组策略双入口检查通过 |

**两个反例。** 把 10 的旧规则从 `/24` 缩到 `/28`，三个下界地址 `.0`、`.10`、`.11` 的路径都未变，但 `.128` 的动作已经改变。另将 22 个未知格的下界单独交给 CLI，得到 15 个相同、7 个裁决变化。单包追踪不能恢复全域准入条件和共享预算。扩展只接受完整格，绝不把单包结论回填为整格裁决。

**过期检查。** 在两栏已打开、报告摘要尚未返回时通过另一条路径编辑左侧规则，原先并发核对可能遗漏脏别名。现在等待报告验证后再读两侧规则，最后核对别名和编辑器版本。见[确定性回归](../vscode-extension/test/state.test.cjs)。[P10 校验器](../scripts/review.py)的源码摘要已更新，使用新目录 `_build/p152-review-demo` 通过独立重建和离线复验。

## P15 外部范围比较报告

2026-12-29 · Windows x64，MoonBit 0.1.20261218、moonc 1.0.0-rc3、Node.js 26.13.0、Python 3.12.6、VS Code 1.151.1。扩展源码 0.10.0 沿用 Moon-Fwcheck 0.3.0 注册表依赖和原有 npm 开发依赖。M18 的输入格式固定在[上游 `386e411`](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/386e411c9cdebaacb054f087d2387673b885abc1/docs/m18.md)，无需本地 M18 可执行文件。

| 复测 | 本地结果 |
| --- | --- |
| [引擎](../bridges/vscode/engine/range_wbtest.mbt)和[后台读取](../vscode-extension/test/range.test.cjs) | 编辑器 Wasm、JS 各 51 项，Node 共 62 项。11 个原始报告与预期逐项吻合。另测两侧地址与端口均取完整闭区间，未知组合数为 2 的 288 次方 |
| [真实宿主](../vscode-extension/test/host.cjs) | 空窗口和已有工程均成功安装并打开单份报告。改动磁盘字节、通过硬链接编辑未保存时旧页过期。Windows 本次未获创建文件符号链接的系统权限，目录联接分支已实跑 |
| P12、P13、P14 | 12 组预览的固定摘要未变。11 组策略报告在两个入口均通过，伪造字段和删除推定前提后重算摘要的副本仍被拒绝 |
| 三套演示和四地址评审 | 用本地 ZIP 中的 VSIX 重新打开。四包第 4 项两侧均放行，停止在第 6、8 行。SSH 收回 `192.0.2.128/25`。66 条抓包记录有 33 个裁决变化、17 个路径变化、16 个相同。四地址反例为 `.0`，回归代表包为 `.2` |

另做一次本地兼容性抽查。用上游 Native CLI 在全局、局部分区下切换入口、用户链、四轴范围和预算，358 份 JSON 中有 132 份不同、16 份等价、176 份未知和 34 份仅诊断。逐格用 Python 地址整数与闭区间长度核对四项统计，未见差异。另有 4 次非法接口请求只产生标准错误。此项只对照输出结构和汇总，不能验证上游的规则语义。常规自动化固定使用[仓内样例](../vscode-extension/test/fixtures/m18/)。

P10 检查程序摘要覆盖编辑器引擎源文件，因此本次有变化。用新目录运行 `python scripts/check_review.py --demo _build/p15-review-demo` 通过，保留[旧版本复验方式](review.md#复验旧记录)。

使用原 P10 固定的 Linux RC1 复现了编译失败，RC1 不支持当前 `BigInt(1)` 和 `BigInt(0)` 构造语法。[统一安装脚本](../.github/actions/review-tools/install_moonbit.py)固定三平台 RC3 及 core。Windows 和 WSL Ubuntu 24.04 分别用已核对摘要的归档安装到临时目录，均报告 `moonc v1.0.0-rc3+59b6157b9`。WSL 中 P10 所需的三个构建均通过。

另复现了打开刚写入的 JSON 时，延迟到达的创建通知会让字节未变的报告被判为过期。[宿主](../vscode-extension/src/range.ts)现在对同一身份、摘要和未保存编辑最多核对三轮。真实不匹配立即失效，持续变化时不发布视图。[确定性测试](../vscode-extension/test/state.test.cjs)覆盖单次迟到、持续通知和前一报告晚返回。

## Moon-Nftcheck 联合回放

2026-12-27 · Windows，MoonBit 0.1.20261126，Node.js 26.13.0。[下游模块](../bridges/nftcheck/moon.mod)直接导入 Moon-Nftcheck 0.1.0 和 Moon-Fwcheck 0.3.0 的注册表根包。Wasm 与 JS 各通过 9 项，三份规则的 12 条结果逐字节符合[手写预期](../bridges/nftcheck/fixtures/expected.txt)。另用 Wasm 命令核对文件、MoonCap 标准输入、BOM 和 CRLF。最后一条报文缺少接口或地址不合法时退出 2，标准输出为空。

[共享验收脚本](../scripts/check_consumer.py)参与 P10 的检查程序摘要。用新目录重建和离线复验均通过。旧记录仍应使用原提交复验。此模块在本仓源码中嵌入相邻目录的共享样例，未作为 Mooncakes 库发布。

## Moon-Netpol 联合示例初筛

2026-12-27 · 在 Windows 用固定的 M10 脚本运行 `python scripts/test_screen_holdout.py --fwcheck ../Moon-Fwcheck`，18 项通过。另从 [Moon-Netpol `5c3ea66`](https://github.com/Dieci-Faust/Moon-Netpol/tree/5c3ea66a9b2b76036e780f4f5cb64b3497c07e6d/examples/playgrounds) 复核 6 份实际输入，分别改名后均按 `seenContent` 排除。已见记录仅用于[避免评测样本重复](holdout.md)，未测量集群可达性。

## Mooncakes 下游导入

2026-12-27 · 本地 `moon check` 可以使用 `dev_build` 生成的示例，`moon publish --dry-run` 解压检查时发现 P1 和 P5 分别缺少 `sample_rules` 和 `example`。两个程序改用模块内的文本常量，并在[模块验收](../scripts/check_consumer.py)中与规则文件逐行核对，保留缩进、制表符和末尾换行。旧检出的两个生成文件不再参与编译。

三个 0.1.0 模块各自包含使用说明和 MIT 许可证。分别将打包内容解压至临时目录，独立可执行包按说明导入 P1 的 `/example`、P5 和 P14 的 `/engine`。Wasm 和 JS 的输出一致，分别得到两条 SARIF 记录、第 2 行默认 DROP、`192.0.2.2/31` 回归。

正式发布后运行 `moon -C bridges/policy update`。在三个空白项目中分别用 `moon add` 从注册表安装 [fwcheck_policy](https://mooncakes.io/docs/Dieci-Faust/fwcheck_policy)、[fwcheck_vscode](https://mooncakes.io/docs/Dieci-Faust/fwcheck_vscode) 和 [fwcheck_consumer](https://mooncakes.io/docs/Dieci-Faust/fwcheck_consumer) 的 0.1.0 版。注册表索引、发布 ZIP 和下载缓存三方的 SHA-256 一致。按各自说明运行 Wasm 与 JS 示例，输出与上面的本地解包测试一致。

## 真实内核、初筛修复和放行变化

2026-12-27 · [原始计数及离线复核](kernel/)使用 WSL2 Linux 6.18.54.1 与 iptables、ip6tables 1.8.10（nf_tables）。28 条公开查询、1 条补接口对照和 4 条放行变化查询的裁决、类型和终止行均与已发布根包一致。8 条原查询不适用，未计入内核测量。[上游模拟动作](../bridges/minimal-consumer/cases/README.md#来源与改编)另核对 Kubernetes 的 DROP、ACCEPT 和 REJECT 三项。未使用待封存样本。

| 本地检查 | 结果 |
| --- | --- |
| Windows，MoonBit 0.1.20261126，Python 3.12.6，Node.js 26.13.0 | 六模块 Wasm 和 JS 各通过 9、6、21、11、45、32 项测试。根包版本 0.3.0 |
| 初筛与真实计数 | M10 初筛 16 项通过。一个 IPSet 家族变体和八个改名副本原来都待复核，修复后全部排除。内核离线检查 6 项通过，另逐一清零 94 个非 OUTPUT 命中计数均被拒绝 |
| 编辑器 | 36 项公开查询在单查询导出和批量入口结果一致，另补 `br-off` 核对第 10 行。47 项 Node 测试、12 组预览与固定 CLI 对照通过 |
| 策略 | [两地址示例](../bridges/policy/README.md#按网段核对放行变化)离线生成、复验均退出 4。VSIX 在两个入口打开 11 组报告，拒绝伪造派生字段和遗漏推定默认放行前提后重算摘要的报告。P6–P10 验收通过 |
| 安装测试 | 发行版 VSIX 0.9.0 在 VS Code 1.151.1 的空窗口和已有工程安装通过，核对实际选区和过期跳转。[公开下载的 v0.9.0](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.9.0) 与本地验收件逐字节一致。三套演示中共 45 份文件与 v0.6.1、v0.8.0 相同 |

## 公开规则与外部初筛

2026-12-27 · Windows、MoonBit 0.1.20261126、Node.js 26.13.0、Python 3.12.6。P1 两个后端各通过 8 项测试。原入口的 SARIF 字节一致。

| 检查 | 本地结果 |
| --- | --- |
| [公开案例](../scripts/check_cases.py) | 10 份快照中有 2 份 IPv6。36 项查询均符合手写预期，32 项给出明确裁决，3 项因连接状态未建模、1 项因缺入接口而未裁决 |
| [编辑器](../scripts/check_case_editor.mjs) | 对照 v0.8.0 发行 VSIX 中的 `engine.mjs`，与本机构建逐字节一致。核对查询顺序、裁决类型、停止链、源码与 UTF-16 范围。Moby 第 5 项先进入隔离链，缺接口停在第 10 行，已修正初版预期。这里只测追踪入口 |
| [筛选器](../scripts/test_screen_holdout.py) | 14 项测试含 3 项真实 M10 脚本对照。同名变体 5 份、改名副本 10 份全部排除。额外实测 Windows 扩展路径别名，拒绝仓内元数据、硬链接及仓内临时目录 |

上述结果仅用于回归。外部候选的接收、复核及证据要求见[初筛指南](holdout.md)。

## SARIF 工具选型

[P4](../bridges/sarif/) 使用 MoonBit 原生 `Json` 按序合并完整 run，配合 [bobzhang/jsonschema 0.1.7](https://github.com/bobzhang/jsonkit.mbt/tree/main/jsonschema) 校验结构。选择 [Microsoft sarif-tools 3.0.5](https://pypi.org/project/sarif-tools/3.0.5/) 作为外部合并对照。该项目提供 [CLI 和测试](https://github.com/microsoft/sarif-tools)及[持续验证](https://github.com/microsoft/sarif-tools/actions/runs/40578401392)。主要依据是它能保留本项目实际使用的诊断、路径和自定义属性。

在 Windows、`moon 0.1.20261126`、`moonc v1.0.0-rc1` 下，使用主仓 v0.3.0 的[四包样例](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/examples/compare/packets.json)生成双版 SARIF。原始报告有 2 个 run、11 条结果，其中 8 条为追踪。表内数字为读写一次后仍保留相应字段的结果数。

| 工具 | `codeFlows` | `packetIndex` | `relatedLocations` | 结论 |
| --- | ---: | ---: | ---: | --- |
| 主仓原始报告 | 8 | 8 | 2 | 保留为对照 |
| [MoonSARIF 0.4.0](https://github.com/Noverberrain/MoonSARIF/blob/baa0776706962ee47d3a1a4ae989f08a85411051/types.mbt#L63-L76) | 0 | 8 | 2 | 原包在该工具链上编译失败，表中为临时修正 `to_json` 调用后的结果，8 条追踪的 `kind` 也丢失 |
| [sarifkit 0.1.3](https://github.com/Derk2006/sarifkit/blob/82ac511da551734136e95d6859191c809c0ee526/json_codec.mbt#L435-L477) | 0 | 0 | 0 | Wasm 和 JS 均可编译，轻量读写会丢失属性与规则定义 |
| Microsoft sarif-tools 3.0.5 | 8 | 8 | 2 | `sarif copy` 额外记录转换信息，原有 run 内容全部保留 |
| [P4 MoonBit 合并](../bridges/sarif/merge/merge.mbt) | 8 | 8 | 2 | 前两个 run 与比较原件完整相等，保留顶层 `$schema`，不添加转换信息 |

微软工具会改写顶层 `$schema`，并在每个 run 增加 `conversion`，其中可能含本机绝对路径。始终保留原件，临时合并件仅用于对照。上述结论只覆盖列出的版本和样例。

## P4 验证了什么

[官方 OASIS SARIF 2.1.0 Schema](../bridges/sarif/schema/NOTICE.md) 按 Draft-07 嵌入，构建和运行均无需加载报告指向的 Schema。`python scripts/check_consumer.py sarif` 在本地重建双版比较和单版静态分析。合并后有 3 个 run、14 条结果、8 条追踪和 4 处关联位置。第 4 个包的 `classification` 为 `pathChanged`，`firstDifference` 在第 6 行，新路径依次经过第 6、7、8 行。

对副本删除首条追踪的 `codeFlows` 后，Schema 校验仍通过。对照原件的 `--verify` 返回 `1`，也能检出 run 被重排、数字精度丢失及自定义属性变动。它无法判断原件是否真实完整，也不会重定位跨 run 的引用。详见[命令和反例](../bridges/sarif/README.md#合并与核对)。

## 复测外部工具

P1 与 P4 的默认验收无需安装 Python 第三方包。P4 的 Ubuntu CI 额外运行外部对照。本地可在仓库根目录创建独立虚拟环境，以下为 Windows PowerShell 命令。

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install sarif-tools==3.0.5
python scripts/check_consumer.py --sarif-tools .venv\Scripts\sarif.exe
python scripts/check_consumer.py sarif --sarif-tools .venv\Scripts\sarif.exe
```

Linux 或 macOS 对应路径为 `.venv/bin/python` 和 `.venv/bin/sarif`。脚本在临时目录合并 P1 的 Wasm、JS 两份单 run 报告或 P4 的两份 CLI 原件，排除新增的 `conversion` 后逐个核对所有 run。

上表使用的双版报告另从主仓 `v0.3.0` 标签目录生成。按[发布说明](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/docs/release.md)准备并校验 `main.wasm`，在虚拟环境中运行以下命令。使用 Bash 或 PowerShell 7.4+ 保留 UTF-8。

```sh
moonrun main.wasm -- compare examples/ai-order.v4 examples/compare/after.v4 examples/compare/packets.json --format sarif > compare.sarif
moonrun main.wasm -- analyze examples/ai-order.v4 --format sarif > single.sarif
sarif copy -o copied.sarif compare.sarif
sarif copy -o merged.sarif compare.sarif single.sarif
```

合并预期为 3 个 run、14 条结果。逐个核对 `runs` 的顺序、规则定义、报告位置、路径及 `properties`，包含 `side`、`packetIndex` 和 `firstDifference`。

## P2、P3 的实测边界

- **[P2 地址清单](../bridges/ipset/)**　[IPSet 0.3.4](https://github.com/tc-adventureking/moon-ipset) 各入口的默认值不同。`ip_network` 默认拒绝 `192.0.2.10/24`，`IpSet::from_cidrs` 和主仓 `IpRange::parse_cidr` 会归一化成 `192.0.2.0/24`。归并命令先用 `Cidr::parse(strict=true)` 检查所有输入。两个地址族的 40 个样例裁决都相同，但归并消除了重复项诊断，36 个查询的步数改变。保留主仓逐规则审计。
- **[P3 离线查询](../bridges/mooncap/)**　[MoonCap 0.1.0](https://github.com/usagi-star/mooncap/tree/v0.1.0) 公开子包负责解码，主仓根包检查数据包模型。将输出和独立参考查询分别交给 `v0.3.0 compare`，四包报告逐字节一致。这里的 P3 基线使用经典 RAW IPv4/TCP，扩展范围见下方 P8。主仓示例适用 [Apache-2.0](../bridges/mooncap/fixtures/LICENSE)。

## P5 编辑器坐标与宿主

[P5](../bridges/vscode/) 使用主仓 [`cmd/web`](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/cmd/web/pkg.generated.mbti) 和根包，两个后端都从 Mooncakes 安装。验收脚本对 P1–P4 仍只允许导入主仓根包。VS Code 使用打包后的 JS，在后台线程中处理当前缓冲区。

[词法器](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/lexer.mbt#L64-L93)按 Unicode 码点计数，[桥接入口](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/cmd/web/bridge.mbt#L126-L141)去掉至多一个开头 BOM。VS Code 的行与字符从 0 开始，字符偏移按 UTF-16 码元计。实测如下。

| 场景 | 主仓 `(行, 列, 长度)` | VS Code `行 [起, 止)` | 实际文本 |
| --- | --- | --- | --- |
| [IPv6 样例](../bridges/vscode/fixtures/unicode.v6)注释与错误端口各有一个 🌙 | `(3, 70, 4)` | `2 [70, 75)` | `BAD🌙` |
| [Windows 宿主测试](../vscode-extension/test/host.cjs)的 IPv4 错误端口 | `(3, 50, 4)` | `2 [50, 55)` | `BAD🌙` |
| [HTTPS 样例](../bridges/vscode/fixtures/https.v4)制表符后的遮蔽诊断 | `(5, 2, 2)` | `4 [1, 3)` | `-A` |
| 上一条诊断关联的先行规则 | `(4, 3, 2)` | `3 [2, 4)` | `-A` |
| 原文以 U+FEFF 和 `BAD🌙` 开头 | `(1, 1, 4)` | `0 [1, 6)` | `BAD🌙` |

主仓缺入口链时把停止位置指向表头，缺表时 `stopSpan` 为 `null`。关联与停止位置分别转换，保留缺失状态。跳转按执行次序排列，允许先进入用户链再返回到行号更小的调用方。

本地实测为 Windows、VS Code 1.151.1、Node 26.13.0 和 `moonc v1.0.0-rc1`。使用独立用户配置安装 VSIX 后验证自动激活、双文件、未保存编辑、诊断关联与追踪选区。语言贡献本身在本次测试中没有触发自动检查，扩展显式声明两项 `onLanguage`。扩展 API 类型基线为 1.96，未逐版本实测。

## P6 双版回放

[合成演示](replay.md)把 P3 的有序查询交给固定 CLI，使用同目录的 `before.v4` 与 `after.v4` 作为 URI。P4 的独立样例 URI 带有 `fixtures/` 前缀，验收只替换参考样例中的这两个路径，再逐字段比较。保留两个比较 run 和一个旧版静态 run。

| 对照 | 通过条件 |
| --- | --- |
| CLI 与扩展 | CLI 生成的合并件与扩展内 MoonBit 从快照和查询复算出的紧凑 SARIF 一致，四项分类计数一致 |
| 路径与数据 | 不同目录生成的样例逐字节一致，规则改动并更新摘要后，旧报告仍被拒绝 |
| 未裁决 | 重复记录各自保留。缺少入口接口时分别保留 `missingInputInterface`，不合成确定裁决 |
| 编辑器 | 第 4 包可在两栏定位分歧、停止位置和中间步骤。修改磁盘或另一侧未保存的缓冲区后拒绝跳转 |
| 数量 | P3 与 CLI 可处理 256 条。P6 每次最多 64 条。自 P8 起，65 条同族记录分为 64 + 1，截断仍整份拒绝 |

`--verify` 覆盖生成的快照、查询、报告和清单。PCAP 未放入报告包，只能从已保存的五元组复算。P6 不是通用 SARIF 浏览器，其他工具重排或重写的报告需保留其原件。

## P7 策略验证与反例回放

[策略引擎](../bridges/policy/)固定 `Dieci-Faust/moon_fwcheck@0.3.0` 和 `tc-adventureking/ipset@0.3.4`。范围验证使用已校验的 `main.wasm`，编辑器通过独立的 JS 构建读取报告和复算代表包。测试用的规则把 SSH 来源从 `192.0.2.0/24` 缩至 `/25`。

| 对照 | 实测结果 |
| --- | --- |
| 四包回放与范围验证 | `compare` 四包全为 `same`。按三条独立预期各枚举 256 个源地址，前后两版的区域均无缺漏和重叠。新版 2 项符合，1 项违反 |
| 确认回归 | 旧版已符合与新版违反的交集为 `192.0.2.128/25`。另一例将一个 `/30` 的前半设为未知、后半设为符合，新版全违，回归仅有后半 `/31` |
| 既有违反和新增回归并存 | [四地址示例](../bridges/policy/README.md#首个反例和新增回归)的两版均为 `VIOLATED`。代表包 `.0` 两版均为 DROP，`.2` 和 `.3` 从 ACCEPT 变成 DROP。`regressed` 为 `192.0.2.2/31`，生成与复验均返回 `4` |
| 代表包 | 新版选中下标 1 的区域，从 `.128` 开始。旧版区域下标 0，从 `.0` 开始。按 `.128` 复算两侧，保留实际步骤、停止位置和坐标，首次分歧在第 8 行 |
| 未知与假设 | REJECT 满足 NO_ACCEPT，但违反 DROP。缺入口接口保留 `missingInputInterface`，缺表不补造停止坐标。裸片段使用默认 ACCEPT 时显示 `implicitDefaultAccept` |
| 完整性 | 复验拒绝更新摘要后改写的回归网段。代表包复算拒绝改动旧版中间步骤的坐标。两层清单、未保存的要求和伪造结论均经检查 |

扩展 0.3.0 同时接受 P6 的 `replay.json` 和 P7 的 `policy.json`。0.2.0 只能打开前者。P7 的完整范围复验入口是 `python scripts/policy.py --verify 目录`，只在给定快照、要求和验证预算内成立。编辑器使用原件核对分区集合，逐项复算一个代表包，不在宿主内运行外部 CLI。

## P8 离线双栈输入

复用 `usagi-star/mooncap@0.1.0` 的 `capture`、`link`、`net`、`transport` 等公开子包。MoonCap 会跳过部分不认识的 PCAPNG 块，[下游预检](../bridges/mooncap/bridge/pcapng.mbt)先检查允许的块类型、长度和接口，再核对每个 EPB 都对应一个查询。IDB 的 snaplen 必须为正。接口元数据只用于解码，不能据此补造 iptables 的入接口。

| 对照 | 结果 |
| --- | --- |
| 容器与链路 | 合成经典 PCAP、PCAPNG 分别配 RAW、Ethernet II，四种均可还原 256 条混合查询。测试含双字节序、多接口、VLAN、奇数长度载荷、零填充和校验失败 |
| 可复现性 | 同一 66 条记录以经典 RAW PCAP 和 Ethernet II PCAPNG 输入，生成的所有回放数据文件逐字节一致。原始文件和时间戳未写入报告 |
| 独立文件工具 | [dpkt 1.9.8](https://pypi.org/project/dpkt/1.9.8/) 写出的两份文件跨格式复验通过。129 条 IPv4 和 127 条 IPv6 分成 64、64、1、64、63 五批。129 个裁决变化，63 个路径变化，64 个相同 |
| 记录映射 | 66 条演示分为 64、1、1。第 2 条定位第三批 `.v6` 第 3 行，第 66 条定位第二批 `.v4` 第 6 行和第 8 行。跨批改动、记录号互换、同族规则不一致都会被拒绝 |
| 支持边界 | 257 条、超过 1 MiB、分片、损坏帧、不支持的协议和错误校验和均整份拒绝。IPv4 UDP 允许省略校验和，IPv6 UDP 拒绝零校验和 |

复测命令为 `python scripts/check_capture.py`，安装可选的 dpkt 后加 `--dpkt`。扩展 0.4.0 兼容原有回放、策略核对、单批 `moon-fwcheck-replay/v2` 和整份 `moon-fwcheck-capture/v1`。当前验收使用合成离线记录，未接触生产抓包或实际主机防火墙。

## P9 新增回归与原代表包

在 Windows 上使用 MoonBit `0.1.20261126`、Node.js `26.13.0`、Python `3.12.6` 和 VS Code `1.151.1`。沿用 P7 的固定 CLI 和依赖。[独立对照](../scripts/check_regressions.py)检查两套 P6 回放，以及它们对应的原始范围和要求。

| 对照 | 实测结果 |
| --- | --- |
| 四个地址 | `.0` 和 `.1` 均为 DROP → DROP，`.2` 和 `.3` 为 ACCEPT → DROP。首个反例 `.0` 只变路径，新增回归 `.2` 改变裁决。两者对应同一个新版区域，起点仍是 `.0` |
| 数值和顺序 | `.2` 与 `.10` 两个不连续的地址都回归时选 `.2`。混合样例只有第 1 和第 4 项选中 `.2`，映射为要求索引 0、3 和子包索引 0、1 |
| 旧包和空集 | 将 P7 的 SSH 示例导入新目录，原 `policy.json` 字节一致。首个反例和新增回归同为 `.128`。没有确认回归时省略子包，已有违反、未知、全部符合分别返回 4、3、0 |
| 原因与预算 | 新版同时有违反和未知时返回 4，保留 `missingInputInterface`。推定默认放行保留 `implicitDefaultAccept`。分区超限出现 `regionLimit` 和空追踪时返回 2，不留下半份报告 |
| 路径与坐标 | 调换重复要求、遗漏索引、用 `.0` 的整份回放替换 `.2`、篡改范围追踪或 SARIF 停止位置后重算摘要，复核均拒绝。JavaScript 可将 `3.0000000000000001` 舍入为 3，MoonBit 按原始数字拒绝小数行列或长度 |
| 真实宿主 | 安装扩展 0.5.0 后，`.0` 两侧选中第 2 行 `:INPUT`，`.2` 选中旧版第 3 行 `-A` 和新版第 2 行 `:INPUT`。子包未保存编辑和选包被替换均阻止跳转。单独打开 P7 v1 仍可定位 `.0` |

顶层 `moon-fwcheck-regressions/v1` 不改变 `moon-fwcheck-policy/v1` 或 `moon-fwcheck-replay/v1`。扩展复算集合、选包和所选路径。完整复验需执行 [P9 命令](../bridges/policy/README.md#首个反例和新增回归)，输入来源仍需独立确认。

## P10 跨环境复验和产物下载

本机 Windows 与 WSL Ubuntu 24.04 使用相同构建的 `moon 0.1.20261126+ccd306a`、`moonc 1.0.0-rc1+3c0520448` 和主仓 v0.3.0 CLI。WSL 使用独立的 SDK、用户目录和项目副本。以下是两套本地环境的对照。独立机器的复验由[两个 Ubuntu 作业](../.github/workflows/minimal-consumer.yml)完成。

| 对照 | 实测结果 |
| --- | --- |
| 网络与缓存 | Windows 可访问 Git 远程、Mooncakes 索引、npm 注册表和主仓 CLI 附件。CLI 为 661025 字节，SHA-256 与[固定值](../scripts/fwcheck_cli.py)一致。WSL 未镜像 Windows 的 localhost 代理，使用本地准备的发布包和索引 |
| 离线构建 | 仅复制模块下的 `.mooncakes/` 后，`moon build --frozen` 仍提示找不到模块。补齐四个包的注册表索引后通过。另用干净目录、四份索引与发布 ZIP、固定 CLI 运行 [P10 验收](../scripts/check_review.py)通过 |
| 四地址证据 | 两个环境生成的 21 份输入和证据逐字节一致。`review.json` 仅 Node、Python 版本不同，Windows 为 26.13.0、3.12.6，WSL 为 24.14.0、3.12.3。完整记录的 SHA-256 因而不同，跨机核对须固定精确版本 |
| 要求与来源 | 只把要求端口从 22 改到 23，既有违反仍为 1，新增回归从 1 变为 0。候选提交同时改变旧规则、要求和检查脚本时，仍按独立基线识别既有违反和新增回归 |
| Actions 下载 | [P9 运行](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/51963992917)的状态和四份摘要可匿名读取。下载四份 ZIP 的匿名请求均返回 401。本机 Edge 登录后下载仍遇到 `ERR_BLOCKED_BY_CLIENT`。使用本地打包的 VSIX 在临时目录复核三份演示和四地址评审均通过 |

接收作业从同一次运行下载原有四份产物，校验归档与 VSIX 摘要，并用内置 worker 打开报告。它验证的是 Actions 运行机的访问权限和报告兼容性。个人浏览器仍受本地设置和 GitHub 登录状态影响。详见[评审交接](review.md#连接性与自动验收)。

## 扩展 0.6.0 首次使用与长规则文件

Windows、VS Code 1.151.1、Node 26.13.0、Python 3.12.6 和 MoonBit 0.1.20261126。以隔离配置安装 VSIX 验证命令和跳转，另用独立开发宿主实点侧栏。两后端各通过 32 项编辑器模块测试，Node 通过 27 项。

| 场景 | 实测结果 |
| --- | --- |
| [1800 行合成规则](../vscode-extension/test/engine.test.cjs) | `192.0.2.10 443` 只命中第 137、1671 行。点击两处都选中 `-A`。第 137 行先放行，第 1671 行丢弃不会生效。`FW001` 在编辑器为警告，原始报告仍为 error |
| 试用数据 | 第一个查询在第 137 行放行，后两个在第 3 行按默认策略丢弃。可以直接看结论，第一条的 132 步路径默认折叠 |
| [安装后的宿主](../vscode-extension/test/host.cjs) | IPv6 两条规则整行悬停可对照。无效批次不会清除静态诊断，旧文档链接无法跳转。预填追踪直接选到命中的第二条规则 |
| [批量追踪](../bridges/vscode/engine/batch_wbtest.mbt) | 重复包保序，缺接口保留未裁决，错误项拒绝整批。单项、64 项和 65 项边界均已核对 |

本次改变编辑器引擎的构建输入，P10 的 `checkerSha256` 随之更新。原评审目录保留，复核旧记录使用对应版本。新版在独立目录生成和离线复验均返回预期的 `4`，本地用打包的扩展重新打开三类演示和四地址报告。

### P10 基线选择与旧记录

[首版 P10](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/commit/ceb3396f03a721fd9ebb6af332123567feed2758) 的文件和 Git 候选省略基线时都沿用四地址要求。用同一份 [SSH 新规则](../bridges/policy/fixtures/after.v4)测试，默认只检查四个地址，返回 `0`。显式使用管理网基线时返回 `4`。两份报告均可按各自输入离线复验。

稳定化后，两个候选入口在生成和复验时都拒绝缺失的基线。固定管理网的两版规则和一项 SSH 要求，仅将源范围从 `192.0.2.0/30` 改成 `192.0.2.0/24`，前者符合，后者确认新增回归 `192.0.2.128/25`。用四地址基线复验管理网记录会返回 `2/verification`。

Windows 上重建内置演示、文件候选和 Git 候选三份报告，每份的 21 个输入和证据文件均与首版逐字节一致。`review.json` 仅 `checkerSha256` 改变。[复验旧记录](review.md#复验旧记录)仍需使用生成时的检查程序。

## P12 双版预览和鼠标复测

Windows 桌面版 VS Code 1.151.1，隔离配置安装 0.7.0 VSIX。编辑器模块 Wasm 和 JS 各 41 项、Node 34 项通过。[12 组对照](../scripts/check_vscode.py)使用固定 v0.3.0 CLI 核对裁决、步骤、首次分歧、停止位置和解析诊断。Python 独立换算 UTF-16 选区，按样例预期核对放行变化。

| 验证方式 | 操作与结果 |
| --- | --- |
| 空窗口鼠标操作 | 逐一选择四包演示的旧版、新版和查询。定位 #4 后，标题栏筛选仍能打开，筛选「仅路径变化」保留 #4。首次分歧在第 6、6 行，停止位置在第 6、8 行 |
| 已有工程鼠标操作 | 在受限模式中用默认丢弃对比只写了 SSH 放行规则的片段。4 条裁决变化中 2 条为明确新增放行、2 条含推定放行。点击另一张表的端口错误完整选中 `BAD🌙`。交换后两栏对调，未保存编辑使预览失效，刷新后标明未保存且错误消失 |
| [安装包宿主](../vscode-extension/test/host.cjs) | 用真实编辑器检查连续操作。先定位 #4 再筛掉它，点 #1 新版第 2 步后交换，左侧选中第 7 行并保持焦点，右侧无残留选区。另测诊断换边、缺位置、重复 BOM、编辑和替换文件、过期跳转等。最终安装包在空窗口和已有工程各通过两轮 |
| [单文件追踪筛选](../vscode-extension/test/panel.test.cjs) | 只按实际查询与裁决匹配，跳过的规则、未裁决的动作文字不算命中。明确 `ACCEPT` 和推定默认放行分别统计。端口 22 与 2222、完整 IP 与更长地址可区分，支持压缩 IPv6 |
| [解包复核](../scripts/check_artifacts.py) | 从本地 ZIP 核对 48 项摘要，用包内 VSIX 复算三套演示及本地四地址报告。SSH 缩小来源时原四项全相同，追加 `192.0.2.128` 后第 5 项从第 8 行放行变为第 3 行丢弃 |

预览不发送流量，无法判断真实服务的中断情况。覆盖网段需要另做[范围验证](../bridges/policy/)。本轮 MoonBit 编辑器引擎变更会改变 P10 的 `checkerSha256`，请保留旧目录并使用原版本复验。

## P12.1 跨平台兼容性与可靠性

扩展 0.7.2 的本地复测使用 Windows 和 VS Code 1.151.1。编辑器模块 Wasm 和 JS 各通过 43 项，Node 24.24.0 和 26.13.0 各通过 41 项。三平台的宿主验收结果以[对应提交的 Actions](../.github/workflows/minimal-consumer.yml)为准。宿主测试调用已安装扩展的命令，检查编辑器的实际文本与选区。上节的手工鼠标记录来自 Windows 的 0.7.0。

| 检查 | 复现与结果 |
| --- | --- |
| [规则判断](../scripts/check_vscode.py) | 12 组规范化结果的 SHA-256 为 `b7bcfc8b960510923e3ab045fb96f2fd32ac287757b876ee95143f70c38bef02`。摘要包含样例名、地址族、CLI 退出码、逐包结果、位置和诊断，排除本机路径和时间 |
| [文件身份](../vscode-extension/test/host.cjs) | 两个名字指向同一文件时，未保存的编辑曾导致虚假的新增放行。现在拒绝把硬链接、目录别名当成两版，独立副本仍可比较。大小写行为按卷实测。外部替换查询后再恢复，旧跳转仍失效，刷新恢复 |
| [异步变化](../vscode-extension/test/state.test.cjs) | 复现校验尚未结束时某个输入改变、规范路径编辑器未重载、打开编辑器时其他证据被修改。三种情况下都不能使用过期结果定位 |
| [报告字段](../bridges/vscode/engine/evidence.mbt) | 清单、SARIF 和范围验证结果拒绝转义后重复的键、会舍入或下溢的数字和超过 128 层的容器。保留空白、换行和合法转义差异 |
| 旧包兼容 | v0.6.1 和 0.7.0 的整包各核对 48 项摘要。用旧版和当前引擎读取四包、策略、双栈、IPv6 子批、本地 P9 及 P10 的回放入口，逐字段结果一致。完整 P10 记录仍用[对应版本复验](review.md#复验旧记录) |

[首次三平台宿主验收](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52045927579)中，macOS 通过，Windows 短路径导致回放目录校验失败，Linux 新建嵌套目录后未收到文件通知。Windows 本地用 8.3 短路径重现失败，测试入口改用原生路径解析后通过。宿主测试在启动前创建监听目录，先确认能接收通知，再用一次原子替换验证失效行为。

扩展监听所选目录及解析后的目标目录，并按秒检查当前输入的文件状态。即使没有收到目录通知，通过硬链接改写文件也会触发复核。筛选或跳转会再读输入。回放报告请用真实目录，保留原始证据和清单。三个系统都按同一套 iptables 语义离线计算。

## P13 按要求解释违反来源

Windows、VS Code 1.151.1、开发版 VSIX 0.8.0。策略模块两个后端各通过 25 项，编辑器模块各通过 44 项。Node 24.24.0 和 26.13.0 各通过 45 项。12 组预览与 P12.1 的结果摘要相同。[三平台工作流](../.github/workflows/minimal-consumer.yml)均执行以下九组报告对照和安装后的宿主测试。手工鼠标记录来自 Windows。

| 复测方式 | 结果 |
| --- | --- |
| [三类来源样例](../bridges/policy/README.md#同一项要求的三类来源) | 生成和复验均返回 `4`。在隔离安装的空窗口用鼠标打开报告，缩短摘要并自动展开单项后，默认高度能同时看到三组网段。`.0` 两侧选中第 2 行 `:INPUT`，`.2` 分别选中旧版第 4 行 `-A` 和新版第 2 行 `:INPUT`。可展开对应路径 |
| 地址集合 | 用四地址报告的区域遍历两版各地址的符合、违反、未知共 6,561 种组合。逐地址分类、P7 投影、P9 选择和 P10 统计均一致。[双后端测试](../bridges/policy/engine/origins_wbtest.mbt)另测交并集、重复要求、边界和非法输入 |
| [安装包引擎](../scripts/check_regressions.py) | 九组报告分别用两个入口加载，核对地址、要求和代表包索引，重新检查指纹。向投影写入伪造的归因字段并更新两层清单后，两个入口均拒绝打开 |
| 推定策略 | 裸片段 `-A INPUT -p udp -j DROP` 对 TCP 查询走推定默认放行。回放和预览都标记这一前提。停止位置为参考行，普通跳过步骤保留原位置。显式规则和显式默认放行均不标推定 |
| 新旧安装包 | 分别核对 v0.6.1、0.7.2 和 0.8.0 整包内 48 项摘要。三套演示文件逐字节一致。用 0.8.0 打开旧版演示、复算路径，并在空窗口和已有工程中通过安装测试 |

P13 未增加公开报告类型。P10 的 `checkerSha256` 随检查引擎变化，完整复验沿用[原始版本](review.md#复验旧记录)。
