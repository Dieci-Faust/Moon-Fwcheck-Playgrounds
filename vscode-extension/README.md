# Moon-Fwcheck

在 VS Code 桌面版离线检查 `iptables-save`（`.v4`）和 `ip6tables-save`（`.v6`）规则。扩展内置由 MoonBit 编译的 Moon-Fwcheck 0.3.0。安装后不需要 MoonBit、Python 或系统防火墙工具。

## 对照修改前后的规则

在 [Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml) 下载并解压 `moon-fwcheck-replay`，或按[回放指南](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/blob/main/docs/replay.md)生成自己的报告包。

1. 执行 `Moon-Fwcheck: Open Replay Report`，选择包内的 `replay.json`。也可以在资源管理器右键点击这个文件。
2. 在「Moon-Fwcheck · 双版回放」中展开第 4 个包。两版都放行了 SSH。点击「首次分歧」，左右两栏会分别选中旧版和新版的第 6 行。
3. 点击「停止位置」，旧版停在第 6 行，新版停在第 8 行。展开的步骤按执行顺序排列，点击单步可以单独定位。将鼠标移到未裁决的步骤上，查看缺少的接口等原因。

扩展只打开报告包中的两份规则快照。不要改动包内文件。打开时校验六份文件的摘要并离线复算，跳转前再次检查文件和两侧编辑器内容。若要查看新一轮修改，请重新生成报告包。执行 `Moon-Fwcheck: Close Replay Report` 可关闭回放视图。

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
- 双版回放接受 `moon-fwcheck-replay/v1` 报告包，针对 IPv4/TCP，最多 64 个查询。打开单独的 SARIF 文件无法复验规则快照。
- 主仓入口限制为 256 KiB、2,000 行、每行 10,238 个 UTF-8 字节。支持 LF 与 CRLF。文件级失败显示在状态栏，点击可重试。解析错误可能导致分析不完整，留意 `FW008`。
- [构建与验收](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/main/bridges/vscode) · [主仓与支持范围](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/v0.3.0)
