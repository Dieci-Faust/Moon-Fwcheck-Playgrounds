# P5 · VS Code 能否选中正确的规则？

打开 [unicode.v6](fixtures/unicode.v6)，第 3 行的注释和错误端口各有一个 🌙。期望 `PARSE006` 选中 `BAD🌙`，左端不多选空格，右端不切开表情。打开 [https.v4](fixtures/https.v4)，第 5 行的 `FW001` 应关联到第 4 行先放行的规则。默认查询在第 4 行放行，展开路径可以定位被跳过的第 3 行。

## 安装和试用

1. 在 [GitHub Releases](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases) 选择 v0.13.0。按同版 `SHA256SUMS.txt` 核对[完整试用包（ZIP）](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.13.0/Moon-Fwcheck-Playgrounds-0.13.0.zip)后全部解压。包内有三套回放演示、[五组 M18 样例和查询模板](#p15-只读范围报告)、[四份 M19 报告及核对材料](#紧凑格式与固定连接状态)。已有报告时可[只下载 VSIX](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.13.0/Moon-Fwcheck-0.13.0.vsix)。
2. 在 VS Code 桌面版 1.96 或更新版本打开「扩展」视图，点右上角 `…`，选择「从 VSIX 安装」，选中解压后的 `moon-fwcheck.vsix` 或单独下载的 `Moon-Fwcheck-0.13.0.vsix`。如果提示重新加载窗口，点它。
3. 点左侧盾牌 →「打开示例」。悬停在第 4 或第 5 行对照两条规则，点击侧栏行号来回定位。搜 `192.0.2.10 443` 可找到两条关联规则，点「试用数据」可直接追踪。更多操作见[扩展使用说明](../../vscode-extension/README.md)。

常规检查、样本预览和报告复核使用内置引擎。可选的[直接比较范围](../../vscode-extension/README.md#直接比较范围)仅限受信任的 Windows 本机窗口，另需指定摘要的 `moonrun.exe` 和 `main.wasm`。扩展通过 GitHub 分发，无需 Marketplace。MoonBit 项目可单独[安装并调用 fwcheck_vscode 0.2.0](MOONCAKES.md)。

要看[三套演示](../../README.md#选一个演示)，点盾牌侧栏「打开回放报告」，选择 `moon-fwcheck-replay/replay.json` 对照两版规则的首次分歧和停止位置，选择 `moon-fwcheck-policy/policy.json` 核对[范围要求与反例](../policy/)，或选择 `moon-fwcheck-capture/capture.json` 按[原始记录号](../../docs/replay.md#p8-双栈演示)查看 IPv4、IPv6 与 TCP、UDP 混合回放。

若 v0.13.0 尚不可用或需回滚，可从 [v0.12.0 发布页](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.12.0)取得 `Moon-Fwcheck-0.12.0.vsix`，按第 2 步安装。该版可看普通、紧凑和固定状态报告，不含矩阵选包、交接和直接比较范围。更早的 [v0.11.1](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.11.1) 仅支持不带状态的普通范围报告。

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

[安装 v0.13.0](#安装和试用)后，点盾牌侧栏「打开范围比较报告」，从整包的 `moon-fwcheck-range` 里选一份 `report.json`。查看或定位示例无需另装命令行工具。`fwcheck_vscode` 从 0.2.0 起提供范围报告接口。

| 示例 | 试一试 |
| --- | --- |
| `05-budget-7/report.json` | 展开格 1，点「复算代表包并定位」，依次选同目录的 `before.v6` 和 `after.v6`。UDP 53 从第 7 行放行变为第 4 行默认丢弃。格 2 的 UDP 54 因总预算耗尽仍未知。[查看截图](../../README.md#打开范围比较报告) |
| `10-ssh/report.json` | 用同目录的 `before.v4`、`after.v4` 和 `packets.json` 先做「比较两版」，四条查询都相同。再打开范围比较报告，256 个来源中仅 `192.0.2.10` 保留 SSH 放行 |

要生成自己的报告，按[上手说明](../../docs/quickstart.txt)用支持 M18 的 CLI 执行 `compare-range`。`templates/` 下有 05、07、08、09、10 五份同名 JSON，请修改副本。更多 [M18 示例](../../vscode-extension/test/fixtures/m18/)可在仓库中查看。

从「比较两版」转到范围报告时，文件选择器优先打开当前查询的目录。预览不自动读取附近的报告，也不推断两者共用规则。界面列出完整格的具体代表包、复制用途和停止行。未知格只显示原因和对应建议。若已用满 50000 步或 256 格，可缩小范围后再生成。

- [读取器](../../vscode-extension/src/bundle.ts)只打开所选本地文件，限制为 16 MiB。后台线程把原始 JSON 文本交给 [MoonBit](engine/range.mbt) 的 `range_report`，JS 导出名为 `rangeReport`。失败返回带 `error` 的 JSON，策略输入诊断单独返回 `inputError`。完整报告返回 `counts` 和原序 `cells`，计数为十进制字符串。
- 按四组闭区间确认每格在域内、两两不重叠、体积之和等于整个域。用 `BigInt` 相乘，完整双栈范围无需展开地址。[追踪检查](engine/range_trace.mbt)核对代表包、接口、调用与返回、停止位置和动作。[视图](../../vscode-extension/src/rangeView.ts)并列原始两侧证据，显示实际停止链。单份报告无法证明规则对整格成立。
- [宿主](../../vscode-extension/src/range.ts)绑定所选报告。文件变化或同一文件的其他路径有未保存编辑时，旧视图失效。命令链接始终禁用，只有未指定连接状态且存在完整格时才启用带随机 nonce 的固定脚本。按钮只传动作和原格号。所有文件路径均来自报告以外的显式选择。
- [代表包](engine/range_replay.mbt)的 `rangePacket(text, index)` 返回含 `family` 和 `packets` 的 JSON 字符串。剪贴板只写入单元素 `packets` 数组。入口和网卡使用报告模型，单包预算取 `maxSteps`。CLI 另传 `--family`。未知格与含 `ctstate` 的报告均不允许复制或定位。
- `rangeReplay(text, index, before, after)` 复算指定包的两侧完整追踪，逐项相同才返回 `left` 和 `right` 的 UTF-16 停止位置。每侧至多 256 KiB，须有单张完整 `*filter` 表及显式入口。引擎只检查这一包，宿主另行核对原件、文件身份和当前编辑快照。

### 紧凑格式与固定连接状态

[安装扩展 0.13.0](#安装和试用)后，点「打开范围比较报告」，选择整包 `moon-fwcheck-range/m19` 中的四份报告逐一对照。内置引擎使用 Moon-Fwcheck 0.5.0，预览和坐标对照仍用 v0.3.0 CLI。

- [v0.3.7 预发布版的紧凑格式](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.7/benchmarks/compact/README.md)由 `compare-range --format compact-json` 生成。读取器按 `fwcheck-range-steps-v1` 校验两侧步骤表和引用，再核对路径、预算及结论。未指定连接状态时，完整格与普通报告一样支持复制和定位。
- [M19 源码](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/22f268a1a9c86242fde2bf9df34ba166f8835980/docs/m19.md)在普通和紧凑报告中都支持固定 `ctstate`。v0.3.7 尚无此参数。模型与两侧完整追踪的代表包须同时省略状态，或一致指定 `NEW`、`ESTABLISHED`、`RELATED` 之一。带状态时只能查看报告，`compare` 与内置引擎无法按该状态复算。请保留这个条件，按[上游回放步骤](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/22f268a1a9c86242fde2bf9df34ba166f8835980/docs/m19.md#回放差异)用生成报告的 CLI 分别对两份原始规则运行 `trace --ctstate`。

| [M19 样例](../../vscode-extension/test/fixtures/m19/) | 核对结果 |
| --- | --- |
| [related.json](../../vscode-extension/test/fixtures/m19/related.json) 和 [related-compact.json](../../vscode-extension/test/fixtures/m19/related-compact.json) | 固定 `RELATED`，TCP 80–81 共两个组合。代表包取端口 80，旧版第 5 行放行，新版返回入口链后按第 2 行默认丢弃。复查时两侧均传 `--ctstate RELATED` |
| [missing.json](../../vscode-extension/test/fixtures/m19/missing.json) | 缺少状态，两侧第 5 行提示需提供 `ctstate`。尚未开始追踪，结果未知 |
| [budget.json](../../vscode-extension/test/fixtures/m19/budget.json) | 已指定 `RELATED`，但合计 5 步预算不足以完成右侧追踪，结果仍未知 |

**可选的离线核对**　v0.13.0 整包和源码在四份报告旁附带[三份 UFW 原件和核对脚本](../../vscode-extension/test/fixtures/m19/README.md#离线核对)。用显式指定的可信 Wasm 和独立 SHA-256 复算。该脚本独立于扩展运行。

### 生成和核对绑定摘要

报告中没有规则原文的摘要。生成方保留同一次 `compare-range` 使用的报告和两份规则，在本仓运行以下命令，将输出的一行摘要通过独立可信渠道交给接收方。

```sh
python scripts/range_binding.py report.json before.v6 after.v6
```

[生成脚本](../../scripts/range_binding.py)依次计算三份文件原始字节的 SHA-256，保留 BOM 与换行。将标识 `moon-fwcheck-range/v1`、报告摘要、左侧摘要、右侧摘要写成四行 ASCII，每行以 LF 结束，摘要用小写十六进制，再对这四行计算 SHA-256。脚本只初筛输入并生成摘要，不验证报告语义或签发来源证明。

接收方点「复算并定位」，先输入从生成方独立取得的摘要，再依次选两份已保存的规则。勿从待核对副本或随附的清单自行取得预期值。[内置样例](../../vscode-extension/src/rangeTrust.ts)严格绑定同一份报告和有序的两份规则，无需输入摘要。改动任意一份原件都需重新核对。紧凑报告须绑定所选文件的原始字节，展开后的副本不能沿用原摘要。缺少可信摘要时仍可阅读、筛选和复制未指定状态的完整格代表包。

## P16 按方向核对范围报告

在扩展 0.13.0 的盾牌侧栏点「打开范围比较报告」，从整包 `moon-fwcheck-range` 或[源码样例](../../vscode-extension/test/fixtures/m18/)下选择单份 `report.json`。三份报告都固定 `filter/INPUT`、入接口 `eth1`、IPv4 TCP、目的地址 `198.51.100.20` 和源端口 42000。

| 目录 | 新增 / 收回 / 未变 / 未知 | 证据 |
| --- | --- | --- |
| [07-ports-12](../../vscode-extension/test/fixtures/m18/07-ports-12/) | 0 / 0 / 6 / 26 | 格 3 左侧用 2 步后已耗尽总预算，右侧尚未开始。两方向都未确认 |
| [08-ports-13](../../vscode-extension/test/fixtures/m18/08-ports-13/) | 2 / 0 / 6 / 24 | 格 3，累计 13 步，首次新增。收回尚未确认 |
| [09-ports-41](../../vscode-extension/test/fixtures/m18/09-ports-41/) | 6 / 2 / 24 / 0 | 格 3 首次新增，格 5 累计 20 步首次收回 |

**怎样读矩阵**　每个组合指向该报告的一个原格。点选组合，或按 Tab 进入、方向键移动、Enter 查看，自动勾选其详情类别。窄屏可在表内横向滚动。固定状态及全未知报告不启用脚本，按格号手动展开。完整报告中 `192.0.2.2:22` 收回放行，`192.0.2.2:24` 仍丢弃，此处冒号后是目的端口。P16 的「复算并定位」只查格首代表包，P17 将它明确标为「复算代表包并定位」。

**边界与判定**　[MoonBit 读取器](engine/range.mbt)核对原始 JSON、覆盖与结论。每格先累计实际左右步数，保留中断费用。只在双侧完整且 `DROP → ACCEPT` 或 `ACCEPT → DROP` 时分别记录首次方向。相同裁决的路径差异单列在「动作未变」。当前范围格式只允许 `ACCEPT`、`DROP` 完整追踪。`DROP → REJECT` 属于拒绝方式变化，可在双版预览或 [P14](../policy/README.md#按网段核对放行变化) 核对。不同报告之间不沿用格号或补判未知。

目的地址与源端口都固定时，先用精确整数核对来源地址和目的端口的宽度。每轴至多 16 个，最多 256 个组合。按每个原格的两个闭区间一起填入矩阵。超限或另两轴变化时保留原区间和十进制精确计数。筛选只影响详情列表，全域仍属外部证据。

## P17 复算矩阵中的所选包

用扩展 0.13.0 打开 `moon-fwcheck-range/09-ports-41/report.json`，选来源 `192.0.2.3` 行、目的端口 22 列。格 5 的「所选包」为 `TCP 192.0.2.3:42000 → 198.51.100.20:22`，「报告代表包」同条件下从 `192.0.2.2` 发出。核对报告上方的入口 `filter/INPUT` 和入接口 `eth1`。点「返回矩阵」可回到刚才的组合。

- **查所选包**　点「复算所选包并定位」，依次选择同目录的旧版 `before.v4` 和新版 `after.v4`。原件经[有序绑定](#生成和核对绑定摘要)确认后，先核对代表包，再独立追踪所选包。旧版第 3 行放行，新版第 3 行排除 `192.0.2.2/31`（含 `.2` 和 `.3`），跳过后按第 2 行默认丢弃。成功提示给出实际查询与停止行，两栏分别选中 `-A` 和 `:INPUT`。两包均相符也不能证明整格。
- **查报告代表包**　原始左右轨迹、复制代表包、命令面板的代表包复算仍对应 `.2:22`。同格改选后，只有新选择的按钮可用。返回矩阵再选 `.2:24` 属于格 7，两边都是默认丢弃。
- **无法复算时**　08 的 `.3:22` 仍未知，只能查看预算原因。固定状态报告只读。已打开报告过期、规则有未保存的编辑、路径不符、追踪中断或遇到不支持的条件时，核对原件与摘要后重新打开。不会以代表包成功替代所选包复算。

**复查非代表包**　如要逐包确认同格的 `.3:22`，请在 `09-ports-41` 目录用独立核对过的 v0.3.0 CLI 执行以下命令。替换 Wasm 路径。两条都退出 0，左侧第 3 行放行，右侧第 2 行默认丢弃。此处是没有指定连接状态的样例。

```sh
moonrun /path/to/main.wasm -- trace before.v4 --format json --family ipv4 --table filter --chain INPUT --in-iface eth1 --src 192.0.2.3 --dst 198.51.100.20 --proto tcp --sport 42000 --dport 22 --max-steps 10000
moonrun /path/to/main.wasm -- trace after.v4 --format json --family ipv4 --table filter --chain INPUT --in-iface eth1 --src 192.0.2.3 --dst 198.51.100.20 --proto tcp --sport 42000 --dport 22 --max-steps 10000
```

**接口约定**　[视图](../../vscode-extension/src/rangeView.ts)仅传 `{action: "point", index, row, column}`。三个索引从 0 起。[宿主](../../vscode-extension/src/range.ts)检查当前面板、格号、行列和原件，后台按报告摘要重读。调用 [rangePointReplay(text, index, row, column, before, after)](engine/range_replay.mbt) 重新校验报告和矩阵归属。只允许替换代表包的来源地址及目的端口，保留所有固定条件和单包上限。实际双侧路径须逐项符合该格证据。成功返回 `query`、`traces.left/right` 和 UTF-16 停止位置 `left/right`。宿主检查报告和两版规则的磁盘及编辑快照后才定位。引擎函数本身不提供原件来源认证。

## P21 交接和接收所选包

两边均使用[扩展 0.13.0](#安装和试用)。先确认报告、旧规则和新规则来自可信来源。样例 09 的三份文件随包提供，可以换目录，内容和顺序须保持一致。非内置报告要另从可信渠道取得[绑定摘要](#生成和核对绑定摘要)。定位码不能代替这个摘要。

1. **交出。** 按[所选包步骤](#p17-复算矩阵中的所选包)复算格 5 的 `.3:22`，保持两份规则打开，切回原报告。点「交接所选包定位码…」，核对格号、来源、目的端口和下方全文，再点「复制」。取消不会写入。只想读结论可用原来的[两行复核信息](#p20-复制复核信息)，需要 CLI 单条查询仍点「复制代表包」。
2. **接收。** 接收方自行打开本地 `09-ports-41/report.json`。在矩阵上方点「接收所选包定位码…」，手动输入完整的一行。扩展不会读剪贴板或按码查找文件。按提示先选 `before.v4`，再选 `after.v4`。外部报告会在选规则前单独询问可信摘要。
3. **核对定位。** 预览里所选包从 `192.0.2.3` 发出，代表包从 `192.0.2.2` 发出，两者均为 TCP，源端口 42000，目的 `198.51.100.20:22`。此时还没有复算。请向交出者确认要查的包，若不一致请取消。任何持有原件的人都能生成另一个有效定位码。
4. **重新复算。** 点「复算并定位」。页面恢复原格和具体组合，自动勾选对应类别。仅显示定位时不能引用结果。等待本机提示「已复算所选包」，核对旧版第 3 行 `-A` 的 ACCEPT 和新版第 2 行 `:INPUT` 的默认 DROP。切回报告可对照所选和代表，点「返回矩阵」回到 22 列。两包通过验证仍不能推断整格或实际流量。

09 原件的示例定位码如下。码里只有版本、从零计的格号与行列和一致性校验值。无路径、接口名、规则、原始摘要或裁决。可见的坐标及相同输入生成的相同码仍可能透露关联，分享前请核对范围。

```text
FWP1.5.3.1.rBgzWzTHZPWsfvMUtG6_Cgy6vSHCDHA7BfluJIg61bE
```

**无法接收时**　输入后若提示没有对应的已判组合，先检查是否选错了 07 或 08，再检查整行输入，不能附加结论或空格。选完文件若提示摘要不符，请核对旧、新顺序和原始字节。即使同坐标也已判，换报告仍会在预览前提示定位码不符。报告过期后重新打开，原件改变后需重新取得可信输入和匹配的码。未知格不能补判，固定状态只读，区间视图没有矩阵接收入口。取消接收或换点后需要重新复算才能交接。

## P20 复制复核信息

在 09 用上述方法复算所选包后，保持两份原件打开，切回原来的报告标签。点「所选包」下的 **复制所选包复核信息…**。核对 VS Code 确认框中的全文，确认可以分享 IP 和端口后再点「复制」。取消不写入。原来的「复制代表包」仍只给出 CLI 查询 JSON。

```text
格 5 · 已复算所选包 TCP 192.0.2.3:42000 → 198.51.100.20:22。左侧旧版 ACCEPT 第 3 行，右侧新版 默认 DROP 第 2 行。仅核对该包和代表包，未核实整格。
报告代表包 TCP 192.0.2.2:42000 → 198.51.100.20:22 · 左第 3 行，右第 2 行
```

**检查范围**　回到报告时不重新追踪。预览前和确认后，宿主都核对报告、当前选点和双侧原件。换点、重试、重开报告、编辑或替换原件会使旧按钮失效。原件失效时重新核对两份文件，报告过期时先重新打开。未复核、未知和固定状态只读时无法复制复核信息。文字省略文件名、路径、接口、规则原文和摘要，不能单凭这段话独立复算或证明整格。要复算，另用可信渠道取得同一报告、原件与绑定摘要，并核对实际入口及接口。

**键盘与折叠**　按 Enter 或点击格 5 标题收起，切走再切回，标题仍可见时焦点留在那里。若已用筛选隐藏详情，焦点不会跳回标题。按[键盘走读](#p19-先筛选再选包)区分正在看的 23 列与已选中的 22 列，只有改选后才需要核对另一包。

## P19 先筛选再选包

用「打开范围比较报告」打开包内 `moon-fwcheck-range/09-ports-41/report.json`。这一段可完全离线操作。

1. 在「按组合数筛选」中，用 Tab 移到「动作未变」，按空格勾选。需要只看这 24 个组合的详情时取消其他勾选。数字按组合统计，矩阵仍有 8 行、4 列。
2. 按 Tab 经过「查看路径」进入矩阵。起点为 `192.0.2.0` 的目的端口 21。右移一次到 22，切走再切回同一标签。筛选和键盘位置都保留。首差格 3 默认展开，此时还没有「所选包」。
3. 向下移动三次，按 Enter。查看格 5 的 `.3:22`，对照[报告代表包](#p17-复算矩阵中的所选包) `.2:22`。选包会勾选对应的类别。按[双栏核对步骤](#p18-回到同一份报告)切回后，点「返回矩阵」再右移，焦点到了 `.3:23`。
4. 先别按 Enter。用 Shift+Tab 回到「动作未变」，按空格切换。切走再回来，焦点仍在筛选框。用 Tab 回到矩阵会停在 23 列，之前选的仍是 22。按 Enter 才会切换到格 6，旧核对结果随之清除。想回到 22 列，可在改选前点格 5 的「返回矩阵」。若格 5 的详情已隐藏，先勾选「收回放行」，筛选本身不改变核对结果。

关闭标签或重新打开同一文件会开始新会话。只读报告和没有可操作矩阵的报告不提供这套键盘恢复功能。

## P18 回到同一份报告

双栏定位后，切回原编辑器组的 **范围比较 · report.json** 标签。若标签被折叠，可从 VS Code 的「打开的编辑器」中切回。重新执行「打开范围比较报告」会启动新会话。

1. 核对格 5 的「所选包」仍显示 `.3:22`，此前勾选的类别仍保留。「上次核对」应列出旧版第 3 行放行、新版第 2 行默认丢弃。原格的步骤仍说明代表包 `.2:22`。回到标签时不会再次运行追踪或自动复制。
2. 点「返回矩阵」或聚焦它后按 Enter，焦点回到 `.3:22`。右移一次到 `.3:23`，按 Enter 查看格 6。移动焦点不改变所选包，确认新选择才会切换详情。窄屏可横向滚动矩阵。
3. 切换所选包、再次请求定位或关闭报告会清除上次核对结果。取消后可以重试。原件失效时重新选择两份原件，报告过期时重新打开报告。固定状态保持只读，未知格只保留原有原因。

**严格追踪**　IPv6 两种写法可以表示同一地址，组合数按地址值计算。若复算得到的追踪只在 IPv6 地址写法上与报告有差别，仍会拒绝，并提示用原件重新生成报告。不要直接修改报告或改用另一包。

**保留范围**　只有同一面板内的展示状态随页面重建恢复。页面按随机会话标识、行列和原格复核归属，恢复筛选、该格展开状态和唯一的矩阵 Tab 入口。上次结果仅存在宿主内存中。宿主在切回时检查既有报告快照及两份已选原件的文件标识、元数据和编辑状态，发现变化即撤销。不会根据页面状态选择文件、打开报告里的 URI 或沿用外部绑定输入。再次复算仍须完整检查原始字节、文件顺序和两侧路径。

## 在仓库根目录构建

从源码构建扩展 0.13.0 需要 Mooncakes 上的主包 0.5.0。只使用 MoonBit 库时，见 [fwcheck_vscode 0.2.0](MOONCAKES.md) 和[独立验收](../../docs/mooncakes.md)。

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

上述检查通过后，在仓库根目录运行以下命令。每次选择全新目录，保留旧 ZIP 和校验清单。省略 `--directory` 时，脚本在 `_build/` 新建 `Moon-Fwcheck-Playgrounds-0.13.0.zip`。

```sh
python scripts/test_m19_kit.py
python scripts/test_m19_verify.py
python scripts/package_playgrounds.py --directory _build/kit-0.13.0
```

整包内含安装包、[上手说明](../../docs/quickstart.txt)、许可证、三套合成演示、五组 M18 样例、四份 M19 报告和核对材料及 `SHA256SUMS`。`moon-fwcheck-range/templates` 中五份范围查询分别取自 05、07、08、09、10 的 `query.json`，用于命令行 `compare-range`。新增回归和完整评审目录留在本地。两项测试和打包都无需 M19 CLI。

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

本模块只引入 `Dieci-Faust/moon_fwcheck@0.5.0`，使用根包的 `SourceSpan` 和公开的 `cmd/web.run`。主仓负责规则解析、分析、单包追踪和输入限制。下游 MoonBit 负责请求与坐标转换，TypeScript 负责文档生命周期和交互。扩展还单独打包 [P7 的策略引擎](../policy/engine/)，两模块不相互导入。安装包附本仓、主仓、MoonBit core、IPSet 与相关参考材料的许可声明。
