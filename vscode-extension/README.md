# Moon-Fwcheck

在 VS Code 桌面版离线检查 `iptables-save`（`.v4`）和 `ip6tables-save`（`.v6`）规则。扩展内置由 MoonBit 编译的 Moon-Fwcheck 0.3.0。安装后不需要 MoonBit、Python 或系统防火墙工具。

手里有两份规则和一批查询时，点盾牌侧栏的 **[比较两版](#直接比较两版规则)**。已有报告包时，点「打开回放报告」选择清单。

## 先看一个例子

点左侧活动栏的 **Moon-Fwcheck 盾牌**，再点「打开示例」。也可以从 `.v4`、`.v6` 编辑器右上角的盾牌或底部的 **Moon-Fwcheck** 状态进入。检查状态会显示正在检查、提示数、未发现问题或失败原因。文件有改动时会自动重查。

0.6.1 起，[Playgrounds 整包](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds#选一个演示)附带三套演示。点「打开回放报告」，在 `moon-fwcheck-replay`、`moon-fwcheck-policy` 或 `moon-fwcheck-capture` 文件夹中选择下文对应的清单即可。

| 想看什么 | 直接点这里 |
| --- | --- |
| 为什么第 5 行的 DROP 没有生效 | 悬停在第 4 或第 5 行。第 4 行先放行了整个 `192.0.2.0/24` 的 TCP 443，包含第 5 行的 `192.0.2.10`。侧栏「问题」里的两条规则都能点击定位 |
| 哪些规则提到了这个地址和端口 | 搜索 `192.0.2.10 443`。点结果看原文，点关联说明跳到另一条规则 |
| 一个实际查询会怎样 | 点「试用数据」。第 1 个由第 4 行放行，第 2 个由第 3 行丢弃，第 3 个按第 2 行的默认策略丢弃。点「停止位置」定位，需要时展开「执行路径」 |
| 想换一个地址再试 | 点「单包追踪」填写表单，或在 TCP、UDP 结果中点「带入表单」。只复制两个地址、协议和两个端口，按 `filter / INPUT` 追踪 |

**查规则**会找出显式写出的条件。可以搜单个地址、相交的 CIDR、端口及范围（`80:90`）、协议、动作、链名和 `--comment` 内的完整词。多个词用空格分隔，必须全部出现。源和目的任一侧都能命中，取反项也会列出。要看规则顺序、匹配条件和默认策略共同产生的结果，请使用追踪。

**FW001** 在编辑器显示为规则顺序警告。它表示前面的规则已处理后面那条规则的全部流量。原始报告保留引擎评级。`PARSE` 开头的错误需要检查文件格式或字段值。

## 用现有 JSON 一次查多条

打开规则后点「导入 JSON 追踪」，或右键点击本地查询 JSON 选择「导入 JSON 追踪数据包」。使用侧栏标明的规则文件，尚未打开规则时会先让你选一份。打开的 JSON 使用编辑器当前内容。下面两个查询可以放在一个文件里。

```json
[
  {"src":"192.0.2.10","dst":"198.51.100.20","proto":"tcp","sport":49152,"dport":443},
  {"src":"192.0.2.10","dst":"198.51.100.20","proto":"udp","sport":49152,"dport":53}
]
```

先看汇总，再按地址、端口、接口、裁决等筛选。输入 `tcp 443` 精确匹配 TCP 源端口或目的端口 443，输入 `#2` 只看原第 2 项。重复项各有编号。IPv6 地址可用压缩写法。未裁决会显示原因。

支持单个对象或同一地址族的 1–64 项数组，UTF-8 文件最多 256 KiB，整批最多 30,000 步。无效项会标明序号并停止整批导入。更改规则或查询文件后请重新追踪。

已有 `replay.json`、`policy.json`、`regressions.json` 或 `capture.json` 时，请用「打开回放报告」。

## 直接比较两版规则

使用 **0.7.0 开发版**扩展。在空窗口或已有工程里都能试，安装 VSIX 后无需预先生成报告。可以沿用 0.6.1 整包里的演示文件。

1. 点盾牌 →「比较两版」。依次选择 `moon-fwcheck-replay` 里的 `before.v4`（旧版）、`after.v4`（新版）和 `packets.json`。如果已经成功导入查询，可点「复用已导入的查询」，也可另选 JSON。
2. 「双版预览」会显示 2 条裁决变化、1 条仅路径变化、1 条相同、0 条未裁决。点标题栏「筛选预览结果」→「仅路径变化」，保留原编号 **#4**。重复的查询也各有编号。
3. 展开 #4，点「首次分歧」。左右两栏都会选中第 6 行。点「停止位置」，左侧旧版停在第 6 行，右侧新版停在第 8 行，两侧都放行。点任一步骤可单独定位。若某侧未裁决或没有源码位置，展开记录查看原因。

**仅覆盖本批查询。** 再点「比较两版」，把两份规则换成 `moon-fwcheck-policy` 里的 `before.v4` 和 `after.v4`，查询仍选 **`moon-fwcheck-replay/packets.json`**。四条都相同。要看漏掉的 SSH 变化，将四条查询复制到演示目录外的 JSON 文件，复制第 4 项追加到数组末尾，只将新项的 `src` 改为 `192.0.2.128`。用这个文件重新比较。

- 筛选「收回放行」，#5 从第 8 行 `ACCEPT` 变为第 3 行默认 `DROP`。点「交换旧版和新版」重新计算，#5 变为「新增放行」。这两个标签只用于明确的 `ACCEPT` 与 `DROP` 或 `REJECT` 之间的转换。`DROP → REJECT` 只计裁决变化。
- 要看整个网段，点「打开回放报告」选择 `moon-fwcheck-policy/policy.json`。[范围验证](#单独打开策略报告)显示 `192.0.2.128/25` 失去 SSH 放行权限。样本相同不能证明整个网段满足要求。

**推定放行**　如果规则片段只有 `-A INPUT -p tcp --dport 22 -j ACCEPT`，查询 TCP 22 会命中该规则。查询 TCP 443 时没有命中，片段又缺少链声明，引擎只能推定默认放行。此时显示的行号仅供参考。单文件追踪可筛选「推定放行」，双版预览可筛选「含推定放行」。涉及推定的查询仍计入四类统计，不标记新增或收回放行。

**解析错误**　点列表上方的错误行可定位到对应版本。筛选查询时仍会显示错误。即使本批查询全部相同，也请核对其他表的解析错误。

**输入与刷新**　两份不同的本地规则文件须同为 `.v4` 或同为 `.v6`。查询可用单个对象或 1–64 项数组，地址族须与规则一致。每项只含上例中的五个字段，`proto` 为 `tcp` 或 `udp`。入口固定为 `filter/INPUT`。需指定接口、表或链时请用单文件追踪。每个文件使用 UTF-8，最多 256 KiB，开头最多保留一个 BOM。两侧合计最多 30,000 步，超限请分批比较。

预览使用编辑器中的当前内容，标明未保存的文件。修改任一输入后，旧结果和跳转失效。点标题栏「用当前内容重新比较」读取同一组三个文件，换文件请再点「比较两版」。预览只在内存中计算，不保存修改，也不生成审计凭证。

## 按抓包记录号查看双版路径

执行 `Moon-Fwcheck: Open Replay Report`，选择解压后的 `capture.json`，或在资源管理器中右键打开这个清单。「Moon-Fwcheck · 抓包回放」按文件中原始记录的顺序显示 IPv4、IPv6、TCP 和 UDP 查询，保留重复项。悬停可查看地址、端口、批次及批内编号。

用[回放指南](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/blob/main/docs/replay.md)中的 66 条合成记录示例试两次跳转。

| 原始记录 | 批内位置 | 点击「首次分歧」和「停止位置」 |
| --- | --- | --- |
| #2 · IPv6 UDP 53 | `batch-03` 第 1 条 | 两侧都定位到 `.v6` 的第 3 行。旧版放行，新版丢弃。 |
| #66 · IPv4 TCP 22 | `batch-02` 第 1 条 | 两侧在 `.v4` 第 6 行首次分歧。旧版停在第 6 行，新版停在第 8 行。 |

每个批次的 `replay.json` 也能单独打开，此时从 1 开始显示批内编号。打开顶层 `capture.json` 可恢复原始记录号。扩展逐批复算并检查记录顺序、同一地址族的规则快照和统计总数。任何一批证据不一致都会阻止整包回放和跳转。

扩展读取报告包里的五元组，无需原始抓包。要与手里的 PCAP 或 PCAPNG 逐条比对，可在源码目录运行 `python scripts/replay.py --verify <报告包目录> --pcap <抓包文件>`。这项检查比较方向、地址、协议、端口、顺序和重复次数，不能确认时间戳或载荷相同。

## 核对网段策略

### 区分新版首个反例和新增回归

扩展 0.5.0 起支持 `regressions.json`。在 [Playgrounds 源码目录](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds) 运行 `python scripts/regressions.py` 生成[四地址演示](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/main/bridges/policy#首个反例和新增回归)，预期退出 `4`。执行 `Moon-Fwcheck: Open Replay Report`，选择 `_build/regressions/regressions.json`，在「策略核对」展开第 1 项。

| 点击的证据 | 旧版选区 | 新版选区 |
| --- | --- | --- |
| 新版首个反例 · `192.0.2.0` | 第 2 行 `:INPUT`，默认丢弃 | 第 2 行 `:INPUT`，默认丢弃 |
| 新增回归 · `192.0.2.2` | 第 3 行 `-A`，匹配并放行 | 第 2 行 `:INPUT`，默认丢弃 |

展开证据可查看首次分歧、停止位置和两侧步骤。扩展从范围报告重新选包，检查两组回放是否使用同一对规则快照，再从快照复算路径。任一侧证据被编辑后，跳转都会被阻止。要从头复验整个范围，运行 `python scripts/regressions.py --offline --verify _build/regressions`。

### 单独打开策略报告

旧版允许整个 `192.0.2.0/24` 的示例 SSH 查询。新版把来源缩小到 `192.0.2.0/25`。原有四个测试包的结论都没变，但后半个网段的 SSH 查询被默认丢弃。用[策略报告](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/main/bridges/policy)可以找到受影响的地址，并沿一条反例定位规则。

1. 点「打开回放报告」，选择 `moon-fwcheck-policy/policy.json`。也可以在资源管理器中右键打开该清单。
2. 在「Moon-Fwcheck · 策略核对」里展开第一项。旧版符合、新版违反的来源是 `192.0.2.128/25`。旧版结果未知的地址不计入这项变化。每项要求分别列出两版的违反和未知网段。悬停可查看完整列表。
3. 查看代表包 `192.0.2.128`。点击「首次分歧」会同时选中两版的第 8 行。点击「停止位置」会选中旧版第 8 行的放行规则和新版第 3 行的 `:INPUT` 默认丢弃策略。

范围结论来自报告包内的两份 CLI 验证报告。扩展用 MoonBit 和 IPSet 核对地址集合，并为每项要求复算一个代表包的两版路径。选取时优先使用新版反例，其次取未裁决区域，最后取符合示例。展开要求可查看两版未裁决原因和推定的默认放行假设。代表包只说明该条路径，不能证明整个网段的行为。

要从规则和要求重新验证整个范围，可在 [Playgrounds 源码目录](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds) 运行 `python scripts/policy.py --verify <报告包目录>`。示例含一项违反，复验成功后仍返回退出码 4。

## 对照修改前后的规则

要复验保存的双版报告，使用整包中的 `moon-fwcheck-replay`，或按[回放指南](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/blob/main/docs/replay.md)生成自己的报告包。

1. 执行 `Moon-Fwcheck: Open Replay Report`，选择包内的 `replay.json`。也可以在资源管理器右键点击这个文件。
2. 在「Moon-Fwcheck · 双版回放」中展开第 4 个包。两版都放行了 SSH。点击「首次分歧」，左右两栏会分别选中旧版和新版的第 6 行。
3. 点击「停止位置」，旧版停在第 6 行，新版停在第 8 行。展开的步骤按执行顺序排列，点击单步可以单独定位。将鼠标移到未裁决的步骤上，查看缺少的接口等原因。

选择 `replay.json` 只查看逐包结果。打开 `policy.json` 会核对两层清单，显示范围集合和新版代表包。此时没有加载新增回归回放，不能据此推断没有新增回归。跳转前会重新读取报告包并检查两侧规则，未保存的包内编辑或磁盘变化会阻止过期跳转。若要查看新一轮修改，请重新生成报告包。执行 `Moon-Fwcheck: Close Replay Report` 可关闭视图。

## 命令面板入口

打开[示例目录](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/main/bridges/vscode/fixtures)中的 `https.v4`。编辑时自动检查，结果出现在「问题」面板。通过命令面板（Ctrl+Shift+P，macOS 为 ⇧⌘P）可以执行以下操作。

| 命令 | 示例效果 |
| --- | --- |
| Moon-Fwcheck: 比较两版规则 | 依次选择旧版、新版和查询，打开「双版预览」 |
| Moon-Fwcheck: Check Current Rules | 立即检查当前缓冲区，包含未保存的更改。第 5 行出现 `FW001` |
| Moon-Fwcheck: Go to Related Rule | 光标放在第 5 行的 `-A` 上，跳转并选中第 4 行先放行的 `-A`。也可以使用「问题」面板里的关联位置 |
| Moon-Fwcheck: Trace Packet | 接受默认 TCP 查询，直接定位第 4 行并在侧栏查看结果。展开路径可查看跳过的第 3 行 |

打开 `unicode.v6`，第 3 行 `PARSE006` 应完整标出 `BAD🌙`。把它改成 `443`，检查错误是否消失。编辑器里的 tab 宽度、中文和 emoji 不会改变选中的目标文本。

## 自定义查询

`Trace Packet` 接收单个 JSON 对象，按当前语言模式选择 IPv4 或 IPv6。默认使用 `filter` 表的 `INPUT` 链。可另外给出 `table`、从零起算的 `tableIndex`、`chain`、`inIface` 和 `outIface`。仅 TCP 和 UDP 使用 `sport`、`dport`。不确定或不完整的路径会显示原因。

```json
{"src":"192.0.2.10","dst":"198.51.100.20","proto":"tcp","sport":49152,"dport":443}
```

## 范围

- 自动诊断处理处于相应语言模式的本地文件和未命名文档。使用本地后台线程，无需保存即可分析，不上传文本、不发送数据包、不修改防火墙。输入改变后需重新追踪。
- 双版回放兼容 `moon-fwcheck-replay/v1` 的 IPv4/TCP 查询。`moon-fwcheck-replay/v2` 每批包含同一地址族的 TCP 或 UDP 查询。每批最多 64 条，`moon-fwcheck-capture/v1` 最多 256 条。打开单独的 SARIF 文件无法复验规则快照。
- 策略核对接受 `moon-fwcheck-policy/v1` 和 `moon-fwcheck-regressions/v1` 报告包，包含 1 至 16 项 IPv4/TCP 来源范围要求，每项指定一个目的地址及固定端口。报告和规则可能包含地址、接口及链名，分享前请脱敏。
- 主仓入口限制为 256 KiB、2,000 行、每行 10,238 个 UTF-8 字节。支持 LF 与 CRLF。点击失败状态查看原因，点「检查」重试。解析错误可能导致分析不完整，留意 `FW008`。
- [构建与验收](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/main/bridges/vscode) · [主仓与支持范围](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/v0.3.0)

## 许可证

扩展采用 [MIT 许可证](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/blob/main/LICENSE)。安装包中的 `LICENSE.txt` 为许可全文，`dist/NOTICE.txt` 收录上游组件的许可和声明。

> 如果哪天我们碰面，你觉得这个项目帮上了忙，可以请我喝杯奶茶。
