# P5 · VS Code 能否选中正确的规则？

打开 [unicode.v6](fixtures/unicode.v6)，第 3 行的注释和错误端口各有一个 🌙。期望 `PARSE006` 选中 `BAD🌙`，左端不多选空格，右端不切开表情。打开 [https.v4](fixtures/https.v4)，第 5 行的 `FW001` 应关联到第 4 行先放行的规则。默认查询在第 4 行放行，展开路径可以定位被跳过的第 3 行。

## 安装和试用

1. [下载完整试用包 v0.12.0（ZIP）](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.12.0/Moon-Fwcheck-Playgrounds-0.12.0.zip)并全部解压。整包保留三套回放演示，另附[两组 M18 范围比较示例和查询模板](#p15-只读范围报告)及[四份 M19 报告](#紧凑格式与固定连接状态)。已有演示或自己的报告时，也可以[只下载新版 VSIX](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.12.0/Moon-Fwcheck-0.12.0.vsix)。
2. 在 VS Code 桌面版 1.96 或更新版本打开「扩展」视图，点右上角 `…`，选择「从 VSIX 安装」，选中解压后的 `moon-fwcheck.vsix` 或单独下载的 `Moon-Fwcheck-0.12.0.vsix`。如果提示重新加载窗口，点它。
3. 点左侧盾牌 →「打开示例」。悬停在第 4 或第 5 行对照两条规则，点击侧栏行号来回定位。搜 `192.0.2.10 443` 可找到两条关联规则，点「试用数据」可直接追踪。更多操作见[扩展使用说明](../../vscode-extension/README.md)。

安装包内含分析器，运行时无需额外工具。安装包仅用于实验，未发布到 Marketplace。要在 MoonBit 中调用追踪和预览接口，见 [fwcheck_vscode 0.1.0](https://mooncakes.io/docs/Dieci-Faust/fwcheck_vscode) 和[调用示例](MOONCAKES.md)。

要看[三套演示](../../README.md#选一个演示)，点盾牌侧栏「打开回放报告」，选择 `moon-fwcheck-replay/replay.json` 对照两版规则的首次分歧和停止位置，选择 `moon-fwcheck-policy/policy.json` 核对[范围要求与反例](../policy/)，或选择 `moon-fwcheck-capture/capture.json` 按[原始记录号](../../docs/replay.md#p8-双栈演示)查看 IPv4、IPv6 与 TCP、UDP 混合回放。

需要回滚时，从 [v0.11.1 发布页](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.11.1)下载 `Moon-Fwcheck-0.11.1.vsix`，按第 2 步安装。旧版仍能打开三套回放演示和两组 M18 样例，不支持紧凑报告或带 `ctstate` 的报告。

扩展 0.5.0 起支持[新增回归回放](../policy/README.md#首个反例和新增回归)。本地执行 `python scripts/regressions.py` 后打开 `_build/regressions/regressions.json`，可分别定位原来就被丢弃的 `.0` 和因本次改动被丢弃的 `.2`。同目录的 `policy.json` 保留原有读取方式。

0.6.0 新增[规则搜索](engine/search.mbt)和[批量追踪](engine/batch.mbt)。前者从已解析规则及词法单元读取明确写出的条件，按原行号返回。后者在同一份规则上追踪单个 JSON 对象或至多 64 项的数组，沿用单包的地址族、入口和坐标约定。单个查询最多 10,000 步，超限时保留未裁决，整批超过 30,000 步请分批提交。

## P12 直接比较两版规则

在盾牌侧栏点「比较两版」。在空窗口和已有工程里均可按[操作说明](../../vscode-extension/README.md#直接比较两版规则)依次选择旧版、新版、查询 JSON，也可复用当前已导入的查询。没有整包时，下面的样例可直接使用仓库中的文件。

| 两份规则（依次选 `before.v4`、`after.v4`） | 查询文件与操作 | 预期结果 |
| --- | --- | --- |
| [四包规则](../mooncap/fixtures/) | 选择[四条查询](../mooncap/fixtures/packets.json)，筛选「仅路径变化」 | 2 条裁决变化、1 条仅路径变化、1 条相同。`#4` 在两侧第 6 行首次分歧，分别停在第 6、8 行 |
| [SSH 来源缩减](../policy/fixtures/) | 沿用上面的四条查询 | 四条全相同。预览仅覆盖本批查询，[范围验证](../policy/)仍发现 `192.0.2.128/25` 违反放行要求 |
| 同一对 SSH 规则 | 用四条查询的副本，追加第 4 项的副本，只将新项的 `src` 改为 `192.0.2.128` | 筛选「收回放行」看到 `#5` 从第 8 行放行变为第 3 行默认丢弃。点「交换旧版和新版」，筛选「新增放行」可见反向变化 |

[MoonBit 预览入口](engine/preview.mbt)接收两份同族本地规则（均为 `.v4` 或均为 `.v6`），以及单个五元组对象或 1–64 项数组。仅支持同族 `tcp`、`udp`，固定 `filter/INPUT`。原始 JSON 在转为数组前检查重复键和端口数字。多传接口、链名等字段会按项号报错，不截取部分结果。规则需要接口而查询未提供时，保留未裁决原因。双侧合计最多 30,000 步。

- **放行依据**　[批量追踪](engine/batch.mbt)、预览和回放仅在查询实际用到裸片段的推定默认 `ACCEPT` 时标记 `implicitDefaultAccept`。片段中的参考行用于定位，不能据此认定该行放行了查询。预览保留 CLI 的四类统计，另可筛选「含推定放行」。这类查询不计入「新增放行」或「收回放行」。明确匹配的规则和显式链默认策略照常判断。
- **文件诊断**　预览分别保留两侧的解析错误。即使 `filter/INPUT` 的查询结果全部相同，其他表的解析错误也会显示在列表上方，筛选后仍可点击定位。所选表本身不完整时，查询保留未裁决原因。

预览和[报告回放](engine/replay.mbt)共用主仓 `cmd/web` 比较和 UTF-16 坐标换算。预览只在内存中计算，[扩展](../../vscode-extension/src/preview.ts)标记未保存的输入，按原序号筛选。编辑任一输入会使原结果和跳转失效，点「用当前内容重新比较」即可刷新。筛选和跳转前也会核对三份文件的磁盘摘要与编辑器内容。原有「打开回放报告」仍要求完整报告包并复算证据。

## P13 逐项查看违反来源

用「打开回放报告」选择 `policy.json` 或 `regressions.json`。在[三类来源演示](../policy/README.md#同一项要求的三类来源)里，点「新版首个反例」核对两版都违反的地址，再点「回归代表包」定位新受影响的地址。旧版因缺少接口信息而未裁决的部分单列为「无法归因」。单独打开 `policy.json` 只提供第一条代表包路径。两种入口都复算归因，完整范围复验仍需对应脚本的 `--verify`。

## P14 查看放行变化

扩展从 0.9.0 起在两个报告入口中列出新增放行、收回放行和拒绝方式变化。用[两地址对照](../policy/README.md#按网段核对放行变化)核对精确 DROP 和 NO_ACCEPT。两侧默认裁决和推定放行标记按规则快照复核。未裁决和推定默认放行的区间不计为确认的变化。

## P15 只读范围报告

[安装 v0.12.0](#安装和试用)后，点盾牌侧栏「打开范围比较报告」，从整包的 `moon-fwcheck-range` 里选一份 `report.json`。查看或定位示例无需另装命令行工具。Mooncakes 0.1.0 尚无此功能。

| 示例 | 试一试 |
| --- | --- |
| `05-budget-7/report.json` | 展开格 1，点「复算并定位」，依次选同目录的 `before.v6` 和 `after.v6`。UDP 53 从第 7 行放行变为第 4 行默认丢弃。格 2 的 UDP 54 因总预算耗尽仍未知。[查看截图](../../README.md#打开范围比较报告) |
| `10-ssh/report.json` | 用同目录的 `before.v4`、`after.v4` 和 `packets.json` 先做「比较两版」，四条查询都相同。再打开范围比较报告，256 个来源中仅 `192.0.2.10` 保留 SSH 放行 |

要生成自己的报告，按[上手说明](../../docs/quickstart.txt)用支持 M18 的 CLI 执行 `compare-range`。两份查询模板是 `templates/05-budget-7.json` 和 `templates/10-ssh.json`，请修改副本。更多 [M18 示例](../../vscode-extension/test/fixtures/m18/)可在仓库中查看。

从「比较两版」转到范围报告时，文件选择器优先打开当前查询的目录。预览不自动读取附近的报告，也不推断两者共用规则。界面列出完整格的具体代表包、复制用途和停止行。未知格只显示原因和对应建议。若已用满 50000 步或 256 格，可缩小范围后再生成。

- [读取器](../../vscode-extension/src/bundle.ts)只打开所选本地文件，限制为 16 MiB。后台线程把原始 JSON 文本交给 [MoonBit](engine/range.mbt) 的 `range_report`，JS 导出名为 `rangeReport`。失败返回带 `error` 的 JSON，策略输入诊断单独返回 `inputError`。完整报告返回 `counts` 和原序 `cells`，计数为十进制字符串。
- 按四组闭区间确认每格在域内、两两不重叠、体积之和等于整个域。用 `BigInt` 相乘，完整双栈范围无需展开地址。[追踪检查](engine/range_trace.mbt)核对代表包、接口、调用与返回、停止位置和动作。[视图](../../vscode-extension/src/rangeView.ts)并列原始两侧证据，显示实际停止链。单份报告无法证明规则对整格成立。
- [宿主](../../vscode-extension/src/range.ts)绑定所选报告。文件变化或同一文件的其他路径有未保存编辑时，旧视图失效。命令链接始终禁用，只有未指定连接状态且存在完整格时才启用带随机 nonce 的固定脚本。按钮只传动作和原格号。所有文件路径均来自报告以外的显式选择。
- [代表包](engine/range_replay.mbt)的 `rangePacket(text, index)` 返回含 `family` 和 `packets` 的 JSON 字符串。剪贴板只写入单元素 `packets` 数组。入口和网卡使用报告模型，单包预算取 `maxSteps`。CLI 另传 `--family`。未知格与含 `ctstate` 的报告均不允许复制或定位。
- `rangeReplay(text, index, before, after)` 复算指定包的两侧完整追踪，逐项相同才返回 `left` 和 `right` 的 UTF-16 停止位置。每侧至多 256 KiB，须有单张完整 `*filter` 表及显式入口。引擎只检查这一包，宿主另行核对原件、文件身份和当前编辑快照。

### 紧凑格式与固定连接状态

[安装扩展 0.12.0](#安装和试用)后，点「打开范围比较报告」，选择整包 `moon-fwcheck-range/m19` 中的四份报告逐一对照。内置引擎和自动对照用的 CLI 仍固定为 Moon-Fwcheck v0.3.0。

- [v0.3.7 预发布版的紧凑格式](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.7/benchmarks/compact/README.md)由 `compare-range --format compact-json` 生成。读取器按 `fwcheck-range-steps-v1` 校验两侧步骤表和引用，再核对路径、预算及结论。未指定连接状态时，完整格与普通报告一样支持复制和定位。
- [M19 源码](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/22f268a1a9c86242fde2bf9df34ba166f8835980/docs/m19.md)在普通和紧凑报告中都支持固定 `ctstate`。v0.3.7 尚无此参数。模型与两侧完整追踪的代表包须同时省略状态，或一致指定 `NEW`、`ESTABLISHED`、`RELATED` 之一。带状态时只能查看报告，`compare` 与内置引擎无法按该状态复算。请保留这个条件，按[上游回放步骤](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/22f268a1a9c86242fde2bf9df34ba166f8835980/docs/m19.md#回放差异)用生成报告的 CLI 分别对两份原始规则运行 `trace --ctstate`。

| [M19 样例](../../vscode-extension/test/fixtures/m19/) | 核对结果 |
| --- | --- |
| [related.json](../../vscode-extension/test/fixtures/m19/related.json) 和 [related-compact.json](../../vscode-extension/test/fixtures/m19/related-compact.json) | 固定 `RELATED`，TCP 80–81 共两个组合。代表包取端口 80，旧版第 5 行放行，新版返回入口链后按第 2 行默认丢弃。复查时两侧均传 `--ctstate RELATED` |
| [missing.json](../../vscode-extension/test/fixtures/m19/missing.json) | 缺少状态，两侧第 5 行提示需提供 `ctstate`。尚未开始追踪，结果未知 |
| [budget.json](../../vscode-extension/test/fixtures/m19/budget.json) | 已指定 `RELATED`，但合计 5 步预算不足以完成右侧追踪，结果仍未知 |

### 生成和核对绑定摘要

报告中没有规则原文的摘要。生成方保留同一次 `compare-range` 使用的报告和两份规则，在本仓运行以下命令，将输出的一行摘要通过独立可信渠道交给接收方。

```sh
python scripts/range_binding.py report.json before.v6 after.v6
```

[生成脚本](../../scripts/range_binding.py)依次计算三份文件原始字节的 SHA-256，保留 BOM 与换行。将标识 `moon-fwcheck-range/v1`、报告摘要、左侧摘要、右侧摘要写成四行 ASCII，每行以 LF 结束，摘要用小写十六进制，再对这四行计算 SHA-256。脚本只初筛输入并生成摘要，不验证报告语义或签发来源证明。

接收方点「复算并定位」，先输入从生成方独立取得的摘要，再依次选两份已保存的规则。勿从待核对副本或随附的清单自行取得预期值。[内置样例](../../vscode-extension/src/rangeTrust.ts)严格绑定同一份报告和有序的两份规则，无需输入摘要。改动任意一份原件都需重新核对。紧凑报告须绑定所选文件的原始字节，展开后的副本不能沿用原摘要。缺少可信摘要时仍可阅读、筛选和复制未指定状态的完整格代表包。

## 在仓库根目录构建

需要 MoonBit 1.0.0-rc3、Python 3.10+、Node.js 24.5+ 和 npm。首次使用需能访问 Mooncakes、npm 和主仓发布附件。可用 `--cli PATH_TO_MAIN_WASM` 复用已有 v0.3.0 附件。

```sh
moon -C bridges/vscode update
python scripts/check_consumer.py vscode
```

[验收脚本](../../scripts/check_vscode.py)会在 `vscode-extension/` 中运行 `npm ci --ignore-scripts`，根据锁文件重建开发依赖。输出为 `vscode-extension/_build/moon-fwcheck.vsix`。脚本核对 VSIX 文件清单与内容，并用 v0.3.0 CLI 独立生成单版和双版报告，再用 Python 的 UTF-16 编码计算期望位置。预览逐项对照摘要、路径、首次分歧和停止位置，另核对放行方向。Node 测试覆盖原文切片、两种地址族、重复查询、64 与 65 项边界、未裁决路径和回放文件校验。

只看 MoonBit 演示可执行 `moon -C bridges/vscode run . --target wasm` 或将后端换为 `js`。两者均调用相同的[分析入口](engine/review.mbt)。

**真实宿主验收**　构建后执行以下命令，先生成四份合成报告，再启动测试。

```sh
python scripts/check_replay.py
python scripts/check_policy.py
python scripts/check_capture.py
python scripts/check_regressions.py --vsix vscode-extension/_build/moon-fwcheck.vsix
npm --prefix vscode-extension run test:host
```

`--vsix` 仅传入刚构建的可信安装包。脚本从包内加载引擎，分别用 `policy.json` 和 `regressions.json` 打开 11 组报告，验证归因、放行变化和回放，拒绝伪造字段或删去推定放行前提后重算摘要的副本。接收网络产物时另用独立提供的 SHA-256 [验收](../../scripts/check_artifacts.py)。

上述检查通过后，在仓库根目录运行 `python scripts/package_playgrounds.py`。生成的 `_build/Moon-Fwcheck-Playgrounds-0.12.0.zip` 内含安装包、[上手说明](../../docs/quickstart.txt)、许可证、三套合成演示、两组 M18 样例、四份 M19 报告及 `SHA256SUMS`。`moon-fwcheck-range/templates` 中两份范围查询分别取自 05、10 的 `query.json`，用于命令行 `compare-range`。打包时只收录指定文件，保留已有同名 ZIP。新增回归和完整评审目录留在本地。

Linux 无桌面环境时在 npm 命令前加 `xvfb-run -a`。默认下载固定版 VS Code 1.151.1，也可将 `VSCODE_EXECUTABLE_PATH` 设为已有的 VS Code 可执行文件（Windows 为 `Code.exe`）。[测试程序](../../vscode-extension/test/run.cjs)用临时配置和独立扩展目录安装 VSIX，在空窗口和已有工程里分别启动[真实宿主测试](../../vscode-extension/test/host.cjs)。预览测试只给两份规则和查询，核对筛选、原编号、双侧实际选区、交换方向、未保存修改和过期跳转。另测诊断、跨批第 2 与第 66 条、两类策略证据和过期报告拒绝行为。不会安装到个人配置。

[三平台工作流](../../.github/workflows/minimal-consumer.yml)在 Windows、Ubuntu 和 macOS 分别安装本次打包的 VSIX，逐文件核对安装内容。测试按所在卷实际行为检查大小写，还覆盖硬链接、目录别名、外部替换和刷新。12 组预览先与固定 CLI 对照，再核对各平台共用的[结果摘要](../../scripts/check_vscode.py)。

## 坐标约定

| 输入或输出 | 行 | 列与长度 |
| --- | --- | --- |
| 主仓 `span` | 从 1 开始 | `column` 从 1 开始，`length` 按 Unicode 码点计数 |
| 扩展 `range` | 从 0 开始 | `start`、`end` 是行内 UTF-16 码元偏移，左闭右开 |

[坐标模块](coordinates/coordinates.mbt)按原始缓冲区分行，分别查起点 `column − 1` 与终点 `column − 1 + length`。例如 [unicode.v6](fixtures/unicode.v6) 的原始位置为 `(3, 70, 4)`，编辑器选区为第 `2` 行 `[70, 75)`。前一个 🌙 影响起点，第二个 🌙 还会影响长度。

- CRLF 计一次换行，制表符计一个码元。保留组合字符、零宽连接符和引号，不按视觉宽度或字素簇计算。主仓 `cmd/web` 拒绝单独的 CR。
- [读取预览输入](../../vscode-extension/src/input.ts)时保留原始 UTF-8 BOM 供 MoonBit 处理，拒绝重复 BOM。若 VS Code 解码时已移除一个 BOM，跳转时仅在第一行扣除相应偏移。
- 主位置、关联位置、每个追踪步骤和停止位置分别映射。保留原始 `span` 便于核对。合法的空选区不会扩大，越界会拒绝整份结果。没有停止位置时不创建跳转。
- [扩展](../../vscode-extension/src/extension.ts)用原文档 URI 和版本绑定结果。打开、编辑后自动检查，旧标记随修改清除。文档关闭或版本变化时丢弃过时结果，切换编辑器后取消旧追踪的跳转。

## 依赖边界

本模块只从 Mooncakes 引入 `Dieci-Faust/moon_fwcheck@0.3.0`，使用根包的 `SourceSpan` 和公开的 [cmd/web.run](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/cmd/web/pkg.generated.mbti)。主仓负责规则解析、分析、单包追踪和输入限制。下游 MoonBit 负责请求与坐标转换，TypeScript 负责文档生命周期和交互。扩展还单独打包 [P7 的策略引擎](../policy/engine/)，两模块不相互导入。安装包附本仓、主仓、MoonBit core、IPSet 与相关参考材料的许可声明。
