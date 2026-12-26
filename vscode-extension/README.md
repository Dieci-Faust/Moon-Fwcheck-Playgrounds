# Moon-Fwcheck

在 VS Code 桌面版离线检查 `iptables-save`（`.v4`）和 `ip6tables-save`（`.v6`）规则。扩展内置由 MoonBit 编译的 Moon-Fwcheck 0.3.0。安装后不需要 MoonBit、Python 或系统防火墙工具。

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

- 仅处理处于相应语言模式的本地文件和未命名文档。使用本地后台线程，无需保存即可分析，不上传文本、不发送数据包、不修改防火墙。输入改变后需重新追踪。
- 主仓入口限制为 256 KiB、2,000 行、每行 10,238 个 UTF-8 字节。支持 LF 与 CRLF。文件级失败显示在状态栏，点击可重试。解析错误可能导致分析不完整，留意 `FW008`。
- [构建与验收](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/main/bridges/vscode) · [主仓与支持范围](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/v0.3.0)
