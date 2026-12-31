# 下游兼容性记录

2026-12-26 · 基线为 [`Dieci-Faust/moon_fwcheck@0.3.0`](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0)。P1 的[模块清单](../bridges/minimal-consumer/moon.mod)只有这一项依赖。下面列出的其他包用于独立试验。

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
