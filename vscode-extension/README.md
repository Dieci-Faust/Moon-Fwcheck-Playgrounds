# Moon-Fwcheck

在 VS Code 桌面版离线检查 `iptables-save`（`.v4`）和 `ip6tables-save`（`.v6`）规则。扩展内置由 MoonBit 编译的 Moon-Fwcheck 0.3.0。安装后不需要 MoonBit、Python 或系统防火墙工具。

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

1. 从 [Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml) 下载并解压 `moon-fwcheck-policy`。执行 `Moon-Fwcheck: Open Replay Report`，选择 `policy.json`。也可以在资源管理器中右键打开该清单。
2. 在「Moon-Fwcheck · 策略核对」里展开第一项。旧版符合、新版违反的来源是 `192.0.2.128/25`。旧版结果未知的地址不计入这项变化。每项要求分别列出两版的违反和未知网段。悬停可查看完整列表。
3. 查看代表包 `192.0.2.128`。点击「首次分歧」会同时选中两版的第 8 行。点击「停止位置」会选中旧版第 8 行的放行规则和新版第 3 行的 `:INPUT` 默认丢弃策略。

范围结论来自报告包内的两份 CLI 验证报告。扩展用 MoonBit 和 IPSet 核对地址集合，并为每项要求复算一个代表包的两版路径。选取时优先使用新版反例，其次取未裁决区域，最后取符合示例。展开要求可查看两版未裁决原因和推定的默认放行假设。代表包只说明该条路径，不能证明整个网段的行为。

要从规则和要求重新验证整个范围，可在 [Playgrounds 源码目录](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds) 运行 `python scripts/policy.py --verify <报告包目录>`。示例含一项违反，复验成功后仍返回退出码 4。

## 对照修改前后的规则

在 [Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml) 下载并解压 `moon-fwcheck-replay`，或按[回放指南](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/blob/main/docs/replay.md)生成自己的报告包。

1. 执行 `Moon-Fwcheck: Open Replay Report`，选择包内的 `replay.json`。也可以在资源管理器右键点击这个文件。
2. 在「Moon-Fwcheck · 双版回放」中展开第 4 个包。两版都放行了 SSH。点击「首次分歧」，左右两栏会分别选中旧版和新版的第 6 行。
3. 点击「停止位置」，旧版停在第 6 行，新版停在第 8 行。展开的步骤按执行顺序排列，点击单步可以单独定位。将鼠标移到未裁决的步骤上，查看缺少的接口等原因。

选择 `replay.json` 只查看逐包结果。打开 `policy.json` 会核对两层清单，显示范围集合和新版代表包。此时没有加载新增回归回放，不能据此推断没有新增回归。跳转前会重新读取报告包并检查两侧规则，未保存的包内编辑或磁盘变化会阻止过期跳转。若要查看新一轮修改，请重新生成报告包。执行 `Moon-Fwcheck: Close Replay Report` 可关闭视图。

## 试一遍

打开[示例目录](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/main/bridges/vscode/fixtures)中的 `https.v4`。编辑时自动检查，结果出现在「问题」面板。通过命令面板（Ctrl+Shift+P，macOS 为 ⇧⌘P）可以执行以下操作。

| 命令 | 示例效果 |
| --- | --- |
| Moon-Fwcheck: Check Current Rules | 立即检查当前缓冲区，包含未保存的更改。第 5 行出现 `FW001` |
| Moon-Fwcheck: Go to Related Rule | 光标放在第 5 行的 `-A` 上，跳转并选中第 4 行先放行的 `-A`。也可以使用「问题」面板里的关联位置 |
| Moon-Fwcheck: Trace Packet | 接受默认 TCP 查询，查看第 3 行跳过、第 4 行匹配及最终结果。选择步骤跳转到对应规则 |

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
- 主仓入口限制为 256 KiB、2,000 行、每行 10,238 个 UTF-8 字节。支持 LF 与 CRLF。文件级失败显示在状态栏，点击可重试。解析错误可能导致分析不完整，留意 `FW008`。
- [构建与验收](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/main/bridges/vscode) · [主仓与支持范围](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/v0.3.0)
