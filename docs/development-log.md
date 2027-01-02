# 开发日志

## 2027-01-02（UTC） · Codex 总负责人 · 补齐 P23 公开规则清单

[8d9a3f9 的首次运行](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/53240304394)有 19 项通过、三平台 minimal-consumer 失败，最后的工件复核跳过。两份迁移规则改变了公开路径清单。我用固定 M10 的三个公开文件和合成元数据复现失败，保留原有记录，将两份文件和 33 份不同的内联、生成及拒绝用例规则登记在同一家族。更新两枚指纹，新增改名副本、同源变体和未见对照检查。[维护说明](holdout.md#维护排除记录)列出取值范围与更新方法。

本机筛选测试 28 项通过。复跑 `python -B scripts/p23.py --check`，Wasm 与 JS 各 8 项通过，每端复核 20 份报告、1,310,720 个端口判断及 22 次拒绝。未接触独立留出数据，未修改七个消费端的 CI 矩阵。修复证据见本机 `_build/push-20270102-pre041/fix/`。

## 2027-01-02（UTC） · Codex 总负责人 · P23 推前复审与交付

本次获准推送此前各轮更新。我核对 15 份待提交文件，复现了文件名末尾加斜杠仍读入原文件的问题。[入口](../scripts/p23.py)现在先拒绝目录后缀，再转换路径。[独立复算](../bridges/migration/check.py)增加两侧各两次真实入口拒绝测试。Windows 上另查反斜杠、缺失文件和非法预算，均退出 2、标准输出为空。Wasm 和 JS 各 8 项通过，逐端口复核 20 份报告及各 22 次拒绝。两格仍保留 65,513 个未知。

配套仓只交付主线，不改上游依赖或发布包。托管工作流覆盖原七组消费端及复验，不含 P23。精确提交和运行结果另记于本机 `_build/push-20270102-pre041/handoff.md`。未做新内核观测、独立留出评测或 POSIX 入口实测。

## 2027-01-02（UTC） · Codex 总负责人 · P23 验收复核

我复跑完整与两格示例，再按独立审查发现的漏检补强[逐端口复核](../bridges/migration/check.py)。20 例逐一手算旧侧自比费用，并检查全部交集起点。故意把 10 步改为 9 或 50,001、将同动作的 8,192 段合为一段，均被拒绝。补充 Node.js 要求与 POSIX 路径检查。将[文件审核入口](../scripts/p23.py)的报告输出移到临时目录清理之后，模拟清理失败时标准输出为空。

Windows 本机 Wasm 和 JS 发布构建各 8 项通过，20 份报告原始输出和退出码逐份相同，每端 22 个拒绝样例无标准输出。实际运行文件入口，默认预算确认 22 新增、8001 收回，两格保留 65,513 个未知。无效预算和缺失文件退出 2。复核日志及最终摘要见 `_build/p23-20270102/acceptance/`。未实测 POSIX、托管 CI 或内核，未改现有包和上游依赖版本，未提交推送。

## 2027-01-02（UTC） · Codex · P23 迁移审核

- 核实干净的 `a55ede6`，先记[验收条件和手算](../ROADMAP.md#p23-迁移后哪些目的端口改变了放行权限)。[隔离入口](../scripts/p23.py)只从两个本地 Git 仓归档固定提交。每次创建新目录，按实际包图核对路径、版本、直接与传递导入，保留既有稳定依赖及旧证据。
- [MoonBit 核心](../bridges/migration/audit.mbt)从主仓公开范围自比获取旧动作和格界，与 nft 单批求值的区间求交。逐段列出新侧规则或默认策略位置，分别报告已证变化与完整性。用[示例](../bridges/migration/)复核 22 新增后继续到 8001 收回，限两格时仍有 65,513 个未知。
- [本机结果](compatibility.md#p23-迁移审核)包括 Wasm 与 JS 调试、发布各 8 项，双端发布输出一致。[独立复算](../bridges/migration/check.py)每端核对 20 份全域报告与 22 次失败。新增双向已证但不完整、默认丢弃、无效尾句和错误 hook。证据见 `_build/p23-20270102/`。未改上游、扩展或发布，未提交、推送或访问网络。

## 2027-01-01（UTC） · Codex 复审员 · P22 确认框与输入副本

- 在新副本把格 5 确认框所选 .3 改成 .2，旧检查漏过了 10 次误示。保留 `_build/audit7-flow-aca9fccfc13748a594073911e764ca8c/modal-probe/`。现由[隔离端点](../scripts/p22_endpoint.cjs)按原报告和请求坐标核对标题、正文和按钮，取消与确认都查。发送端另查每次写入数，接收端分别记录两种取消预览。原 VSIX 保持原字节。
- 在 `_build/p22-aa4850b/` 下用 Node 26.13.0、24.24.0 双向复跑，见 `pair-h68vjolh/` 和 `pair-whyziz9m/`。独立从报告矩形核算八份进程记录，每方向 46 个已判、50 个未知及一个外部正控，47 行码摘要保持一致。`dialog-0193b9b945/` 记录独立核算及六项变异，改错所选、代表、两种取消预览、发送标题或多加按钮均被拒绝。
- 另据 `_build/a7o-c2f9055417/staging_check/observed.json` 中规则行尾变更仍通过的反例，[CLI 对照](../scripts/check_p22_cli.py)在每个程序执行前后逐字节核对输入与 `stdin` 留档。第六轮 Native 的 `09-ports-41-global`、`missing` 正控退出 4、3。执行前或执行后把规则 CRLF 改为 LF，或给 `stdin` 追加 LF，四次均拒绝，见 `dialog-0193b9b945/staging/summary.json`。此处只复测两项 CLI 案例。未操作真实剪贴板、安装环境或远端，未做真人或跨机测试。

## 2027-01-01（UTC） · Codex · P22 第六轮原件的双端复验

- 从干净的 `aa4850b` 和第六轮标签开始，先读总路线图，在[本仓路线图](../ROADMAP.md#p22-第六轮原件的双端验收)记录格 5 手算与拒绝条件。保留原件及历史失败，新副本、证据和试验反例均在 `_build/p22-aa4850b/`。
- 新增[双向验收](../scripts/check_p22.py)和[隔离端点](../scripts/p22_endpoint.cjs)。按独立摘要验证本机 accepted 及托管工件 18394106595。双端只交接码，真实 Worker 在不同目录从原件复算。09 恢复索引 13 而非 9，旧第 3 行 ACCEPT、新第 2 行默认 DROP。加入可重算校验值的未知、共同已判点串码、双侧同轨迹错序、撤销、过期和迟到结果。独立只读复核后加强调用计数、取消选择文件和外部正控，固定同次脚本快照。
- [主仓兼容检查](../scripts/check_p22_cli.py)用第六轮与两个隔离试验件跑 M18、M19 和诊断。随后按 `paired-01` 锁定 `pair-02` 候选，与主仓 `m21-ready.md` 的 64 文件摘要一致，Native 与 Wasm 的 32 组原始输出、错误流和退出码符合预期。两种行尾可有相同报告和诊断，但接收时必须给出精确原件。保留两处体验问题和[双人跨机空表](p22-handoff.md)。
- [兼容性复测](compatibility.md#p22-原件兼容与隔离演练)记录七模块、Node 双版本、CLI 安装、接收与反例。首轮同名日志停止、Node 24 接收实际落到 26 的记录均保留，按新名称和版本断言重跑。未改扩展或依赖，无真人、跨机、宿主真实剪贴板、图形窗口或外部操作。未暂存、提交或发布。

## 2027-01-01（UTC） · Codex 总负责人 · P21 跨仓复验与重建

- 复审者修复了[代表包任务取消](../vscode-extension/src/range.ts)和[同组测试跳过漏检](../scripts/package_playgrounds.py)。保留修复前反例，新增四条取消测试和混合跳过、TODO 的回归。旧宿主的四条取消回归均失败，新宿主全部通过。
- 从工作树建立新副本。七模块双端各 158 项，Node 24 和 26 各 152 项，打包测试 16 项。双版本净副本接收、四地址检查、M19 回放、120 次预期拒绝、独立解包及跨仓三档复算通过。详见[验收记录](compatibility.md#p21-交接与接收)。
- [新包及原始摘要](p21.md#本机候选)位于 `_build/p21-e1e2c6d/accepted/`。此前的 `final/` 保留作历史对照。未改版本，未操作真人剪贴板、重跑图形宿主、推送或发布。

## 2027-01-01（UTC） · Codex · P21 所选包交接和独立接收

- 开始时工作树干净，`main`、HEAD 和第五轮注释标签 `checkpoint-2027-01-01-r5` 解引用均为 `e1e2c6d2a6e3f755c36f847fd396a6e50e92763f`。[第五轮主线](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/53112482104)已通过。先读总路线图，在[本仓路线图](../ROADMAP.md#p21-交接和接收所选包)写格 5 手算及反例，再开发。
- 保留 P20 两行文字和代表包入口。新增主动交接与接收，宿主只复制确认过的一行定位码。按内置原件或另取的可信摘要独立核对报告和两份有序规则。[MoonBit 预览](../bridges/vscode/engine/range_replay.mbt)只给出两包的五元组。确认后恢复具体选点，重读原报告，重新验证代表包和所选包的双侧追踪。
- 独立复审复现了末次读取期间文件变化、规则监听过早释放及打开文档期间切走仍显示编辑器。修复并补回归。首次制包碰到随机页面标识误中令牌子串断言，改为比较完整导航状态。复审者在最终解包副本复跑 42 项全部通过。
- 481 像素两次复现启动期筛选框失焦。先写反例，增加一次受可见性、窗口焦点和用户操作限制的补焦。保留修复前的 `verified/` 对照，另建最终候选。独立浏览器补测恢复和防抢焦 28 项。
- 七模块 Wasm、JS 各 158 项。Node 24、26 各 148 项。07–09 有 46 个已判点通过交接与接收，50 个未知点均拒绝。09 格 5 恢复 `.3:22`，代表 `.2:22`，旧第 3 行 ACCEPT，新第 2 行默认 DROP。两种安装宿主及两个宽度的隔离合成操作已分开记录。未验证真人、原生剪贴板和跨机操作。
- [本机候选、原始摘要和复跑](p21.md)位于 `_build/p21-e1e2c6d/final/`。两版 Node 净副本接收、重打及 120 次预期拒绝通过。见[实测与边界](compatibility.md#p21-交接与接收)。保留全部旧构建及失败记录。版本仍为 0.12.0，未暂存、提交、推送、打标签、发版或操作议题。

## 2027-01-01（UTC） · Codex · P20 提交前复验

我从 `edb374c` 归档和 16 份工作树改动另建构建、接收两份副本。[编辑器、打包和接收复验](compatibility.md#p20-提交前复验)通过。重建 ZIP、VSIX 均与原候选逐字节一致，Node 24 和 26 分别通过 127 项。核对了主线的三平台打包测试、Linux 制包与下载接收步骤。本次只补交接记录，未更改实现、版本或既有产物。未复跑图形宿主、真人剪贴板或远端 CI。具体提交和主线运行待推送后核对。

## 2027-01-01（UTC） · Codex · P20 复制所选包复核信息与折叠焦点

- 开始时工作树干净，`main` HEAD 和第四轮注释标签 `checkpoint-2027-01-01-r4` 均指向 `edb374c2800bcde2b9624b90be528682de492841`。[第四轮主线 Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/53106656190) 23/23 通过。CI 包引用当轮的原始摘要及差异记录，本机 P19 独立复核。先看总目标，写[第五轮验收](../ROADMAP.md#p20-复制所选包的复核信息)。
- 先用 P19 解包副本及 09 索引 13 重现格 5 收起后 SUMMARY → BODY。两种宽度一致。[页面](../vscode-extension/src/rangeView.ts)重建时按可见性和展开状态恢复焦点。仅在所选包双侧复算与定位成功后显示「复制所选包复核信息…」。[宿主](../vscode-extension/src/range.ts)生成最小纯文本，预览与确认后都检查报告、选点、双侧来源和编辑状态。旧的代表包 JSON 入口保持独立。
- 独立复审揭示最后一次检查期间的报告通知、脏硬链接、Windows 路径大小写和保留页错过回看问题。修复后又复现并阻断了确认期间同点重试导致旧请求写入。最终 23 项独立验证通过。模拟新手追问切回时是否重新检查原件，增加页面及[包内提示](quickstart.txt)后重建走读。
- 七模块 Wasm、JS 各 157 项，Node 127 项，Python 4、5、14 项。07–09 逐一模拟 46 个已判和 50 个未知。VS Code 1.151.1 空窗口、已有工程安装通过。隔离观察副本用合成操作在 220、481 CSS 像素各重建七次。格 5 所选 `.3:22` 对照代表 `.2:22`，旧第 3 行 ACCEPT，新第 2 行默认 DROP。取消零写入，确认一次。无头 Chromium 五档字号 640 次入口可见性检查通过。
- [最终候选、使用范围及复跑](compatibility.md#p20-所选包复核信息)在 `_build/p20-edb374c/verified/`。无构建接收通过，ZIP 与目录 81 个成员、80 项摘要相符。独立重打一致，10 个单件混搭、5 组身份、3 组成员和 5 份旧 VSIX 共 92 次预期拒绝。M19 离线报告 4/4/3/3，追踪 0/0。保留初包、失败记录、原构建及旧证据。
- 仅用模拟剪贴板。Computer Use 目视确认提示和焦点，未确认桌面键鼠送达。真人安装、手选文件、Tab 和 Enter 全程、原生确认框和粘贴、跨系统与跨机待验。未运行创建临时提交的 P10 包装测试。未暂存、提交、打标签、推送、发布或新增远程动作。

## 2027-01-01（UTC） · Codex · P19 跨仓复审

我核对第四轮基线与交付，并安排三位独立审查者复跑键鼠、状态和归档。候选在无头 Chromium 的 96 个点及 81 组错误或跨报告状态均通过。Node 24 重打包后 81 个成员、80 个摘要和候选原件一致，Python 4、5、12 项通过。三种宽度下都能复现选中后收起详情再重建时焦点落到页面主体的问题，留给 P20。未新增人工操作结论。回溯标签 `checkpoint-2027-01-01-r4` 仅标记源码，保留已发布版本和候选包。

## 2027-01-01（UTC） · Codex · P19 首次选点和筛选焦点

- 工作区起初干净，`main` 的 HEAD 和第三轮注释标签 `checkpoint-2027-01-01-r3` 均指向 `8746954e1c13067b3b6f21559f1d2108bbcfac86`。先读第四轮总目标并细化[本仓路线图](../ROADMAP.md#p19-首次选点前的状态和焦点)。在隔离副本用 P18 原包脚本及实际 HTML 的勾选、展开初值复现三条失败，原有五项对照通过。
- [页面状态](../vscode-extension/src/rangeView.ts)保留尚未选包时的筛选和矩阵入口。重建按当前面板、实际矩阵和字段类型检查，筛选焦点、唯一入口和选点分别恢复。独立复审在窄屏发现入口 1 只露出一部分，真实宿主复现后缩窄固定首列、聚焦时确保按钮可见。[页面回归](../vscode-extension/test/range.test.cjs)补齐筛选框只聚焦、切换、无选点、异常状态和 Tab 与返回按钮的差别。
- Windows VS Code 1.151.1 的未插桩 VSIX 在空窗口、已有工程中通过安装测试。隔离观察副本用合成操作在 220、481 CSS 像素各重建五次。选格 5 的 `.3:22`，对照代表包 `.2:22`，左旧第 3 行放行、右新第 2 行默认丢弃。返回 13 → 14，切换「动作未变」后焦点仍在该框。改选格 6 不沿用结果。独立无头 Chromium 复查 640 次可见性和 41 种无效状态。根据模拟新手追问补充[包内说明](quickstart.txt)，复测筛选与两个返回位置。
- [接收端](../scripts/check_artifacts.py)只读取首条 Identity，复现了重算摘要后重复身份漏检。与[打包端](../scripts/package_playgrounds.py)共用清单校验，并确认可信检出的 P18 和 P19 页面测试都实际运行。两次新副本的 VSIX 摘要一致。最终 ZIP 重打一致，81 个成员与 80 项内部摘要通过，无本地构建也能复核。P16–P18 七组混搭、五组身份和三组成员异常各验四种拒绝。
- 七模块 Wasm、JS 各 157 项，编辑器各 69 项，Node 110 项，Python 4、5、12 项通过。07–09 逐点 46 个已判、50 个未知，12 组预览、36 项公开查询、P6–P9 与 P13/P14 回归、P10 离线生成和复验、M19 报告 4/4/3/3 与追踪 0/0 通过。[最终候选、摘要、命令与限制](compatibility.md#p19-候选与复跑)见本机 `_build/p19-8746954/verified/`。保留旧构建和证据，P18 原件和公开版 0.12.0 摘要未变。
- Computer Use 目视核对了实际界面，未确认桌面键鼠送达。人工安装、手选文件、键盘遍历与 Enter 改选全程、其他系统、跨机及远端 CI 待验。未运行创建临时提交的 P10 包装测试。未暂存、提交、打标签、推送或发布。

## 2027-01-01（UTC） · Codex · 四仓检查点复审

我核对 P18 交接与打包入口，安排三位独立审查者分别复测页面、引擎和交付包。96 个点中 46 个已判，50 个未知无复算操作。双端引擎各 69 项、Node 106 项通过。打包端允许多余文件，接收端会拒绝，已补齐清单、空成员及唯一扩展身份核对。两种输出均拒绝附加文件和错误发布者，M19 与打包测试分别通过 4、5、10 项。P18 重新打包与原候选 81 个成员逐字节一致。保留既有原件与摘要，不发版。首次选点前的状态丢失和筛选控件焦点问题转入 P19。未将合成事件记作真人验收。

## 2027-01-01（UTC） · Codex · P18 双栏定位后回到报告

- 在 `0d9341f` 及 P17 打包复审后的工作区，先记录[第三轮范围与反例](../ROADMAP.md#p18-页面生命周期)。先用同一份 HTML 模拟页面重建，再用真实 VS Code 1.151.1 隔离宿主复现 P17 双栏切回时丢失选点、筛选和入口。两版的探针均记录到一次重建。
- [页面](../vscode-extension/src/rangeView.ts)只恢复当前面板内的安全展示状态。[宿主](../vscode-extension/src/range.ts)按确切包回看上次核对的左右结论和行号，切回不会复算。独立复审后补了切回前原件先变、通知未到和首个选择框内换点取消两类反例。再审通过。[MoonBit](../bridges/vscode/engine/range_replay.mbt)对 IPv6 同值异写给专门原因，仍拒绝不一致的完整追踪。
- [实机与模拟记录](compatibility.md#p18-现场复现与界面)中，格 5 所选包 `.3:22` 从旧第 3 行放行变为新第 2 行默认丢弃，代表包仍为 `.2:22`。返回宽 220 或 481 CSS 像素的面板后保留筛选和选点，合成操作的唯一 Tab 入口为 13 → 14。正常安装测试在空窗口和已有工程中通过。Computer Use 目视核对了选区及回看内容，未确认桌面点击送达。根据模拟新手追问在包内增加两条可选单包追踪命令及核验方法，实跑两侧完整轨迹相符。
- [最终候选及独立摘要、复跑命令](compatibility.md#p18-本地候选与复跑)见 `_build/p18-local-0d9341f/verified/`。ZIP 与目录 81 个成员相同，无本地构建的接收副本也通过。P16、P17 六种单文件混搭全部拒绝。七模块 Wasm、JS 各 157 项，Node 106 项，M19 与防混包 Python 回归 4、5、8 项。三档 46 个已判和 50 个未知、既有演示、P10 本机离线生成与复验、M19 四份报告 4/4/3/3 和双侧追踪通过。
- 保留原构建、十份未跟踪材料、旧版附件和独立 CI 步骤。未运行会临时提交的 P10 包装测试。待真实用户从安装、手选文件到相邻端口走通全程，另待跨平台、跨机及远端 CI。未暂存、提交、推送、上传或发布。

## 2027-01-01（UTC） · Codex · P17 宿主与后台线程打包复审

- 先更新[本仓路线图](../ROADMAP.md#p17-区分所选包与原格代表包)，复现 P16 的 `range.js` 或 `worker.mjs` 同时混入构建目录和 VSIX 时打包漏检。打包前和验证独立摘要后的接收端均核对后台线程源码，并复用可信检出的宿主状态测试。新增两项[回归](../scripts/test_package_playgrounds.py)。
- [仓外临时副本复验](compatibility.md#p17-宿主与后台线程混搭复审)中，14 次打包负例和 4 次接收负例均按预期拒绝。重打 ZIP 与原候选摘要相同。无本地构建的接收端也通过。保留三档 96 个组合、三套演示、四地址评审和 M19 离线复算。三组 Python 回归共 14 项通过。
- 未改前端、引擎、原候选及已有构建。本轮未重跑真实编辑器、其他平台或远端 CI。未暂存、提交、上传或发布。[P18](../ROADMAP.md#p18-页面生命周期)由下一轮独立开发会话承接。

## 2027-01-01（UTC） · Codex · P17 所选包复算与焦点

- 在 `0d9341f` 及现有 M19、P16、打包复审成果上先写[第二轮范围与验收](../ROADMAP.md#p17-区分所选包与原格代表包)。修复键盘移到 9、点击 13、返回或直接聚焦 13 后右移到 14 留下两个 Tab 入口的问题。详情[并列所选包与代表包](../bridges/vscode/README.md#p17-复算矩阵中的所选包)，保留原格路径及原命令。
- [MoonBit 引擎](../bridges/vscode/engine/range_replay.mbt)重验格号、坐标、固定轴和原格证据，再用 0.3.0 实际复算所选包的完整左右路径与停止位置。[宿主](../vscode-extension/src/range.ts)沿用有序绑定和快照。未知、固定状态、中断、过期、跨格和路径不符均拒绝。独立审阅逐点核对三档 96 项，补入格 7 同轨迹换序拒绝。
- [本机候选、独立摘要与复跑命令](compatibility.md#p17-本机候选复验)对应 `_build/p17-local-0d9341f/P17-candidate.zip` 及同名目录。两种输出与干净解压的 81 个成员一致。接收端复算 46 项、拒绝 50 项未知。09 的 32 个包中 20 个为非代表包，另用固定 CLI 逐包核对 64 条轨迹。格 5 实查 `.3:22`，代表包仍为 `.2:22`，左第 3 行放行、右第 2 行默认丢弃。格 7 的 `.2:24` 两侧默认丢弃。
- 七模块 Wasm、JS 各 156 项和 Node 97 项通过，既有演示、P10 本机离线生成及复验、P13/P14、同版防混包和 M19 通过。四份状态报告原字节一致，退出码 4/4/3/3，两侧 RELATED 均为 0。未运行会临时提交的 P10 包装测试。
- [页面与宿主](compatibility.md#p17-页面与体验)在 305、963 CSS 像素宽下通过组件断言。真实安装的已有工程前两次超时，待负载稳定后按原 90 秒时限重跑，空窗口和已有工程均通过。目视确认两包与未知提示，桌面点击返回未确认，手动选文件和双栏定位全程待测。模拟新手反馈已补入上手指南。未计真人，未做跨机、其他平台及远端 CI。保留旧构建、原件及独立工作流步骤，未暂存、提交、推送、上传或发布。

## 2027-01-01（UTC） · Codex · P16 打包与接收复审

- 复现同版旧 VSIX 误入整包。修复[打包检查](../scripts/package_playgrounds.py)，在写出前核对将要分发的字节并用可信本地构建检查 09 样例。[接收检查](../scripts/check_artifacts.py)独立核对三档 96 个坐标的格号及方向。保留 M19 两步，在其后增加独立的[打包回归步骤](../.github/workflows/minimal-consumer.yml#L79-L81)。
- [仓外临时副本实测](compatibility.md#p16-同版旧包与接收检查)中，旧版和混用构建均被拒绝。P16 两种输出的 81 个成员均与原件一致。原候选和新目录通过复验，三个注入的格号或方向错误均被发现。M19 两组测试 4、5 项和新增打包测试 2 项通过。Python 3.10 仅检查语法，实际使用 3.12.6。
- 未改变现有构建、候选、扩展或引擎，未重跑真实宿主、跨平台或远端 CI。未暂存、提交、上传或发布。[P17](../ROADMAP.md#p17-区分所选包与原格代表包)由下一轮独立开发会话承接。

## 2027-01-01（UTC） · Codex · P16 首次放行变化与小域矩阵

- 从 `0d9341f` 和已有 M19 联验工作区继续，先写[本仓范围与验收表](../ROADMAP.md#p16-按方向解释放行变化)。[MoonBit](../bridges/vscode/engine/range.mbt)沿用每格校验和实际预算，分别给出首次新增与收回的原格号及累计步数，计入先前中断。按原矩形映射来源与目的端口，另两轴固定且每轴至多 16 时才展开。保留路径变化、未知原因、超大计数与固定状态只读。
- [报告页面](../vscode-extension/src/rangeView.ts)按原格联动两侧路径，筛选只影响详情。补入 07、08、09 原件和查询模板。三份报告按新增、收回、未变、未知依次为 0/0/6/26、2/0/6/24、6/2/24/0。首次新增在格 3 累计 13 步，首次收回在格 5 累计 20 步。独立审阅核对 96 个组合及反转方向、紧凑副本、越界和多轴回退。完整报告的 32 对轨迹与 v0.3.0 CLI 一致。
- 在独立源码副本构建。七模块每后端 152 项、Node 88 项、双版预览、公开案例及坐标、四套宿主演示、P13/P14 和 M19 两组测试通过。P10 新目录离线生成和复验均返回 4。Windows 低负载下单独运行安装测试，原时限内通过，选区和跨报告负例符合预期。
- [候选与复跑命令](compatibility.md#p16-双向首次证据与小域矩阵)记录于兼容性说明。全新目录打包、干净解压核对 80 项摘要，M19 离线复算仍为 4/4/3/3 和 0/0。保留旧 ZIP、VSIX、清单、两步 CI 和上轮六份未跟踪文件。新 VSIX 沿用 0.12.0 版本号，仅供隔离试验。
- 实机观察三档报告，按模拟新手追问补充[复查非代表包](../bridges/vscode/README.md#p16-按方向核对范围报告)并实跑 `.3:22`。另在 305 CSS 像素宽的 VS Code Webview 中用合成事件验证三档矩阵的横向滚动、焦点、筛选与格 5/7 联动。手动安装及完整鼠标、键盘和窄屏滚动体验尚未确认。未跑跨平台、远端 CI 和跨机复现，未计入真人试用。未暂存、提交、推送或发版。

## 2027-01-01（UTC） · Codex · M19 联合验收与 Windows 失败传播

- 在仓外副本中反转打包测试第 36 行的断言，用本机 PowerShell 7.7 模拟 Actions 脚本的退出处理。原先同一步内打包测试退出 1、核对脚本测试退出 0，整个步骤仍返回 0。将[工作流](../.github/workflows/minimal-consumer.yml#L73-L78)拆成两个独立步骤，每步显式指定测试文件。
- 从修改后的 YAML 提取两条命令分别执行，正常通过 4 项和 5 项。保留反转的断言时，第一步返回 1。分别隐藏测试脚本时，对应步骤均返回 2。
- [联合复验](compatibility.md#m19-两仓候选联合验收)核对候选 ZIP 和主仓模拟构建的摘要后在新目录解压，四份报告逐字节一致，退出码为 4、4、3、3，左右两侧追踪均退出 0。对照旧包和固定提交，候选内部 68 项摘要、三份输入、四份报告与 VSIX 均通过校验。接收端重开三套演示、M18 和 M19 通过。
- 只改工作流、兼容性记录及交接，保留既有候选和版本。本轮未重跑完整模块或宿主测试、Linux、macOS 和远端 Actions，未提交、推送或发布。

## 2026-12-31 · M19 固定状态报告离线复算（本地开发候选）

- 从 `0d9341f` 开始，逐字节保留 v0.12.0 四份报告。从[上游 M19 固定提交](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/22f268a1a9c86242fde2bf9df34ba166f8835980/examples/compare)的 Git 对象提取两份规则与一份查询，核实来源、Apache-2.0 许可及[三项摘要](../vscode-extension/test/fixtures/m19/README.md#来源与许可)。扩展内置引擎和默认自动对照 CLI 保持 0.3.0。
- [核对脚本](../vscode-extension/test/fixtures/m19/verify.py)只使用显式指定且摘要匹配的本地 CLI，在临时目录先旧后新复算。两个公开提交的归档构建均复现四份原件和两条完整轨迹。旧标签与新提交自报版本相同，实测旧版拒绝状态查询。独立复核后补上 Windows 缺少 `moonrun` 时的提示和回归。
- [打包](../scripts/package_playgrounds.py)与[接收](../scripts/check_artifacts.py)核对原件、顺序、清单和来源，CI 新增 9 项无需 M19 CLI 的标准库测试。[本地验收](compatibility.md#m19-离线复算候选)覆盖干净解压、68 项摘要、正式版 VSIX 原字节和三套演示。未改已发布附件，未发布候选包。

## 2026-12-31 · 发布 v0.12.0

- [v0.12.0](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.12.0) 的附注标签指向[提交 `c0a8cbc`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/commit/c0a8cbceecbf66309c71c910ac626fe85f76df18)。[三平台与跨机验收](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52917007597)共 23 个作业通过。已核对四份 Actions 产物并[复验公开下载](compatibility.md#v0120-发布附件和-actions-构建)。
- 同步整包、扩展和校验清单的下载链接。保留 [v0.11.1](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.11.1) 及原始附件供回滚。

## 2026-12-31 · P15.4 读取紧凑范围报告与固定连接状态

- 本仓以 [`8e26d27`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/commit/8e26d2740ef2320f1db9623522344c885d5a384f) 为起点。[源码版 0.12.0](../vscode-extension/package.json)兼容上游 [v0.3.7 预发布版的紧凑输出](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.7/benchmarks/compact/README.md)与 [`22f268a` 的 M19](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/22f268a1a9c86242fde2bf9df34ba166f8835980/docs/m19.md)。Mooncakes 根包和自动对照 CLI 保持 0.3.0。
- [读取器](../bridges/vscode/engine/range_compact.mbt)按原格号、左右表和执行次序解析步骤引用，原始字节继续用于摘要核对。查询地址须对齐网络边界，格子按四轴顺序连续覆盖。带连接状态的报告只允许阅读和筛选。没有样本预览时，文件选择器从本次窗口里上次成功选择报告的目录开始。
- [本地验收](compatibility.md#p154-紧凑报告与固定连接状态)对照 33 组普通和紧凑报告。开发版整包新增[四份 M19 报告](../vscode-extension/test/fixtures/m19/)，保留 v0.11.1 正式附件。[外评排除清单](holdout.md#维护排除记录)追加两份 UFW 规则的摘要，合计 18 个家族、52 个不同摘要。
- 复审后区分实际接口名与未指定的接口，复查沿用报告中的状态。新增保持追踪路径不变的步骤表反例，并在测试和接收验收中分别核对 M19 紧凑格式及展开结果。

## 2026-12-29 · 发布 v0.11.1，保留 v0.9.0 回滚点

- [正式版 v0.11.1](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.11.1) 的附注标签指向[提交 `9132a95`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/commit/9132a9529a3628183b5abae24e5c8ebbe566f2d6)。[三平台验收](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52647442463)的 23 个作业全部通过。第二台机器重建了相同的评审记录并完成离线复验。
- 重新打包与本地验收的 ZIP 逐字节一致。[新手体验记录](compatibility.md#p153-从样本预览到范围报告)列出实际操作和未覆盖的安装步骤。匿名下载 ZIP、独立 VSIX 和 [SHA256SUMS.txt](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.11.1/SHA256SUMS.txt) 均返回 HTTP 200。两项外部摘要、59 项内部摘要和内外 VSIX 一致。用下载的扩展复核三套演示、双版预览、两组 M18 样例及四地址评审。下载校验使用 Release 随附清单，Actions 的构建摘要另计。
- [上一正式版 v0.9.0](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.9.0) 的标签仍指向 `7200d2b`。已匿名下载原始附件，复核两项外部摘要、48 项内部摘要和内外 VSIX。回滚时安装该版 VSIX，保留新版的范围报告和原始规则。旧版没有 M18 报告入口。

## 2026-12-29 · P15.3 从样本预览到范围报告

- 一名子智能体模拟新手提问，主智能体用 Computer Use 在隔离的 VS Code 中操作 10 和 05 两组示例。[实测记录](compatibility.md#p153-从样本预览到范围报告)区分了模拟提问、界面操作与自动安装。独立使用者试用仍待记录。
- [扩展 0.11.1](../vscode-extension/package.json)区分样本查询和范围报告，文件选择器从当前查询目录开始。报告解释组合数、显示代表包的具体地址和端口，并按未知原因及剩余预算提示如何重试。复核修正了等值 IPv6 地址写法不同和预算达到硬上限时的提示。
- 开发版整包新增两份 [M18 范围查询模板](../scripts/package_playgrounds.py)。[上手说明](quickstart.txt)区分了样本、模板、命令行单包和报告。保留公开 v0.9.0 附件。

上一版 [P15.1 和 P15.2 提交 `c7047a7` 的 23 个作业](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52554774042)全部通过。

## 2026-12-29 · P15.1 和 P15.2 复制代表包与双栏定位

- 开发前分别复核 CLI 格式、原件绑定和真实宿主验收。确定只开放完整格，先核对三份原件的字节和顺序，再复算所选代表包。保留外部范围报告未复算的提示。
- [源码版 0.11.0](../vscode-extension/package.json)提供「复制代表包」和「复算并定位」。[MoonBit](../bridges/vscode/engine/range_replay.mbt)生成单元素查询、追踪两侧、复核完整路径并转换停止位置。[宿主](../vscode-extension/src/range.ts)检查报告摘要、规则身份和当前编辑快照。修复了等待报告摘要期间发生硬链接编辑仍可定位的问题。
- [本地验收](compatibility.md#p151-与-p152-代表包复查)覆盖 11 组样例、32 个完整格和 22 个未知格。开发 ZIP 新增 05、10 的[原件、许可和出处](../scripts/package_playgrounds.py)，保留原三套演示。更新[真实截图](range-report.png)。[已见排除](holdout.md#维护排除记录)登记 5 个新增摘要，合计 17 个家族、50 个不同 LF 摘要。固定 M10 的 24 项合成测试通过。公开 v0.9.0 附件未变。

P15 前一版 [RC3 统一提交 `ec404a6` 的 23 个作业](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52549172029)全部通过，第二台评审机器复现相同记录并离线复验，核对 4 个产物后打开了三套演示和四地址评审。

## 2026-12-29 · 线上统一 RC3，复查延迟文件通知

- 三平台七模块和两台评审机器共用 [RC3 安装脚本](../.github/actions/review-tools/install_moonbit.py)，校验三个 SDK 归档和同一份 core。保留 P10 的 Node、Python、依赖及 CLI 版本约束。[兼容性记录](compatibility.md#p15-外部范围比较报告)包含 Linux RC1 失败原因和 RC3 构建复测。
- 修复范围视图在报告创建通知迟到时误报过期的问题。复查始终绑定原摘要，不接受被替换的内容。

## 2026-12-29 · P15 在 VS Code 打开外部范围报告

- [源码版 0.10.0](../vscode-extension/package.json)在盾牌侧栏增加「打开范围比较报告」。[实际截图](range-report.png)展示转发的 UDP 53 收回放行和 54 未知同时成立。筛选保留原格号，左右停止链、行号及步骤分开显示。v0.9.0 公开附件未变。
- [MoonBit](../bridges/vscode/engine/range.mbt)在原始文本上检查 JSON、四轴覆盖、代表包、路径记录、预算、首差与结论。计数使用任意精度整数。[视图](../vscode-extension/src/rangeView.ts)禁用脚本和命令链接，标注外部报告未复算。该入口不执行报告中的命令，不加载规则，不提供源码跳转。
- [交接样例](../vscode-extension/test/fixtures/m18/)的 11 份报告与四包对照逐字节复现。六种规则按三个上游家族登记到[已见排除记录](holdout.md#维护排除记录)。本仓合计 17 个家族、45 个不同的 LF 摘要。固定 M10 下 22 项合成测试通过。
- [本地验收](compatibility.md#p15-外部范围比较报告)通过七模块双后端、36 项公开查询、归档内核证据、P6–P10、P12–P15、VSIX 安装及三套演示。核对开发版 ZIP 的 48 个内部摘要，内外 VSIX 字节相同。

## 2026-12-27 · 接入 Moon-Nftcheck 0.1.0

- [提交 `7aa8bc9`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/commit/7aa8bc95173bd6e963d9383a08d5141113ef16f1)将 Moon-Nftcheck 作为第七个源码模块接入。[三平台验收的 23 个作业](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52080615057)全部通过。已发布的 v0.9.0 扩展保持不变。
- [联合回放](../bridges/nftcheck/)按输入序号保留五元组和重复项。HTTPS 在前链放行后仍可能被后链丢弃。同优先级有多个可能的丢弃位置时，报告保留全部可能性。
- Windows、Ubuntu 和 macOS 上，Wasm 与 JS 各通过 9 项测试。三份规则与四条查询组成的 [12 条手写预期](../bridges/nftcheck/fixtures/expected.txt)在演示、文件和 MoonCap 管道中逐字节复现。切换 SSH 来源范围、端口舍入、接口缺失、REJECT 和传错规则文件均有回归覆盖。这些查询仅用于离线回归，未计入内核实测。
- [M10 初筛](holdout.md#维护排除记录)新增两组已见家族，计入三份 nft 规则、上游单链样例和内存缩网变体。共 14 个家族、40 个不同摘要。20 项离线测试通过，新增批次排除 9 项，独立对照 1 项仍待复核。
- [P10 跨机复验](review.md#交给另一台机器)在第二台 Ubuntu 机器上重建出相同的评审摘要，离线复验通过。接收端下载并核对 VSIX、回放、策略和抓包四份产物的 SHA-256，再用下载的扩展[打开三套演示和重建的评审报告](../scripts/check_artifacts.py)，全部通过。

## 2026-12-27 · 补齐 Moon-Netpol 联合示例的已见规则

- [初筛](holdout.md#维护排除记录)登记 `moon-netpol` 家族和 6 份内联规则。按固定提交逐字节核对，1 份与本仓策略样例重复。现有 12 个家族、35 个不同摘要。
- [回归测试](../scripts/test_screen_holdout.py)核对同源变体、改名副本、先出现的同组变体和无关对照。9 项合成元数据在修复前只排除 1 项，修复后排除 8 项，独立对照仍待复核。没有引入跨仓构建依赖。

## 2026-12-27 · 发布 v0.9.0 和三个 Mooncakes 模块

- [附注标签 `v0.9.0`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.9.0)指向[提交 `7200d2b`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/commit/7200d2b92b3b1226608f5d58fc05ab33ace003b9)。[三平台验收](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52069795186)全部 20 个作业通过，包括在第二台机器上重建评审、离线复验并打开下载的报告。
- 匿名下载完整 ZIP、独立 VSIX 和 [SHA256SUMS.txt](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.9.0/SHA256SUMS.txt) 均返回 HTTP 200。外部清单的 2 项摘要和包内清单的 48 项摘要均通过核验，内外 VSIX 逐字节一致。用下载的扩展复核三套演示、双版预览和四地址评审。
- Mooncakes 已发布 [fwcheck_policy](https://mooncakes.io/docs/Dieci-Faust/fwcheck_policy)、[fwcheck_vscode](https://mooncakes.io/docs/Dieci-Faust/fwcheck_vscode) 和 [fwcheck_consumer](https://mooncakes.io/docs/Dieci-Faust/fwcheck_consumer)，版本均为 0.1.0。[独立下游安装和双后端验证](compatibility.md#mooncakes-下游导入)通过。
- 为 [fwcheck_policy](../bridges/policy/MOONCAKES.md)、[fwcheck_vscode](../bridges/vscode/MOONCAKES.md)、[fwcheck_consumer](../bridges/minimal-consumer/MOONCAKES.md) 分别补充 0.1.0 注册表说明、来源、MIT 许可证和使用示例。扩展与模块独立编号。
- [打包检查](../scripts/check_consumer.py)核对内置规则与文件一致。更新 P10 的两份模块摘要，依赖版本不变。

## 2026-12-27 · 真实内核对照和 P14

- [公开内核对照](kernel/)新增双栈 INPUT、FORWARD 和同名进出接口实测。按原始计数复核，CI 只读取归档记录。审核发现子链无终止命中时漏查必经跳转，已补缺失计数、非法包长和读表失败等反例。
- [外评初筛](holdout.md)补登 IPSet 内存生成规则和 P14 两版规则。P1 不再将裸片段当作完整表。编辑器导出的单查询 `review` 与批量入口共用原始数字检查和推定放行标记，交互式手动查询原已使用批量入口。
- [P14](../bridges/policy/README.md#按网段核对放行变化)在扩展源码版 0.9.0 区分拒绝方式变化和新增或收回放行。审核发现只查代表包会漏掉其他区域被删除的推定放行前提，现核对两侧真实快照中的默认策略及位置。旧报告格式与评审退出码不变，旧 P10 记录使用[原检查程序复验](review.md#复验旧记录)。
- [本地验收记录](compatibility.md#真实内核初筛修复和放行变化)包含双后端、11 组策略报告、安装测试和上游模拟动作。外部留出集尚未封存。

## 2026-12-27 · 公开案例与外部评测初筛

- [公开案例库](../bridges/minimal-consumer/cases/)收录五个开源项目的 10 份规则和 36 条本地查询。按固定提交复核 6 份原始材料和 5 份许可证。MoonBit 双后端和扩展的单文件追踪逐项核对，详见[实测记录](compatibility.md#公开规则与外部初筛)。
- [初筛](holdout.md)复用固定版本的主仓 M10，追加本仓公开规则的家族和摘要排除。两个仓外候选均待独立复核，未对其运行模型或内核。正式留出集仍开放征集。
- [三平台工作流](../.github/workflows/minimal-consumer.yml)在原有模块内加入案例回放、编辑器定位与合成元数据筛选。扩展、公开试用包和 P10 评审格式均未改变。

## 2026-12-26 · 发布 v0.8.0

- [附注标签 `v0.8.0`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.8.0)指向[提交 `9115f1c`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/commit/9115f1ca8ae85cbc165a2bb5f8e573d6b01f59a8)。扩展支持直接比较两版规则、区分推定默认放行和实际命中、按要求查看违反来源。[三平台验收](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52051007457)的 20 个作业全部通过，接收端独立重建评审并离线复验。
- 匿名下载完整 ZIP、独立 VSIX 和 [`SHA256SUMS.txt`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.8.0/SHA256SUMS.txt) 均返回 HTTP 200。两项外部摘要及包内 48 项摘要匹配，整包内外的 VSIX 逐字节一致。用下载的扩展复核四包回放、SSH 范围变化、双栈 66 条记录和本地四地址评审。
- Release 使用同一套本地验收附件。CI 的 MoonBit SDK 不同，VSIX 摘要有差异。下载校验请使用本次 Release 的清单。三套演示与 CI 文件一致，四地址评审和三类来源演示需另行生成。

## 2026-12-26 · P13 按要求解释违反来源

- 扩展开发版 0.8.0。[策略视图](../vscode-extension/src/replay.ts)列出每项要求的新增回归、既有违反和无法归因的网段，另列新版未裁决。单条要求自动展开。点「新版首个反例」或「回归代表包」定位对应的两侧规则。
- [MoonBit 引擎](../bridges/policy/engine/project.mbt)共用同一组地址集合计算 P7 投影、P9 选包和 P10 计数。扩展只在内存中附加归因，原报告格式和退出码不变。旧评审记录使用[原检查程序](review.md#复验旧记录)复验。
- 提交前独立审查发现回放曾将缺少链声明的推定默认放行显示为普通 `ACCEPT`。现与预览共用判断，只标记实际依赖推定默认策略的包。安装包加测两个报告入口和重算摘要后的伪造归因。
- [Windows 实测](compatibility.md#p13-按要求解释违反来源)通过六模块双后端、P6–P10、三类来源样例、Node 24 和 26、隔离安装与旧包兼容复核。三平台工作流加入 P13。公开试用包仍为 v0.6.1。

## 2026-12-26 · P12.1 跨平台兼容性与可靠性

- 扩展开发版 0.7.1。提交前分组复审文件路径、报告校验和宿主安装。修复同一文件有多个路径时误报权限变化、预览校验期间漏掉文件变化、定位到未重载的旧文本、打开编辑器期间报告变化仍可跳转的问题。
- [MoonBit 报告校验](../bridges/vscode/engine/evidence.mbt)拒绝重复字段和数字舍入歧义。旧版演示仍可回放。P10 的检查程序摘要变化，完整复验保留原版本和原目录。
- [三平台 CI](../.github/workflows/minimal-consumer.yml)增加 Windows 和 macOS 安装宿主，保留 Ubuntu 的 Xvfb。安装后核对构建文件，12 组 CLI 对照共用一份结果摘要。
- [Windows 本地验收](compatibility.md#p121-跨平台兼容性与可靠性)通过六模块双后端、P6–P10、Node 24 和 26、隔离安装及解包复验。公开下载仍为 v0.6.1。

### 0.7.2 宿主复测修正

[首次运行](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/52045927579)暴露了 Windows 短路径和 Linux 新目录监听问题。测试入口展开临时目录短名，提前创建监听目录并验证真实通知。单文件导入和双版预览共用文件监听，在目录事件缺失时仍会按文件状态复核。新增外部硬链接写入后无需点击就作废预览的测试。文件事件注册中途失败时释放已建立的监听。

## 2026-12-26 · P12 双版预览与交互复测

- 扩展开发版 0.7.0 新增[比较两版](../vscode-extension/README.md#直接比较两版规则)。[MoonBit](../bridges/vscode/engine/preview.mbt)保留查询顺序、重复项、未裁决原因和 UTF-16 位置。双版预览只读本地规则和查询，支持未保存编辑。已保存报告继续复算验证。
- 复测修复了聚焦结果后筛选打不开、交换后跳到已隐藏记录、无位置时遗留选区等问题。推定默认放行不再被标记为明确权限变化，其他表的解析错误可直接定位。拒绝重复 BOM，单文件追踪按实际端口和裁决筛选。
- [Windows 复测](compatibility.md#p12-双版预览和鼠标复测)通过六模块双后端、P6–P10 验收、34 项 Node 测试、12 组双版 CLI 对照和隔离宿主。已在本地打包并核对 ZIP 与 VSIX。公开下载仍指向 v0.6.1，体验维护 #2 保留独立使用者试用要求。

## 2026-12-26 · 发布 v0.6.1

- [首个 GitHub Release](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.6.1) 对应[已通过三平台验收的提交](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/51982494438)。[首页](../README.md)提供完整 ZIP 和单独 VSIX 的直接下载链接，首次试用只需 ZIP。
- 匿名下载 ZIP、VSIX 和 `SHA256SUMS.txt` 均返回 HTTP 200，内容与本地交付文件逐字节一致。解压后用包内扩展复核四包回放、SSH 范围变化和 66 条双栈记录。

## 2026-12-26 · Playgrounds 首个试用整包 0.6.1

- [整包](../README.md#第一次用先装-vs-code-扩展)沿用扩展版本号。一次下载拿到 VSIX、[上手说明](quickstart.txt)、三套合成演示、许可证和校验清单。保留 Actions 的四个产物名，便于单独更新演示。P9、P10 评审目录不随包分发。
- 本仓和扩展从 Beer-Ware 切换至 [MIT](../LICENSE)。VSIX 直接使用根许可证，保留第三方声明和样例原许可。奶茶邀请移到 README 末行。分析行为和报告格式沿用 0.6.0。
- Windows 本地通过六模块双后端、五项端到端检查、27 项 Node 测试和 VS Code 1.151.1 隔离安装。解压后核对 48 项 SHA-256，使用包内扩展[复核三套演示](../scripts/check_artifacts.py)。篡改报告、夹带额外文件、覆盖已有 ZIP 均被拒绝。

## 2026-12-26 · 更新 Playgrounds 路线图

- 将 [P12 在 VS Code 直接比较两版规则](../ROADMAP.md#p12-在-vs-code-直接比较两版规则)列为下一项。P13 候选聚焦逐项解释违反来源。P11 保留独立复用条件，体验维护 #2 继续收集试用记录。这次只调整规划和交接，扩展仍为 0.6.0。
- 用固定版 CLI 验证[四包样例](../docs/replay.md)和 [SSH 来源缩减](../bridges/policy/)。后者原四条查询全部相同，追加 `192.0.2.128` 后只有第 5 条由第 8 行放行变为第 3 行默认丢弃，反向比较得到相反结果。另测 `DROP → REJECT`、缺接口和重复查询。P6、P7、P10 离线复验分别返回预期的 `0`、`4`、`4`。这些是现有引擎的结果，P12 编辑器交互留待实现后验证。

## 2026-12-26 · 首轮试用与 VS Code 0.6.0

- [体验维护 #2](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/issues/2) 的首轮反馈集中在安装包难找、规则顺序提示像语法报错、关联行相距太远，以及逐条输入 JSON。把[安装步骤](../README.md#第一次用先装-vs-code-扩展)提前，扩展内置可编辑的示例与三条试用查询。
- [侧栏](../vscode-extension/src/panel.ts)展示规则对照、即时搜索和批量裁决。支持从结果带入五元组，按需展开路径。通过 MoonBit 实现[显式条件搜索](../bridges/vscode/engine/search.mbt)和[批量追踪](../bridges/vscode/engine/batch.mbt)，保留原始引擎评级、全部旧报告入口和离线复验。
- Windows 本地六模块双后端、五项端到端检查、27 项 Node 测试及隔离安装验证通过。1800 行样本和四份产物复核见[兼容性记录](compatibility.md#扩展-060-首次使用与长规则文件)。尚需独立使用者复测。

## 2026-12-26 · P10 稳定化

- [评审命令](review.md#可信输入与候选提交)要求文件和 Git 候选显式指定可信基线。无参数保留四地址演示。P7 自定义样例使用 `_build/custom-policy`，与 P10 默认输出分开。
- [验收](../scripts/check_review.py)覆盖缺失或空基线、错用另一份基线复验、同一候选分别检查四地址与管理网，以及仅改变要求源网段的对照。Windows 本地六模块双后端、五项端到端验收、23 项 Node 测试和 VS Code 1.151.1 宿主通过。旧记录与新版差异见[兼容性记录](compatibility.md#p10-基线选择与旧记录)。
- [P11 公共拓展包评估](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/issues/1)与[体验维护](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/issues/2)分别跟踪。

## 2026-12-26 · P10 可复现的变更评审

- P10.1 [MoonBit 统计](../bridges/policy/engine/review.mbt)按要求区分既有违反、新增回归和旧版未知，另计新版未裁决、缺表和推定放行。策略模块两后端各 20 项测试。四地址样例只改要求端口后，新增回归消失，既有违反保留。
- P10.2 [评审命令](review.md)从可信输入重建 P9 包，绑定工具、检查程序、依赖、CLI 和原始输入。候选只提供一份规则。[独立验收](../scripts/check_review.py)覆盖候选提交隔离、工具变动、证据替换、失败分类和外部摘要。Windows 与 WSL 对照中，21 份证据逐字节一致，精确工具版本差异记入[兼容性记录](compatibility.md#p10-跨环境复验和产物下载)。
- P10.3 [P9 的 18 个作业](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/51963992917)通过后，本机能查询四份产物但下载受限。主分支新增两个固定版本的 Ubuntu 作业，交接合成评审摘要，由接收端独立重建，并用[下载的 VSIX 复核演示](../scripts/check_artifacts.py)。本地六模块、五项端到端验收、23 项 Node 测试、VS Code 1.151.1 真实宿主及临时目录中的四份产物复核通过。扩展保留 0.5.0。

## 2026-12-26 · P9 新增回归回放

- P9.1 固定[四地址输入](../bridges/policy/fixtures/four/)和[两版逐地址预期](../scripts/check_policy.py)。保留 P7 的首个反例 `.0`，确认回归仅有 `192.0.2.2/31`。
- P9.2 [MoonBit 选包](../bridges/policy/engine/project.mbt)按原要求索引和 IPv4 数值最小地址关联两侧区域。[独立命令](../scripts/regressions.py)用 P6 回放 `.2`，保留原 P7 清单，支持导入旧包和跨目录复验。两后端各 14 项测试。补充追踪坐标原始数字校验，避免小数被 JavaScript 舍入。
- P9.3 扩展 0.5.0 在同一要求下分别显示新版首个反例和新增回归。Windows 本地通过六个模块、四项端到端验收、23 项 Node 测试和 VS Code 1.151.1 隔离安装验证。[兼容性记录](compatibility.md#p9-新增回归与原代表包)列出实际选区与失败情形。三个平台的编辑器作业增加 [P9 验收](../scripts/check_regressions.py)，继续分发四份产物。

## 2026-12-26 · P8 后的交接与路线图

- [README](../README.md) 按策略验证、双栈抓包和四包回放区分入口。[接手说明](../agent.md) 分开列出模块测试、报告验收与真实宿主前置条件。
- 用[四地址示例](../bridges/policy/README.md#首个反例和新增回归)逐地址核对两版裁决。P7 的生成和离线复验都返回 `4`。首个反例 `.0` 两版均被丢弃，新增回归为 `192.0.2.2/31`。
- [路线图](../ROADMAP.md) 建议先为确认回归的地址提供可复验的双版路径，再评估跨环境评审与公共包。此次只更新文档，P9 尚未实现。

## 2026-12-26 · P8 真实离线格式与双栈分批

- [MoonCap 转换](../bridges/mooncap/)扩展至 Ethernet II、最多两层 VLAN、单节 PCAPNG、IPv6 和 UDP，保留原始 RAW PCAP 演示。两后端各 21 项测试。对不支持、截断或校验失败的记录整份拒绝。
- [生成器](../scripts/replay.py)按族分批，保留原始物理记录号，支持复验时附带抓包逐条比对。主仓和 Mooncakes 版本保持不变。小型 IPv4/TCP 与 P7 仍用 v1。新演示 66 条记录，33 个裁决变化，17 个路径变化，16 个相同。
- 扩展 0.4.0 复算每批并按原序展示。编辑器模块两后端各 19 项、Node 20 项及 Windows VS Code 1.151.1 真实宿主通过。三平台扩展作业新增[抓包验收](../scripts/check_capture.py)，Ubuntu 额外用 dpkt 1.9.8 对照并保存 `moon-fwcheck-capture` 演示包。

## 2026-12-26 · P7 策略验证与反例回放

- P7.1 通过[生成器](../scripts/policy.py)从独立的要求数组运行两次主仓 `verify --mode ranges`，保留报告原件并复用 P6 回放目录。模拟管理网 SSH 来源从 `/24` 缩到 `/25`。原四包均相同，新版范围验证仍找到 1 项违反。
- P7.2 [MoonBit 策略模块](../bridges/policy/)用 IPSet 检查分区覆盖，计算原先符合、新版违反的来源，保留未知原因和推定的默认策略。反例 `192.0.2.128` 在第 8 行分歧。Wasm 和 JS 各 11 项测试，独立对照逐版核对三组各 256 个地址。
- P7.3 扩展 0.3.0 支持打开 `policy.json`，复核代表包和双侧路径。15 项 Node 测试及 Windows VS Code 1.151.1 隔离安装验收通过。CI 增至 6 个模块 × 3 个平台，三个编辑器作业覆盖 P6/P7，Ubuntu 另存 `moon-fwcheck-policy`。
- 初次从干净副本打包时，单独执行 `moon tree --json` 只解析模块版本，未安装第二个引擎的源码。补充 JS 包级依赖解析后，以同一工具链从空目录重建，VSIX 和两个演示包逐字节一致。

## 2026-12-26 · P6 端到端回放

- [一条命令](replay.md)从 P3 的合成或用户提供的经典 PCAP 生成查询，经主仓 v0.3.0 CLI 比较、P4 汇流校验和 P5 引擎复算，写入可移动报告包。演示有 2 个裁决变化、1 个路径变化和 1 个相同。IPSet 继续单独处理地址清单。
- VS Code 扩展 0.2.0 增加双版回放视图。第 4 包在第 6 行分歧，旧版第 6 行放行，新版跳过两条规则后第 8 行放行。文件摘要、编辑器内容和报告复算共同防止错误跳转。保留首次分歧位于停止位置或没有源码位置的情况。
- Windows 干净副本重建的示例包逐字节一致。编辑器模块两个后端各 17 项测试，Node 11 项，VS Code 1.151.1 隔离安装后验证双栏选区和过期拒绝。三平台 `vscode` 作业增加回放验收，Ubuntu 额外保存合成演示和 VSIX。

## 2026-12-26 · P5 VS Code

- 新增 [MoonBit 坐标转换与分析入口](../bridges/vscode/)和 [VS Code 扩展](../vscode-extension/)。主仓根包和 `cmd/web` 均来自 `Dieci-Faust/moon_fwcheck@0.3.0`。提供自动诊断、关联规则和可跳转的离线追踪，使用编辑器文档 URI 与版本防止过时结果误定位。
- [坐标复测](compatibility.md#p5-编辑器坐标与宿主)覆盖非 BMP 字符、组合字符、制表符、BOM、CRLF、空选区与越界拒绝。两后端各 12 项测试，另有 4 项 Node 测试。通过 v0.3.0 CLI 与 Python UTF-16 编码独立核对原始报告和选区。
- Windows 干净副本的 P1–P5 全部通过，同一工具链下重建 VSIX 字节一致。首次宿主试验发现打开文件时检查未自动启动，补充显式语言激活事件后，Windows VS Code 1.151.1 隔离安装验收通过。CI 扩为 5 个实验 × 3 个平台，Ubuntu 的 P5 另跑真实宿主并保存 VSIX。

## 2026-12-26 · P4 SARIF 汇流

- 新增[独立模块](../bridges/sarif/)，用 MoonBit 原生 `Json` 按序合并完整 run。`bobzhang/jsonschema@0.1.7` 使用[内嵌 OASIS Schema](../bridges/sarif/schema/NOTICE.md) 校验输入和输出。`cmd/merge --verify` 逐字段核对候选与原件，能发现通过结构校验的路径缺失。
- 主仓 v0.3.0 双版比较与静态分析合计 3 个 run、14 条结果。保留 8 条追踪、4 处关联位置和重复诊断。第 4 个包的旧路径为第 6 行，新路径为第 6、7、8 行。Microsoft `sarif-tools 3.0.5` 对照保留全部 run，新增的 `conversion` 只在临时目录处理。
- Windows 干净副本上 P1–P4 均通过，P4 的 Wasm、JS 各通过 11 项测试，演示输出逐字节一致。另测 CLI 的 16 MiB 单份、32 MiB 整批与候选边界，超出 1 字节均被拒绝。P3 与 P4 共用[固定 CLI 校验](../scripts/fwcheck_cli.py)。CI 扩为 4 个实验 × 3 个平台，Ubuntu 的 P4 额外做外部对照。下一项为 P5。

## 2026-12-26 · P2 和 P3

- P2 接入 `tc-adventureking/ipset@0.3.4`，以 `cmd/compact` 处理独立的双栈地址清单。示例按族归并，共从 12 项变为 6 项。40 个查询裁决与独立模型一致，追踪从 224 步降至 126 步。诊断与路径会变化，另有跨越拒绝规则的反例。保留主仓的原始分析，未测量性能增益。
- P3 接入 `usagi-star/mooncap@0.1.0`，以 `cmd/queries` 转换离线数据。内存合成 PCAP 与主仓独立四包样例回放结果逐字节一致。固定 CLI 的 SHA-256 为 `9cfbe970609c2362a595ebc93d067b6dc6517fbc13ffdf7d51ca3dcc912423c4`。
- Windows 本地干净副本使用 `moonc v1.0.0-rc1`，P1、P2、P3 分别通过 Wasm、JS 各 5、6、7 项测试。两个 Wasm 命令另通过 21 和 5 组标准输入检查。CI 按模块和操作系统独立运行。下一项为 P4。

## 2026-12-26 · P0 和 P1

- 从远端 `6b82e4f` 起步，保留原有 Beer-Ware 许可证。建立独立模块约定、生成文件忽略规则、[接手说明](../agent.md)与[三平台 CI](../.github/workflows/minimal-consumer.yml)。
- P1 使用合成的六行规则，调用已发布的根包，输出可定位的 SARIF。验收同时核对注册表来源、实际导入、MoonBit 测试及 Wasm 和 JS 发布构建的标准输出。
- Windows 全新注册表和空缓存下安装成功。发布包 `0.3.0.zip` 的 SHA-256 与 Mooncakes 索引一致，为 `9d807a025812f66b75967e858ed1f368bd8f87aa976adfdc076ed88ed1de93d7`。
- Windows 的 `moonc v1.0.0-rc1`、`rc3` 与 WSL Ubuntu 24.04 的 `rc3` 均通过 Wasm 和 JS 各 5 项测试，两端报告逐字节一致。WSL 在线刷新索引超时，复测用了从 Windows 核验后复制的注册表条目及发布包。
- [报告兼容性对照](compatibility.md)选定 Microsoft `sarif-tools 3.0.5`，作为独立可选检查。P1 无需安装它。下一个计划是 P2 双栈 IPSet 实验。
