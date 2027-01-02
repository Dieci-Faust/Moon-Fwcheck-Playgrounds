# Moon-Fwcheck-Playgrounds 接手说明

**2027-01-02 UTC · 总负责人 · 发行修复。** [Actions #46](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/53282967318) 拦住三包接口缺失。八份公开接口随源码跟踪，其他实验仍忽略生成物。用含 Git 元数据的新检出和提交归档分别复验三包，核对新提交的所有作业后才发布。原失败日志和修复复验见本机 `_build/release050-20270102/handoff.md`。

**2027-01-02 UTC · 总负责人 · 联合发行。** [主仓 v0.5.0](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.5.0) 已通过[三平台和 Pages](https://github.com/Dieci-Faust/Moon-Fwcheck/actions/runs/53281108473)。本人在无工作区覆盖的空项目确认来自 Mooncakes，596 件与提交归档一致，Wasm 和 JS 的 SSH 收回数均为 255、128、0。三包 0.2.0 依赖该版。P10 锁定实装内容指纹 `4ab9b3f31006e28468718e2d4e956828e388227b0c3127411858ed081a8d9e43`，旧版 SARIF 与回放 CLI 保持 0.3.0。扩展 0.13.0 将预算提示改为最多评估 256 格，保留未知。实际交付须用同版提交的 VSIX 重建试用包。本仓提交、复建、托管 CI 和上架后实装结果随发行另记在本机 `_build/release050-20270102/handoff.md`。

## R15.5 联合发行准备

**2027-01-02 UTC · 发行入口。** [三包 0.2.0](docs/mooncakes.md) 依赖主包 0.5.0，[扩展和试用包 0.13.0](bridges/vscode/README.md#安装和试用)走 GitHub Releases。下文旧推荐和摘要只对应各次候选。离线检查 37 项通过，见本机 `_build/release050-20270102/docs/handoff.md`。总负责人待主包实装后复核 P10、复建三包、VSIX 和 ZIP，再按序验收各包安装、CI 与下载。勿沿用旧附件摘要。

**2027-01-02 UTC · 总负责人复建。** [主仓 241a292](https://github.com/Dieci-Faust/Moon-Fwcheck/commit/241a292d75ee6c5bcf345e00df1216f12d144314) 已推送。P10 绑定该提交关闭自动换行转换后打包的内容指纹 `24c3544e845b45fb400dc740218aaaf93ed30d420af7129c8e4a96801fa29533`。此前工作树试包有 66 个文件仅换行不同，不能混用。正式发布后重新核对注册表原件，下游尚未提交。

**2027-01-02 UTC · R15.5 总负责人联调。** 三包分别使用 0.5.0，保留四个旧版实验及原 CLI。首轮隔离索引 Wasm 和 JS 各 111 项通过。纠正候选快速说明，在组合包构建和接收时核对两个引擎文件的摘要和大小绑定。17 项打包回归通过。P10 将主包内容指纹从种子切换到总负责人干净归档，正式上架后仍须重核。 总验收记录见本机 `_build/r155-20270102/handoff.md`。未提交、推送或发布，主包实装前保留原安装入口。

**2027-01-02 UTC · Codex · 三个 Mooncakes 模块。** 暂停 R16。先按[验包与实装顺序](docs/mooncakes.md)复验最终归档，保留独立安装推荐 0.1.0。三个 0.2.0 候选在仓外用主包 0.5.0 的 `seed.zip` 验过，见本机 `_build/r155-20270102/pg155/handoff.md`。[P10](scripts/review_environment.py)对 policy 和 vscode 已改为固定总验收归档的全部源码，SARIF 和 CLI 保持 0.3.0。归档内容变化须复核并重算，勿放宽为多版本任选。主包获授权发布并实装后才可推下游。正式 CI 按模块验收后运行 [ZIP 调用检查](scripts/check_mooncakes.py)。

**2027-01-02 UTC · Codex · VSIX 0.13.0 本地候选。** 使用本机 `_build/r155-20270102/vs155/handoff.md` 和同目录 VSIX，保留旧构建。仓外用主仓 `seed.zip` 做 0.5.0 工作区覆盖，[直接比较范围](vscode-extension/README.md#直接比较范围)的测试进程设置 `FWCHECK_RANGE_WASM` 为主仓 `_build/r155-20270102/main.wasm` 绝对路径。[验包脚本](scripts/check_vscode.py)的历史对照仍用 CLI 0.3.0。Node 169 项通过，解包后复跑直接比较 17 项。未安装或发布。推荐稳定版 0.12.0，总负责人已用最终本地归档复验，主包获授权发布并实装后再推进下游。

**2027-01-02 UTC · Codex · P23 迁移审核。** 先运行 `python -B scripts/test_p23.py`，再按[本地候选包](bridges/migration/README.md#使用本地候选包)核对 0.5.0 的独立摘要与首行版本。两个 Git 模式和第十四轮 ZIP 仍走 [0.4.0](bridges/migration/README.md#复验旧版)。四种输入都从 nft 固定提交 `d1db814` 归档。Windows 仓外副本双端 42 例逐项一致，证据见本机 `_build/r155-20270102/p23/handoff.md`。换包后需重验，未验证注册表安装。

**2027-01-02 UTC · Codex · 只读 MCP 实验。** 已改用[主仓 0.5.0 本地候选](bridges/mcp/README.md#先跑一次)，仍只在 Windows 本机通过标准输入输出试验。根目录运行 `python -I -S -B bridges/mcp/test_server.py`。8 组通过，8443 的 1、3、5 步分别收回 0、4、4 个来源，未知 8、4、0 个。第十四轮同长度 Wasm 已拒绝。换构建后须重新核对大小、摘要和结果。原始报告见本机 `_build/r155-20270102/mcp/handoff.md`。未配置第三方客户端或发布。

## 第十五轮交接

**2027-01-02 UTC · 总负责人。** [扩展直接比较](vscode-extension/README.md#直接比较范围)与[只读 MCP](bridges/mcp/README.md)使用固定摘要的 Windows 运行器和第十四轮 Wasm。主仓工作台下载、独立检查器与两入口的 8443 三档结果一致。[验包清单](scripts/check_vscode.py)已补 `localRange.js`，仓外重建和接收复核通过。开发包和证据见本机 `_build/r15-20270102/handoff.md`。未发布。第十六轮计划验证真实客户端、编辑器与 CI，第十七轮配合主仓隔离研究，均未启动。

**2027-01-02 UTC · Codex · VS Code 独立复审修复。** 在[本机入口回归](vscode-extension/test/localRange.test.cjs)核对 `10-ssh` 仅改首行注释后，直接生成可定位第 8、3 行，同字节外部报告仍拒绝不符的规则。再测干净文件关闭重开、真实编辑、无关 UNC、启动前撤信及缺少状态和接口。新副本 Node 169 项、独立复测 4 项及隔离安装通过。本机优先看 `_build/r15-20270102/vscode/handoff.md` 的复审段和 `review/` 新证据，保留原记录。

**2027-01-02 UTC · 已见公开样例。** 工作台、VS Code 和 MCP 的 8443 规则[按来源归组](docs/holdout.md#维护排除记录)，含 `/24` 对照共 15 个摘要，净增 14 个。VS Code 另改了 10-ssh 首行注释，归入 `rule-order`。清单现有 20 个家族、102 个摘要。移交时保留 [VS Code](vscode-extension/test/localRange.test.cjs) 和 [MCP](bridges/mcp/test_server.py) 测试源码，筛选回归从中读取规则。本机 `python -B scripts/test_screen_holdout.py --fwcheck _build/r15-20270102/seen/m10-source` 通过 30 项。证据见 `_build/r15-20270102/seen/handoff.md`，只用合成元数据。

**2027-01-02 UTC · Codex · VS Code 直接比较范围。** 先读[开发版入口和固定摘要](vscode-extension/README.md#直接比较范围)。在仓外副本构建后，给测试进程设置 `FWCHECK_RANGE_WASM` 为主仓第十四轮 `main.wasm` 的绝对路径，再从扩展目录执行 `npm test`。不设该变量时不会启动真实候选。核对 3 步收回 4、未知 4，5 步收回 4、未知 0，所选 `.41` 旧第 3 行、新第 2 行。真实安装仅验注册、拒绝传参和既有流程，新入口原生交互仍待手验。本机证据见 `_build/r15-20270102/vscode/handoff.md`。

**2027-01-02 UTC · MCP 本机试验。** 从[逐行请求](bridges/mcp/README.md#逐行请求)开始。在 Windows 上从本仓根目录运行 `python -I -S -B bridges/mcp/test_server.py`。第十四轮 Wasm 和本机 moonrun 均按固定摘要核对。8443 的共享预算从 3 步增至 5 步，已证收回都是 4 个来源，未知从 4 降到 0。另查 /24 时评估 16 格、返回 18 格，末两格的 `regionLimit` 保留 240 个未知来源。复查 `complete` 和每段 `reason`，遇到 `unsupported` 时再看[诊断代码和位置](bridges/mcp/README.md#为什么仍然未知)。八组测试与修正前后证据见本机 `_build/r15-20270102/mcp/handoff.md`。未配置客户端或部署服务。

## 第十四轮交接

**2027-01-02 UTC · 总负责人。** 复核三种来源的双端结果及版本断言。重复包参数现直接拒绝。清单允许 CRLF，外层 SHA-256 仍核对原始字节。CI 仅加来源检查，获准交付前另跑[完整命令](bridges/migration/README.md#使用本地候选包)。本机见 `_build/r14-20270102/handoff.md`。未提交或发布。

**2027-01-02 UTC · P23 本地候选包。** 保留第十三轮的基线和工作树入口。按[候选包命令](bridges/migration/README.md#使用本地候选包)传入可信 ZIP 与独立摘要，nft 仍取固定本地提交。先跑 `python -B scripts/test_p23.py`，再复核三种来源的双端报告、退出码和拒绝。若上游重打包，按新摘要重验。首包记录在本机 `_build/r14-20270102/p23/handoff.md`，仅作本地演练。

## 第十三轮交接

**2027-01-02 UTC · 总负责人本机复核通过。** 我另验了固定基线、工作树候选和 28 项公开清单检查。见 `_build/r13-20270102/handoff.md`。候选仍需显式指定。后续正式交付前按当次授权固定主仓提交，勿将此前运行 #45 视作新结果。

**2027-01-02 UTC · P23 强类型查询。** 从 `4ba172b` 开始，先运行 `python -B scripts/p23.py --check`，再加 `--fw-candidate ../Moon-Fwcheck` [对照工作树](bridges/migration/README.md#对照主仓的强类型查询)。两版双端均通过，候选身份由 `3551897` 与三份覆入文件的实际摘要共同确定。文件有变须重验。原始报告和复跑记录见本机 `_build/r13-20270102/p23/handoff.md`，仅作团队内本地验收。

## 第十一轮交接

**2027-01-02 UTC · P23 公开清单修复。** [首次推送](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/53240304394)在三平台筛选测试中发现两份新增规则未登记。已将迁移试验的 35 份规则纳入[排除清单](docs/holdout.md#维护排除记录)。本机合成元数据测试 28 项和 P23 双端复测均通过。CI 检查公开清单，完整迁移审核仍需本机另跑。最终提交及运行见本机 `_build/push-20270102-pre041/handoff.md`。

**2027-01-02 UTC · P23 主线交付。** [文件入口](scripts/p23.py)在路径转换前拒绝目录后缀。[逐端口检查](bridges/migration/check.py)核对每例准确的步数和全部交集切点。文件报告在临时目录清理成功后才输出。Windows 双端复测通过，详见 `_build/p23-20270102/acceptance/handoff.md`。现有托管 CI 不运行 P23，主线提交和 Actions 验收另见本机 `_build/push-20270102-pre041/handoff.md`。本仓只推主线，不打标签或发布。

**2027-01-02 UTC · P23 离线迁移审核。** 起点 `a55ede625b2829533bdee440604fda9bd32e2d20`。先读[使用说明](bridges/migration/)、[路线图](ROADMAP.md#p23-迁移后哪些目的端口改变了放行权限)与[验收记录](docs/compatibility.md#p23-迁移审核)。初次交接在 `_build/p23-20270102/handoff.md`，原件及旧失败均保留。

从根目录运行 `python -B scripts/p23.py --check`。本轮仅这个独立消费端使用固定开发源码，按实际目录传 `--fw`、`--nft`。脚本在新工作区检查依赖图，禁止在现有模块切换解析或升级稳定依赖。先验两格再验完整样例。两格只证实 22 新增，不能排除 8001 收回。已判旧动作不附猜测行号。该工具未纳入扩展或发布包。

## 第七轮交接

**2027-01-01 UTC · P22 确认框与输入复查。** [取消预览的核对方法](docs/p22.md#取消与过期)已补齐。Node 26、24 双向复跑见 `_build/p22-aa4850b/` 下的 `pair-h68vjolh/`、`pair-whyziz9m/`。看两种取消记录，所选来源应随定位码改变，代表来源始终是 .2。CLI 每次执行前后也会核对工作副本和 `stdin`。六项确认框变异和四项输入变异均被拒绝，见同级 `dialog-0193b9b945/` 及其 `staging/`。图形窗口和真人跨机仍待验。

**2027-01-01 UTC · P22 本机复验。** 基线 `aa4850bcea958437f514283c31a3a8bb49e029d9` 与第六轮注释标签一致。[旧主线 23/23](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/53120859027) 属于 P21。以下历轮状态按当时记录保留。先读 [P22 独立摘要与命令](docs/p22.md)、[分项证据](docs/compatibility.md#p22-原件兼容与隔离演练)和[双人跨机空表](docs/p22-handoff.md)。本轮不改扩展、依赖或版本。只读 `_build/p21-e1e2c6d/accepted/` 和主仓 `_build/r6-checkpoint-20270101/`，保留全部旧包、原始日志和失败。P22 新证据在 `_build/p22-aa4850b/`。

1. 在根目录运行 `python -B scripts/check_p22.py`。程序需要两套第六轮原始 ZIP 和解包目录，固定可信摘要后才加载 VSIX。不要单独对下载目录运行内部 JS 驱动。两轮要核对各自的发送与接收进程、46 个已判、50 个未知、一个外部正控及取消记录。两边只传定位码。09 格 5 所选 .3:22、代表 .2:22，不能凭相同裁决认定选点相同。
2. Windows 本机运行 `python -B scripts/check_p22_cli.py` 对照第六轮 CLI。用[候选复验命令](docs/p22.md#主仓生产优化对照)同时提供实际 Native、Wasm 与独立摘要，换构建就重跑。原件按字节绑定，等价诊断不允许改行尾。重建或验收只用新的隔离目录。多版本 Node 在父进程切换 PATH 并核对真实版本。
3. 已实测 `m21-ready.md` 指定、`paired-01` 归档的 M21.4 `pair-02` 候选。总负责人如另选构建，按新摘要复验。按授权另排两名使用者、两台设备和独立剪贴板的真实操作。CLI 安装与同机模拟分列。接收时若编辑无关文件后静默结束，先停止编辑再重试。05 的 IPv6 显示可能展开或缩写，保留原始报告。不得用本轮结果替代真人、图形窗口、跨机或新提交 CI。

## 从哪里开始

**2027-01-01（UTC） · P21 第六轮本地验收通过。** `main` 与 `checkpoint-2027-01-01-r5` 解引用同为 `e1e2c6d2a6e3f755c36f847fd396a6e50e92763f`。[第五轮主线 Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/53112482104)已通过。先看[专项交接、原始摘要和命令](docs/p21.md)，再看[实际与模拟记录](docs/compatibility.md#p21-交接与接收)。本机只用 `_build/p21-e1e2c6d/accepted/P21-candidate.zip` 或同名目录。公开版与 P21 均标 0.12.0，按独立摘要识别。保留上一级失败证据、P20 原包和之前的构建。`final/` 是取消修复前的历史件。本次确认代表包取消的四条回归和同组跳过测试的拒绝行为。Node 24、26 各 152 项通过，完整证据见[总验收复核](docs/p21.md#总验收复核)。

**下一项**　用隔离配置、合成样例及隔离剪贴板，让两名真人各自从安装走完[格 5 的交接和接收](bridges/vscode/README.md#p21-交接和接收所选包)。核对手选文件、输入框、确认框、选区和 Tab、Enter，补测跨机及非 Windows。留意筛选框、收起标题的焦点及初始化期间是否抢焦。跨仓复审已完成，远端检查待授权推送后核对。本轮只做本地开发，勿操作 Git 写入、发布或议题。

**2027-01-01（UTC） · [P20 提交前复验通过](docs/compatibility.md#p20-提交前复验)。** 从第四轮基线叠加 16 个文件重建，ZIP 和 VSIX 分别与下方最终候选逐字节一致。Node 24 与 26 各 127 项及独立接收检查通过。推送后按实际提交核对主线 23 个作业和 Linux 产物摘要，保留本机原件。真人复制全程仍待验。

**2027-01-01（UTC） · P20 第五轮本地候选。** 基线 `edb374c2800bcde2b9624b90be528682de492841` 与第四轮注释标签 `checkpoint-2027-01-01-r4` 对齐。[第四轮主线 Actions 23/23 通过](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/53106656190)。本轮未发布，保留 0.12.0 版号。先看[原始摘要、复跑与边界](docs/compatibility.md#p20-所选包复核信息)，仅使用 `_build/p20-edb374c/verified/P20-candidate.zip` 或同名目录。上层初包只作历史对照。第四轮 CI、P19 和 P20 不共用摘要。保留所有旧构建、原件及各次复审日志。

**下一项**　在独立配置、合成样例与隔离剪贴板上，请真人按[复制复核信息](bridges/vscode/README.md#p20-复制复核信息)从安装、手选报告及两份规则开始，走通标题折叠、返回、预览、取消、确认、Tab 与 Enter 改选。补测 macOS、Linux 与跨机接收。自动化、Computer Use 目视和模拟新手不计入独立真人体验。下一次构建必须另建副本。

**2027-01-01（UTC） · P19 第四轮复审。** 源码检查点 `checkpoint-2027-01-01-r4`。先看[候选摘要与复跑](docs/compatibility.md#p19-首次选点和筛选焦点)和[键盘走读](bridges/vscode/README.md#p19-先筛选再选包)。本机只用 `_build/p19-8746954/verified/P19-candidate.zip` 或同名目录。候选与公开版仍同为 0.12.0，按独立摘要核对。第五轮先读 [P20](ROADMAP.md#p20-复制所选包的复核信息)，不要覆盖 P19 材料。

**下一项**　请在交互桌面从安装、手选 09 文件及两份原件开始，走完首次移动、双栏切回、改筛选、Tab 回到 23 列和 Enter 改选。实际宿主、合成操作、模拟新手均已分别记录，真人键鼠全流程仍待确认。保留 P18 及更早包、原构建、旧验收和第四轮 `_build/p19-*` 目录。构建和解压一律用新副本。

**2027-01-01（UTC） · [第三轮复审](docs/compatibility.md#p18-本地候选与复跑)。** 源码检查点 `checkpoint-2027-01-01-r3` 已补齐打包端 VSIX 成员和身份校验，P18 候选摘要保持不变。下轮先读 [P19](ROADMAP.md#p19-首次选点前的状态和焦点)，复现未选点时筛选丢失与筛选焦点被矩阵抢回。保留三档、实际与模拟记录及已发布版本。

**2027-01-01（UTC） · P18 双栏往返。** 最终本机候选在 `_build/p18-local-0d9341f/verified/P18-candidate.zip` 和同名目录。先查[独立摘要、接收与宿主命令](docs/compatibility.md#p18-本地候选与复跑)，再看[返回报告步骤](bridges/vscode/README.md#p18-回到同一份报告)。同为 0.12.0，只在独立配置中试用。保留此前的十份未跟踪文件及旧候选。旧版接收须用当轮检出，当前脚本会拒绝旧版和混搭。

**待复测**　[真实宿主往返](docs/compatibility.md#p18-现场复现与界面)已复现 P17 页面重建，P18 返回和右移的合成事件通过。正常安装测试另行通过。优先用交互桌面从安装、手选原件、双栏切回一直走到 Enter 查看下个组合。不得将组件操作或模拟走读计入真人体验。

**2027-01-01（UTC） · P17 打包复审通过。** [复验记录](docs/compatibility.md#p17-宿主与后台线程混搭复审)已覆盖宿主和后台线程混搭。保留当前检出的 `vscode-extension/src/worker.mjs`、`test/state.test.cjs` 与 `test/fixtures/`。接收端无需本地 `dist/`，仍需独立取得的 VSIX 摘要。

**2027-01-01（UTC） · P17 所选包复算。** 从[本轮验收与命令](docs/compatibility.md#p17-所选包复算与焦点)和[上手步骤](bridges/vscode/README.md#p17-复算矩阵中的所选包)开始。`_build/p17-local-0d9341f/P17-candidate.zip` 和同名目录只用于本机隔离试验。扩展仍标 0.12.0，勿与公开版或 P16 混用。保留 P16、M19 及打包复审的八份未跟踪文件，另有本轮 [MoonBit 测试](bridges/vscode/engine/range_point_wbtest.mbt)和 [Node 测试](vscode-extension/test/point.test.cjs)。仅导出已跟踪差异会漏掉这十份材料。

**优先复测**　[Windows 真实宿主与界面记录](docs/compatibility.md#p17-页面与体验)区分安装测试、组件交互和手动操作。前两次已有工程超时，低负载时按原时限两种窗口均通过。请在独立配置手动选 09 报告、格 5 的 `.3:22`、旧版和新版原件，核实两侧选区，返回矩阵后右移到 `.3:23`。真人体验、跨平台和跨机仍待验证。

**2027-01-01（UTC） · P16 打包复审通过。** [复验记录](docs/compatibility.md#p16-同版旧包与接收检查)说明为何当前工作区保留的 0.12.0 旧 VSIX 会被拒绝。在独立副本中构建并保留同一次生成的 `dist/` 与 VSIX。新加的 [打包测试](scripts/test_package_playgrounds.py) 也须随源码移交。接收端已逐点检查三档 96 个组合的格号和方向。该次打包复审未改扩展和引擎。

**2027-01-01（UTC） · P16 本地候选。** 先看[三档结果和复跑命令](docs/compatibility.md#p16-双向首次证据与小域矩阵)及[试用步骤](bridges/vscode/README.md#p16-按方向核对范围报告)。`_build/p16-local-0d9341f/P16-candidate.zip` 与同名目录为本机候选。使用独立配置，候选 VSIX 与公开版同为 0.12.0，摘要不同。完整保留下方的 M19 成果及新增未跟踪文件 [range_matrix_wbtest.mbt](bridges/vscode/engine/range_matrix_wbtest.mbt)。本地自动化和独立审阅已完成，手动选择文件、点选与键盘操作的完整流程、跨平台及真人体验仍待复测。

**2027-01-01（UTC） · M19 联合验收通过。** [本机候选 ZIP、主仓 0.3.8 模拟构建、独立摘要与恢复步骤](docs/compatibility.md#m19-两仓候选联合验收)已补齐。保留其中列出的六份新增文件。Windows 可能漏报第一组测试失败，已将[两组测试](.github/workflows/minimal-consumer.yml#L73-L78)拆为独立步骤，见[本地复验](docs/development-log.md#2027-01-01utc--codex--m19-联合验收与-windows-失败传播)。本轮未推送，远端三平台与跨机结果待后续核对。

当前已实现 **P0–P10、P12、P12.1、P13、P14、P15–P15.4、P16–P21（本地）**。[公开试用包 v0.12.0](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.12.0)新增紧凑报告和固定连接状态读取。上一正式标签 [v0.11.1](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.11.1) 保留为回滚点。[Moon-Nftcheck 联合回放](bridges/nftcheck/)仅随源码提供。维护目标是用已发布的 MoonBit 社区包组成可复现的应用。优先保证裁决、未裁决原因、报告和源码坐标准确，再评估精简主仓的可能性。开发在本仓完成，主仓独立、零第三方依赖。

**此前的 M19 候选**　从 `0d9341f` 起补齐 [M19 离线复算材料](vscode-extension/test/fixtures/m19/README.md#离线核对)。四份报告、0.12.0 VSIX 和公开附件保持原字节。三份输入和核对脚本只进入候选整包，扩展仍只读固定状态。见[本地验收记录](docs/compatibility.md#m19-离线复算候选)。

| 想了解什么 | 从这里看 |
| --- | --- |
| 用户如何复现、看到什么 | [README](README.md) · [P6/P8 回放指南](docs/replay.md) · [P7/P9/P13/P14 策略验证与放行变化](bridges/policy/) · [P10 跨机评审](docs/review.md) |
| 计划、范围和完成条件 | [路线图](ROADMAP.md) |
| 依赖取舍和既有实测 | [兼容性记录](docs/compatibility.md) · [开发日志](docs/development-log.md) |
| 检查和交付方式 | [模块验收](scripts/check_consumer.py) · [重要版本新手体验验收](#3-重要版本的新手体验验收) · [Actions 工作流](.github/workflows/minimal-consumer.yml) |

**源码验收基线**　[P15.4 的提交 `c0a8cbc`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/commit/c0a8cbceecbf66309c71c910ac626fe85f76df18)的 [23 个作业全部通过](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52917007597)。七个模块在 Windows、Ubuntu、macOS 上分别验收，另有两个 Ubuntu 作业负责生成评审和跨机复验。新提交仍需按文末的交接步骤核对。

## 当前优先级

**独立外评和内核对照 50%，判断逻辑和误判修复 30%，业务说明和放行变化 15%，性能及其他 5%。** [v0.12.0 发布提交 `c0a8cbc`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52917007597)的 23 个作业全部通过。36 项查询中 32 项确定、4 项未裁决。查看[判定依据与限制](README.md#怎样复核判定依据)。几个后端共用同一核心，结果一致不能证明独立正确性。

1. **推进[外部留出集](docs/holdout.md)。** 优先寻找给出入口、报文条件和逐包裁决的独立参考。只有规则生成或恢复断言的材料可用于输入兼容性检查。候选、筛选结果和参考计划留在两个仓库外。待复核不代表已入选。[内核对照](docs/kernel/)的 28 项原查询与 5 项额外对照均属已见回归。只在获授权的隔离环境重采，日常运行离线复核。
2. **维护[公开案例](bridges/minimal-consumer/cases/)。** 优先选能区分两种解释的对照，先写预期、停止行和依据，再复算结果。同步核对上游出处、许可、改编说明、配对文件、清单和[已见排除记录](docs/holdout.md)。开发中看过的变体随原家族排除。Moon-Netpol 联合示例的内联规则归入 `moon-netpol`，按照[排除记录维护说明](docs/holdout.md#维护排除记录)复核实际传入引擎的字节及末尾换行。
3. **跟进[体验维护 #2](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/issues/2)。** 记录两位独立使用者从下载、定位到[对照基线](README.md#评审候选规则)和离线复验的经历。分开记录 Actions 下载、本地生成、索引或工具版本问题。开发者操作和自动化不计入试用人数。
4. **维护 [P14 放行变化](ROADMAP.md#p14-按网段解释放行变化)。** 先看 [P12 的放行判定](bridges/vscode/engine/preview.mbt)和[范围报告中的实际裁决](bridges/policy/engine/evidence.mbt)。用 `DROP → REJECT` 对照 `DROP` 与 `NO_ACCEPT`，检查能否区分要求回归和放行变化。核对[集合运算](bridges/policy/engine/access.mbt)和两侧规则快照，推定默认放行不能计入确认变化。[P11](ROADMAP.md#p11-是否提取公共包)等第二个独立维护的调用方实际复用后再评估。

### 什么时候改逻辑或升级外审

- **明确误判优先修。** 固定最小规则、入口和查询，记录预期出处、实际裁决、停止行及路径。若证据指向导入、报告或坐标，在本仓补回归并修复。若已发布根包也能复现规则语义错误，交主仓处理，保留复现数据，避免在编辑器里另写裁决逻辑。
- **未裁决先区分原因。** 按[网桥对照](README.md#为什么有时无法裁决)复核 `internal.v4` 第 1、5 项。缺入接口可用已知接口重查。另有 `moby/published.v4` 两项、`kubernetes/endpoints.v4` 一项依赖 `conntrack`，直接从子链查询只能证明该子链内的结果。扩展支持前先明确输入如何提供连接状态及其来源。
- **性能优化先量化。** 若有可复现的延迟、内存或预算问题，保留触发样本和改动前数据。优化后用相同输入核对裁决、未裁决原因、执行顺序和停止位置。
- **三家分工复核按风险启动。** 参考主仓 [M8c 的复审条件](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/647faa3f88667149d45aecb4e528a66965894641/docs/m8c-review.md#是否需要三家独立审查)。在支持范围内出现错误的确定裁决、无法解释的实现分歧，或准备让结果自动决定策略是否合规时，再考虑三家分别核对输入语义、独立路径推演、报告与跨平台复现。固定同一提交，各自先交最小复现与预期，再交换结论。[M9 外审](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/647faa3f88667149d45aecb4e528a66965894641/docs/m9-review.md)只覆盖当时的手动接入包。外审意见不能替代独立实测。

### P14 的最小对照

沿用[四地址要求](bridges/policy/fixtures/four/requirements.json)的目的地址和端口，将源地址缩为 `192.0.2.0/31`，分别要求 `DROP` 和 `NO_ACCEPT`。两版 `filter/INPUT` 第 2 行都声明默认 `DROP`，旧版没有规则，新版第 3 行对 `.0/32` 的 TCP 22 执行 `REJECT`，第 4 行对 `.1/32` 的 TCP 22 执行 `ACCEPT`。

按[放行变化示例](bridges/policy/README.md#按网段核对放行变化)生成和离线复验，两次均应退出 `4`。精确 `DROP` 的新增回归是整个 `/31`，`NO_ACCEPT` 只有 `.1/32` 回归。逐地址比较实际裁决，只有 `.1/32` 新增放行，无收回放行。前两项查 `projection.json`，放行变化在两个报告入口复算。复测删除非代表区间的推定放行前提、修改投影并重算摘要，两个入口都要拒绝。

### 既有功能复测

复测时先从[双版预览](vscode-extension/src/preview.ts)对照 [P6 四包和 P7 缩小 SSH 来源](ROADMAP.md#用哪些例子验收)。再用[标准四地址评审](docs/review.md#先看一次结果)与[三类来源演示](bridges/policy/README.md#同一项要求的三类来源)检查[回放树](vscode-extension/src/replay.ts)。两者首个反例均为 `.0`，回归代表包均为 `.2`，旧版放行分别在第 3 和第 4 行。涉及归因时同时核对 [MoonBit 选包逻辑](bridges/policy/engine/project.mbt)、[路径复核](scripts/policy-review.mjs)和[违反来源统计](bridges/policy/engine/review.mbt)。

## 本地检查顺序

在本仓根目录运行。准备 MoonBit 1.0.0-rc3、Python 3.10+、Node.js 24.5+ 和 npm。先确认工作区与工具版本。

```sh
git status --short --branch
git log -1 --oneline
moon version --all
node --version
npm --version
python --version
```

首次准备需要 Mooncakes 索引，可运行 `moon -C bridges/mooncap update`。每个实验有独立的 `moon.mod`，从注册表解析固定版本。若检查失败，核对是否存在上层 `moon.work`、本地路径替换或过期索引。CI 七模块矩阵与 P10 两台机器共用[固定 RC3 和 core](.github/actions/review-tools/install_moonbit.py)，`moonc` 为 `1.0.0-rc3+59b6157b9`。升级时同时验证三平台归档、core 摘要和 [P10 的 Node 及 Python](.github/actions/review-tools/action.yml)。安装脚本供 Actions 的 Python 3.12 使用。

### 1. 按模块验收

改动时先选相关模块。完整验收使用以下七条命令。无参数只运行最小调用方。

```sh
python scripts/check_consumer.py
python scripts/check_consumer.py ipset
python scripts/check_consumer.py mooncap
python scripts/check_consumer.py sarif
python scripts/check_consumer.py vscode
python scripts/check_consumer.py policy
python scripts/check_consumer.py nftcheck
```

公开案例和初筛另跑以下命令。最后两条分别需要[主仓固定版本的 M10 文件](docs/holdout.md#离线试跑)和上一步生成的编辑器引擎。主仓当前工作树的 `seen.json` 可能比固定版更新。可将 `647faa3` 的三份文件按原目录取到 `_build/m10-source`，把 `--fwcheck` 改指该目录，保留摘要校验。

```sh
python scripts/check_cases.py
python scripts/test_kernel.py
python scripts/check_kernel.py
python scripts/test_screen_holdout.py --fwcheck ../Moon-Fwcheck
node scripts/check_case_editor.mjs
```

模块验收检查包来源、导入边界、格式、Wasm 和 JS 测试，逐字节比较两个后端的发布构建输出。四个标准输入命令单独用 Wasm 验收。下表为当前测试基线。

| 模块 | 每后端测试数 | 重点复核 |
| --- | ---: | --- |
| [P1 最小调用方](bridges/minimal-consumer/) | 9 | 含 4 项公开案例反例检查。只导入主仓根包。`FW001` 第 5 行关联第 4 行，`TRACE001` 在第 4 行放行 |
| [P2 IPSet](bridges/ipset/) | 6 | 每族 6 项变 3 项、20 次裁决一致、步数 112 → 63。跨过例外规则合并的反例必须改变裁决 |
| [P3/P8 MoonCap](bridges/mooncap/) | 21 | 四包比较有 2 个裁决变化、1 个路径变化和 1 个相同。第 4 项从第 6 行分歧，新版第 8 行放行 |
| [P4 SARIF](bridges/sarif/) | 11 | 3 个 run 各含 7、4、3 条结果，保留 8 条追踪和 4 处关联位置。删掉 `codeFlows` 仍符合 Schema，但合并工具 `--verify` 必须退出 1 |
| [P5/P12/P15–P21 编辑器](bridges/vscode/) | 70 | `unicode.v6` 选中 `BAD🌙`，1800 行样例命中第 137、1671 行。另有 152 项 Node 测试、12 组双版 CLI 对照、11 份 M18 和 4 份 M19 范围报告、完整矩阵 32 个实际查询与 64 条路径及坐标、三档 46 个已判和 50 个未知的复制、交接与接收、跨平台摘要和 VSIX 打包检查 |
| [P7/P9/P10/P13/P14 策略集合](bridges/policy/) | 32 | 确认回归为 `192.0.2.2/31`。核对最小地址、区域索引和追踪坐标。分开统计旧版已违反、符合或未知的部分 |
| [Moon-Nftcheck](bridges/nftcheck/) | 9 | 复核 3 份 nft 规则 × 4 条查询的最终动作、路径和行列。第 2 条在多链中先放行再丢弃，同级链按必经和可能分别显示 |

维护 [Moon-Nftcheck 联合回放](bridges/nftcheck/)时，在仓库根目录运行 `python scripts/check_consumer.py nftcheck`。保留本仓 MoonCap 和策略模块的共享输入路径，无需检出上游仓库。

- **核对路径。** 对照[手写预期](bridges/nftcheck/fixtures/expected.txt)，检查 `multichain.nft` 第 2 条查询先在第 11 行放行、再被第 3 行的默认策略丢弃。`tied.nft` 第 1 条查询的两条链都可能丢弃报文，不能按显示顺序指定唯一停止链。
- **核对输入与错误。** 将原始 JSON 交给 [Moon-Nftcheck 验证](bridges/nftcheck/replay/replay.mbt)，避免重新序列化掩盖重复字段和端口舍入。复测 `/30` 边界的 `.4 → .3 → .4`，保留顺序和重复项。[文件与管道测试](scripts/check_nftcheck.py)中，末条查询缺接口或误把 `after.v4` 传给 nft 参数时，`cmd/compare` 应退出 2，标准输出为空。
- **维护已见记录。** 更新 `.nft` 或内存缩网变体时，按[排除记录](docs/holdout.md#维护排除记录)维护 `playgrounds-nftcheck` 和 `moon-nftcheck`。这 12 条结果属于离线回归，单独列在[内核实测](docs/kernel/)统计之外。

P3–P5 和端到端检查需要[固定 SHA-256 的主仓 CLI](scripts/fwcheck_cli.py)。首次会下载 v0.3.0 的 `main.wasm`，也可用 `--cli PATH` 指定本地附件。P4 的报告和规则位于 `bridges/sarif/_build/reports/`。P5 以 `npm ci --ignore-scripts` 重建锁定依赖，输出 `vscode-extension/_build/moon-fwcheck.vsix`。

### 2. 验收报告和编辑器

```sh
python scripts/check_replay.py
python scripts/check_policy.py
python scripts/check_capture.py
python scripts/check_regressions.py --vsix vscode-extension/_build/moon-fwcheck.vsix
npm --prefix vscode-extension run test:host
```

`--vsix` 仅用于可信本地构建，加测 P13、P14 的两个入口。省略后仍可独立验收 P9。最后一条需要上节 `check_consumer.py vscode` 生成的 VSIX 和前四条生成的**全部四个** `*-demo/` 目录。默认用 VS Code 1.151.1，也可指定 `VSCODE_EXECUTABLE_PATH`。无桌面 Linux 使用 `xvfb-run -a npm --prefix vscode-extension run test:host`。测试在临时配置和独立扩展目录安装 VSIX，检查[实际选中的文本](vscode-extension/test/host.cjs)。

本地候选使用全新目录。P5 构建会重写 `vscode-extension/_build/moon-fwcheck.vsix`，有旧附件时请从上述模块检查起就在独立源码副本运行。扩展版本仍为 0.12.0，保留已发布的同名 ZIP、VSIX 和外部清单。运行以下命令，再把候选目录内的文件按 ZIP 打包，解压到空目录核对。默认 CI 不要求 M19 CLI。

```sh
python scripts/test_m19_kit.py
python scripts/test_m19_verify.py
python scripts/test_package_playgrounds.py
python scripts/package_playgrounds.py --directory _build/p21-candidate
```

[打包脚本](scripts/package_playgrounds.py)选取三套公开演示、M18 的 05、07、08、09、10 五组样例、M19 四份报告、三份输入、核对脚本及相应许可和说明。排除 Wasm、P9、P10 评审资料和 P13 单独生成的三类来源演示。Actions 在 `moon-fwcheck-vsix` 中分发同一组文件，[接收端](scripts/check_artifacts.py)对照可信检出核实脚本和原件，不执行下载的脚本。用独立摘要核对 VSIX 后，复验五组代表包、双侧坐标、首次证据、矩阵、固定状态与未知原因和旧演示。

**真实 M19 复算**　在可信的 `moon-fwcheck-range/m19` 目录执行 `python -I verify.py --cli PATH_TO_MAIN_WASM --sha256 TRUSTED_SHA256`。用上游 `22f268a` 的干净源码归档独立构建，不读取主仓活动工作树。保留 `examples/compare/` 的正斜杠相对路径与先旧后新顺序。四报告按原字节比较，退出码依次为 `4/4/3/3`，两侧 `trace --ctstate RELATED` 均为 `0`，核对脚本成功返回 `0`。旧标签 v0.3.7 与支持状态的构建可能显示同一版本号，须实跑。复测旧 CLI、摘要不符及改动输入或报告时返回 `2`。

| 用户命令 | 默认入口 | 验收用目录 | 用户命令和复验的预期 |
| --- | --- | --- | --- |
| `python scripts/replay.py` | `_build/replay/replay.json` | `_build/replay-demo/` | `0`，第 4 个包两版均放行，停止在第 6、8 行 |
| `python scripts/policy.py` | `_build/policy/policy.json` | `_build/policy-demo/` | `4`，三个要求中有一个违反，回归为 `192.0.2.128/25` |
| `python scripts/replay.py --demo-capture` | `_build/capture/capture.json` | `_build/capture-demo/` | `0`，66 条记录有 33 个裁决变化、17 个路径变化、16 个相同 |
| `python scripts/regressions.py` | `_build/regressions/regressions.json` | `_build/regressions-demo/` | `4`，首个反例 `.0` 两侧第 2 行，新回归 `.2` 停在第 3、2 行 |
| `python scripts/review.py` | `_build/review/review.json` | `_build/review-demo/` | `4`，证据完整，既有违反和新增回归各涉及同一项要求 |

- 单独执行 `python scripts/check_review.py` 验收 P10。它生成的第五个演示目录独立于宿主测试。五条 `check_*.py` 验收成功时都返回 `0`，其中 P7、P9、P10 明确检查演示返回 `4`。CI 通过说明示例符合预期，不能据此放行某份业务策略。
- 离线复验向对应生成器传 `--offline --verify 目录`，不用 `--demo-capture`。依赖和 CLI 需提前准备。保留已有报告，新输入用新的 `--out` 目录。
- `replay.py` 返回 `0` 表示证据生成或复验成功。底层 `compare` 的 `3` 表示存在未裁决，保留路径和原因。P7、P9、P10 的[策略退出码](bridges/policy/README.md#退出码)按新版要求计算。完整报告中确定违反 `4` 优先于未知 `3`，全部符合为 `0`。输入或复验错误为 `2`。CLI 摘要不符在 P6–P9 提前退出 `1`，P10 返回 `2` 和 `environment`。

### 3. 重要版本的新手体验验收

**每次重要版本交付前都要执行。** 选取本版新增或改变的用户任务，从首次打开工具一直走到用户能解释结果并知道下一步。可参考 [P15.3 的实测记录](docs/compatibility.md#p153-从样本预览到范围报告)。

1. **让一名子智能体扮演新手。** 使用独立上下文，只提供任务目标和用户能拿到的材料，不预先透露操作路径、实现细节或预期答案。让它先提出问题，再根据实际界面和提示追问。
2. **主智能体亲自用 Computer Use 操作。** 在隔离配置中使用本次候选包和合成或已脱敏的样例。按问题逐步操作，记录在哪里犹豫、选了什么、界面显示什么、是否需要额外解释。把看得到的内容反馈给新手，请它用自己的话说明结果、适用范围和下一步。
3. **修复后重走原路径。** 对照验收样例核实问题，修正有误或容易误解的行为、文案或说明，按需补回归测试。重新构建后，主智能体用相同输入从原入口复测，再让新手根据更新后的界面回答原问题。核对问题是否解决及原有功能是否仍正常。
4. **记录验收结论。** 在[兼容性记录](docs/compatibility.md)写明版本、环境、样例、新手问题、实际操作、修复前后结果及遗留问题。关键任务能走通、结果与预期一致且新手能正确解释时，才记为通过。受阻或未覆盖的步骤单列并说明原因。

模拟问答、界面实测、自动化测试和独立真人反馈分开记录。宿主测试和 CI 不能替代 Computer Use 复测。例如直接载入解开的 VSIX 时，应注明未手动验证安装。模拟新手和主智能体均不计入[体验维护 #2](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/issues/2)要求的两名独立使用者。

## 改动时要守住的边界

### 模块和依赖

- 优先用 MoonBit 实现转换、判断和关键测试。Python 负责编排和独立对照，TypeScript 负责编辑器交互。各模块独立构建，通过文件或标准输入组合。只提交合成或经授权且已脱敏的样例，排除原始抓包、本机路径、缓存和构建产物。
- 最小调用方、策略和编辑器使用主包 0.5.0，另四个实验仍用 [v0.3.0 根包](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/pkg.generated.mbti)。回放和策略 CLI 固定为 v0.3.0。编辑器还调用公开的 `cmd/web`。不导入主仓 `internal/`，不改变主仓依赖。详见[生态约定](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/docs/ecosystem.md)。
- 其他固定依赖包括 `tc-adventureking/ipset@0.3.4`、`usagi-star/mooncap@0.1.0` 和 `bobzhang/jsonschema@0.1.7`。升级要同步各 `moon.mod`、[版本断言](bridges/minimal-consumer/example/consumer_test.mbt)、[依赖检查](scripts/check_consumer.py)、CLI 来源与摘要、工作流和文档。复跑双后端及相关端到端检查。

### P2–P4 地址、解码和 SARIF

IPSet 只归并生成规则前的清单或计算单项要求的地址集合。保留原始规则顺序和审计输入。MoonCap 的 `queries` 逐条保留方向、顺序和重复项，未知或损坏的记录整批拒绝。新增输入类型时先补正反样例，不从抓包推断连接状态。

SARIF 合并保留完整 run，外部对照不能覆盖原件。固定样例有改动时，用同版本 CLI 在 `bridges/sarif` 下重新生成 `fixtures/compare.json`，保留相对 URI。保留 OASIS Schema 原始字节与[声明](bridges/sarif/schema/NOTICE.md)。不提交本机报告或 `*.generated.mbt`。

### P5–P6 坐标与回放

从盾牌侧栏进入，复测「打开示例」、搜索 `192.0.2.10 443`、点两侧行号与「试用数据」。`FW001` 只在编辑器显示为规则顺序警告，原始报告仍为 error。搜索显式条件与按执行顺序追踪要分别验证。切换规则或编辑文件后，旧搜索和批量结果都不能跳转。

[主仓位置](bridges/vscode/README.md#坐标约定)的行列从 1 开始，列与长度按 Unicode 码点计。VS Code 从 0 开始，以 UTF-16 码元表示左闭右开选区。用原文分别换算两端，禁止把码点长度直接加到 UTF-16 起点上。仅当缓冲区仍保留开头 BOM，才在第一行补回入口移除的一个 BOM。复测 CRLF、非 BMP、组合字符、空选区和越界。

保留两个显式 `onLanguage` 激活事件。主位置、关联位置和执行步骤共用坐标转换。按文档 URI、版本及原始字节摘要绑定快照，拒绝过期或未保存的编辑。仅使用复算的跳转位置，无位置时不构造选区。改动格式时同步[生成器](scripts/replay.py)、[加载器](vscode-extension/src/bundle.ts)、[MoonBit 复算](bridges/vscode/engine/replay.mbt)和真实宿主测试。

### P12 双版预览

预览只比较本地同族的两份规则和 1–64 条 `filter/INPUT` 五元组。保留原编号、重复查询和 CLI 的四类统计。只有明确的 `ACCEPT` 与 `DROP` 或 `REJECT` 互换才标记放行变化。缺少入口链声明的推定默认放行标为参考位置。完整显示两侧解析错误，即使出错的表不参与查询。已有报告仍须验证 SARIF 和清单。

用隔离安装包在空窗口和已有工程中点「比较两版」。定位 #4 后再点筛选，切换到 #1 的单步并交换，检查两列和选区没有回到 #4。复测错误定位、无位置、未保存规则与查询、磁盘替换、刷新、关闭。允许预览未保存输入，禁止自动保存。三份快照中任何一份变化都要阻止旧跳转。[安装后的宿主验收](vscode-extension/test/host.cjs)检查实际选区。

### P12.1 跨平台复验

三平台都应通过空窗口和已有工程的安装测试。确认本次 VSIX 内文件与构建结果逐字节一致。按文件所在卷的实际行为判断大小写，复测硬链接、目录别名、未保存编辑、外部替换和刷新。运行[确定性回归](vscode-extension/test/state.test.cjs)覆盖校验和显示期间的变化。12 组预览的共享摘要只在逐项复核预期变化后更新。P10 验收使用新目录，旧记录仍用原版本复验。

### P7 要求与回归

每项要求限定 IPv4 TCP、固定目的地址和端口、`filter/INPUT`。要求独立于样本和规则。按原序保留重复项、未知原因、`implicitDefaultAccept` 和 `NO_ACCEPT` 与精确裁决的区别。已确认回归仅包括旧版确定符合、新版确定违反的地址。

当前扩展复核集合和代表包的两侧路径。主仓 `cmd/web` 不做完整范围验证，完整复验运行 `python scripts/policy.py --offline --verify _build/policy`。改动格式时同步两层清单、生成器、独立预期、插件和宿主测试。

### P8 记录号与批内索引

按 IPv4、IPv6 顺序各自保序分批，每批至多 64 条。顶层 `capture.json` 中 `records` 的记录号从 1 开始，子批 SARIF 的 `packetIndex` 从 0 开始。通过映射还原全局顺序。第 2 条在第三批，第 66 条在第二批，局部索引都是 0，分别跳到第 3/3 行和第 6/8 行。不能直接按批次加 64。

复测小型 IPv4/TCP 的 v1、P7、v2 单批与多批，以及错号、跨批快照不一致、其他批次未保存编辑、末批失败不交付。复验附加 `--pcap FILE` 只核对有序五元组，详见[解析边界](bridges/mooncap/README.md#复用离线转换器)。

### P9 新增回归回放

保留 P7 v1 独立可读，`regressions.json` 绑定原 `policy.json`、`selection.json` 及非空时的 `regression/replay.json`。每项回归按 IPv4 数值选最小源地址，子包索引与原要求索引不能混用。保留两侧原始区域起点。复验使用 `python scripts/regressions.py --offline --verify _build/regressions`，只运行 P7 的复验不能确认新增回放。

复测空集、首个反例与新增回归地址相同或不同、重复要求第 1 与第 4 项、旧未知、新版违反和未知并存、伪造路径、漏项重排、不同快照和预算不足。宿主对照 `.0` 的两侧 `:INPUT` 以及 `.2` 的 `-A` 和 `:INPUT`，跳转使用根目录的规则快照。演示仅用于本地和 CI 验收，不单独上传。

### P13 按要求解释违反来源

用[带接口条件的旧版](bridges/policy/fixtures/four/before-unknown.v4)生成报告。打开 `regressions.json` 后，同一项内 `.0` 为既有违反，`.1` 缺少入站接口、无法归因，`.2/31` 为新增回归。点首个反例两侧均到第 2 行，点回归代表包选中旧版第 4 行、新版第 2 行。打开同目录 `policy.json` 仍能看三类地址，只显示原代表包的路径。两种入口都应拒绝在投影中写入额外归因字段后重算摘要的副本。

改动 [MoonBit 集合运算](bridges/policy/engine/project.mbt)时同步核对 P7 投影、P9 选包和 P10 计数。逐项检查三类互斥且并集为新版违反，新版未裁决另列。复测多段展开、重复项、稀疏索引、切换报告、推定默认放行及没有坐标的路径。范围列表不跳转，不能用某个代表包替代全网段的路径。

### P21 交接边界

定位码的公开校验值只能核对一致性。先用内置原件或独立提供的绑定摘要核对报告和有序规则，再由[宿主](vscode-extension/src/range.ts)匹配完整定位码。不可让页面决定文件、摘要或结论。预览和复算均从报告原文调用 [MoonBit](bridges/vscode/engine/range_replay.mbt)。接收测试先确认定位、撤销、重试，再确认两侧选区和两包。不能用代表包成功代替实际所选包。

保留 [state](vscode-extension/test/state.test.cjs)、[range](vscode-extension/test/range.test.cjs)、[point](vscode-extension/test/point.test.cjs) 三处 `P21 ` 前缀及打包、接收两端的实际执行检查。复测末次别名扫描和文件元数据检查期间的编辑、替换和通知，直到打开双栏前切走都要撤销接收。用 P20 的 `range.js`、`rangeView.js`、`rangeTrust.js`、`worker.mjs`、`engine.mjs` 分别替换新构建及 VSIX 中同一成员，重写内部清单后仍须拒绝。

### P20 复制边界

在[宿主测试](vscode-extension/test/state.test.cjs)中只用模拟剪贴板。完整格的代表包 JSON 仍可单独复制。只有双侧复算成功并定位到原件的具体包，才可请求纯文本复核信息。保留宿主确认、前后两次核对和写入前的变更检查。重测同格换点、同点重试、切走再返回、异报告同坐标、脏硬链接、替换文件和迟到结果。页面不得持久化凭据、路径或结论。

打包和接收必须执行 `state` 和 `range` 两套 P20 检查，保留所有 P18、P19 必测项。用 P19 的 `range.js`、`rangeView.js` 和 `input.js` 分别替换构建目录和 VSIX 内同一文件，验证重算内部摘要后仍拒绝。旧包回放使用对应的可信旧检出。

### P19 初始状态与焦点

从[真实 HTML 脚本与测试桩](vscode-extension/test/range.test.cjs)开始。09 初始只取消「动作未变」，仅格 3 展开。首次选点前改筛选和从 0 到 1 后分别重建，不能出现选点或向宿主要回看。选 13，返回后移至 14，再切到筛选框，重建时核对实际焦点、唯一 Tab 入口和所选包三项。220 像素还要检查聚焦按钮不被首列或右缘遮住。

打包与接收都跑 P18、P19 页面回归，保留两组前缀和实际执行检查。两端共用 [VSIX 成员及唯一身份检查](scripts/package_playgrounds.py)，接收仍须先验证独立摘要。用 P18 的 `rangeView.js` 同时换掉本地构建和包内文件，重写内部清单也要拒绝。保留重复身份、漏项、空项、旧宿主及旧引擎等负例。

### P18 往返与过期

按[核对边界](docs/compatibility.md#p18-状态和安全边界)在 09 保留筛选和格 5 的 `.3:22`，切回报告，返回后右移至 `.3:23`。用当前页面核对恢复的格号、坐标和唯一 Tab 入口。页面状态不得含路径、原件、摘要或复算结果。历史文字须标明返回未复算，按同一面板与包取回。切回时只检查已选规则的元数据及编辑状态，再次复算时重新验证全文与有序绑定。

重点测换点取消、切回前替换原件但通知尚未送达、硬链接编辑、同格换包、同字节重开、紧凑报告和 IPv6 同值异写。打包和接收保留全部 26 项宿主状态测试、后台线程源码核对及 [P18 页面](vscode-extension/test/range.test.cjs)和[引擎](vscode-extension/test/point.test.cjs)定点测试。三份测试文件需保留 `P18 ` 前缀用例。不得从附件获取代替可信检出的测试。

### P17 复算所选包

按[所选包指南](bridges/vscode/README.md#p17-复算矩阵中的所选包)从 09 格 5 选择 `.3:22`，与代表包 `.2:22` 对照。只有「复算所选包并定位」查 `.3`。页面只传 `point` 和格、行、列三个数值索引。保留按原格号操作代表包的旧命令。用[原件绑定](vscode-extension/src/rangeTrust.ts)校验报告和有序两份规则，按[同一报告](bridges/vscode/engine/range_replay.mbt)重新构造查询，核对两包的完整路径。只使用实际追踪得出的停止坐标。核实单点不延伸到整格。

复测[混合焦点](vscode-extension/test/range.test.cjs)的 9 → 13 → 返回或直接聚焦 13 → 14，全程一个 Tab 入口。再查[所选包负例](vscode-extension/test/point.test.cjs)、[宿主](vscode-extension/test/host.cjs)中格 7 同轨迹换序拒绝、[状态测试](vscode-extension/test/state.test.cjs)的过期与文件替换。接收端核实 46 项可复算、50 项未知，P16 同版 VSIX 配旧构建也必须在创建候选前被拒绝。保留 M19 的两步测试及防混包步骤。

### P16 首次证据和矩阵

按[三档表](ROADMAP.md#p16-按方向解释放行变化)复核 07、08、09。先在 [MoonBit](bridges/vscode/engine/range.mbt) 的原有校验中按原序累计左右实际花费，保留此前中断费用。只取双侧完整的首次新增与首次收回。相同动作仅路径变化单列，拒绝方式变化用 P14 对照。筛选不改格号与累计值。按四轴验证完整覆盖，先用精确整数判断目的地址、源端口固定及另两轴各至多 16，再按原矩形逐对映射。超限回退区间。

在[页面](vscode-extension/src/rangeView.ts)上先隐藏收回，再选 09 的 `.2:22`，应恢复显示并展开格 5，复算代表包时选中旧第 3 行和新第 2 行。对照 `.2:24` 仍丢弃和 08 的 `.2:22` 未知。回归须拒绝用 08 的报告摘要定位 09 的同号格。固定状态与全未知报告保持无脚本，按原格号查详情。复测窄屏滚动及 Tab、方向键和 Enter，区分页面脚本、宿主实际选区与手动体验。

### P15 外部范围报告

从盾牌点「打开范围比较报告」。[后台读取器](vscode-extension/src/worker.mjs)只从用户选择的本地 JSON 加载报告。[MoonBit](bridges/vscode/engine/range.mbt)在原始文本上检查重复键、整数、闭区间、覆盖、预算和结论，[路径检查](bridges/vscode/engine/range_trace.mbt)保留入口与停止链的区别。全域始终标明「外部报告，未复算」。不要解析报告中的 URI 为文件。检查目录链接、硬链接下的未保存编辑、换文件和读取期间变动。延迟通知须用原文件身份和摘要再核对，复测一次迟到通知与持续变化两种情况。

- **P15.1**　只有双侧完整格允许复制和定位。页面只传动作和原格号，拒绝额外字段。禁止命令链接。每次从原始报告按摘要重读，再用 [rangePacket](bridges/vscode/engine/range_replay.mbt) 返回的单元素数组对照固定版 CLI `compare`。地址族另传，保留接口和 `maxSteps`。核对 32 格的两侧路径与 22 个未知格的拒绝结果。
- **P15.2**　两份已保存规则各限 256 KiB。按[绑定协议](bridges/vscode/README.md#生成和核对绑定摘要)核对三份原件，[内置摘要](vscode-extension/src/rangeTrust.ts)不可由外部值覆盖，其他报告的预期值只经原生输入框取得。复测 `10-ssh` 的 `/24` 改 `/28`，即使代表包路径相同也必须拒绝。只使用 `rangeReplay` 复算的 UTF-16 停止位置。打开双栏后、设置选区前再次核对报告及两份规则，尤其是核对报告期间另一条路径出现脏编辑的情况。

- **P15.3**　按[界面实测](docs/compatibility.md#p153-从样本预览到范围报告)从 10 的三份文件切到同目录报告，只设置文件选择器的起始目录。复测等值 IPv6 地址的不同写法、组合数与来源数、05 未知格和预算到顶时的建议。核对整包 `moon-fwcheck-range/templates` 下全部模板的字节及查询字段。模拟新手问答和开发者实测单列，不计入 #2 的独立用户数。
- **P15.4**　[紧凑报告](bridges/vscode/engine/range_compact.mbt)必须按左右表和首次引用顺序核对所有步骤，绑定原始字节。复测相邻格的进位顺序和 CIDR 对齐。选择 [M19 样例](vscode-extension/test/fixtures/m19/)核对固定状态、代表包、缺状态与预算中断。含 `ctstate` 的报告只读，页面、命令及引擎都不能把它交给无状态的 `compare` 或内置追踪。

用 [11 组样例](vscode-extension/test/fixtures/m18/)按[验收表](ROADMAP.md#p15-打开范围比较报告)复测。[格号](vscode-extension/src/rangeView.ts)从 0 起，`firstDifference` 是首差格，和回放的路径分歧分开。四个计数保留十进制字符串。复测 [05 的 0.11.0 窗口](docs/range-report.png)、06 缺出接口、10 的四包全同与 255 个来源收回放行，以及 11 的超大计数。原件保留交接字节，改动时同步核对许可、清单和[已见排除](docs/holdout.md#维护排除记录)。运行期不依赖 M18 CLI。修改引擎后 P10 检查程序摘要会变化，使用新的 `--demo` 目录。

### P10 可信输入与复验

在可信检出中运行 [review.py](scripts/review.py)。评审者提供检查程序、工具、旧规则和要求，候选只提供一个文件或本地完整提交 ID 下指定的规则。使用 `--candidate` 或 `--candidate-commit` 时，生成和复验都须显式提供相同的 `--baseline` 和候选来源。遗漏或传入空基线应返回 `2/input`，不得自动套用演示要求。默认样例用 `python scripts/review.py --offline --verify _build/review`，在 VS Code 打开同目录的 `regressions.json`。完整目录含规则和地址，对外只展示脱敏统计。

升级 SDK、core、依赖或 CLI 时复核[固定工具链](.github/actions/review-tools/action.yml)和[模块及依赖摘要](scripts/review_environment.py)。变更检查程序或构建输入时同步核对 `checker_hash()` 的覆盖范围。旧记录需用原版本复验，保留原目录。新版验收可用 `python scripts/check_review.py --demo _build/review-new-demo`。离线准备要保留注册表索引，详见[跨机复验](docs/review.md#交给另一台机器)。

## 提交与交接

1. 功能或命令变化更新 README 和对应专题。规划与验收条件集中维护在 [ROADMAP.md](ROADMAP.md)，交接流程变化更新本文件。把已实测的差异写入兼容性记录，阶段交付记入开发日志。重要版本交接时附上[新手体验验收](#3-重要版本的新手体验验收)记录和未覆盖项。
2. 检查 `git status --short --branch`、`git diff --check` 和暂存区差异。文档变更检查相对链接、锚点、命令与预期退出码。按既有约定，本地验收后推送本仓 `main`。
3. 以 `git rev-parse HEAD` 的完整 SHA 核对 [Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml) 的 push 运行。主分支共 23 个作业，含七个模块 × Ubuntu、Windows、macOS 和两个 Ubuntu 评审作业。三个 `nftcheck` 作业均核对 MoonCap 管道与文件入口。三个 `minimal-consumer` 作业均用合成元数据实跑 M10 初筛，并离线复核内核证据及其反例。三个 `vscode` 作业均执行公开案例坐标核对、P6–P9、P13/P14 共 11 组报告对照、12 组预览对照和 VSIX 真实宿主测试。Ubuntu 的 `sarif` 另跑 Microsoft `sarif-tools==3.0.5`，`vscode` 另跑 `dpkt==1.9.8` 对照。
4. 核对 `review` 和 `reproduce` 在两台机器上生成相同记录，接收端成功离线复验。确认同次运行的 `moon-fwcheck-vsix`、`moon-fwcheck-replay`、`moon-fwcheck-policy`、`moon-fwcheck-capture` 均非空、未过期且有 SHA-256。检查接收作业成功下载四份产物并用其中的扩展[重新打开报告](scripts/check_artifacts.py)。

### Mooncakes 发布验收

本仓没有总模块。按需分别检查 [policy](bridges/policy/MOONCAKES.md)、[vscode](bridges/vscode/MOONCAKES.md) 和 [minimal-consumer](bridges/minimal-consumer/MOONCAKES.md)。三个模块的 [0.1.0 版本均已发布并验证](docs/compatibility.md#mooncakes-下游导入)。后续各自维护版本，安装时导入 `/engine` 或 `/example`。调整 `moon.mod` 别忘了核对 P10 固定摘要。已有检出的旧版生成文件已排除，示例原文和 `fixtures/https.v4` 必须同步。

发布前按[分包步骤](docs/mooncakes.md#正式实装顺序)先生成并验收接口，再分别运行 `moon -C bridges/policy publish --dry-run` 等命令。注册表会校验压缩包，解压检查需要安装依赖，勿加 `--frozen`。核对包内 MIT 许可证、第三方声明、说明和源文件，排除本地缓存。在独立调用方按说明用 Wasm 和 JS 跑例子。正式发布后核对注册表版本、摘要和干净安装。

### 标签与公开试用包

- **选定提交。** 发布前核对远端同名标签、[扩展清单](vscode-extension/package.json)、锁文件、VSIX 清单和 ZIP 版本。给通过上述验收的最终提交打附注标签。`v0.12.0` 指向[提交 `c0a8cbc`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/commit/c0a8cbceecbf66309c71c910ac626fe85f76df18)。0.13.0 回滚用 v0.12.0。更早的 [v0.11.1](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.11.1)（`9132a95`）仍保留原始 VSIX、校验清单和标签。当前工作流只在主分支推送、拉取请求或手动触发时运行，推送标签不会触发验收或创建 Release。
- **核对附件。** 选定同一份已验证的 VSIX，确保 ZIP 内的 `moon-fwcheck.vsix` 与单独提供的同版本 VSIX 逐字节一致。修改扩展 README 会改变 VSIX，修改[上手说明](docs/quickstart.txt)会改变 ZIP。检查包内 `先读我.txt` 和 VSIX 的 `extension/readme.md`，查询和抓包编号不能被转成 GitHub 议题链接。用最终 ZIP 和 VSIX 的字节生成外部 `SHA256SUMS.txt`。本地与 CI 的 SDK 可能不同，避免混用产物和摘要。
- **核对下载。** 在 [GitHub Releases](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/latest) 发布后，匿名下载 ZIP、VSIX 和 `SHA256SUMS.txt`，核对外部摘要和包内 `SHA256SUMS`，再用下载的扩展打开三套演示、五组 M18 样例及四份 M19 报告。确认可用后同步 [README](README.md)、[安装说明](bridges/vscode/README.md#安装和试用)、[策略指南](bridges/policy/README.md#同一项要求的三类来源)、[回放指南](docs/replay.md)和[评审指南](docs/review.md#连接性与自动验收)的公开下载链接。
