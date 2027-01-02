# 用本机 MCP 比较两份 INPUT 规则

这是 Windows 上的只读试验。客户端通过标准输入输出发送规则原文与查询。唯一工具 `compare-range` 用固定版本的 Moon-Fwcheck CLI 判断每段来源的最终动作。程序不读取用户指定的文件，不连接网络，不加载或改写系统防火墙。测试只启动临时子进程，无需配置客户端。

## 先跑一次

在可信的 Playgrounds 根目录，用 Python 3.11 或更新版本运行[独立客户端测试](test_server.py)。本机验证使用 Python 3.12.6，仅依赖标准库。保留 `-I -S -B`，忽略 Python 启动环境、搜索路径中的当前目录和站点初始化脚本。

```powershell
python -I -S -B bridges/mcp/test_server.py
```

测试进程先等待初始化响应，发出就绪通知，再列工具和调用。实验使用主仓 R15.5 本地构建的 0.5.0 候选 CLI，需在下列位置备好两个文件。它们的大小和 SHA-256 固定在[入口](server.py)。安装目录和临时目录须由本机用户控制并可信。程序不从 PATH 搜索运行器，不接受替换命令、配置、路径或摘要。

| 文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| 同级主仓 `../Moon-Fwcheck/_build/r155-20270102/main.wasm` | 749631 | `2ab842e0712f045805927c9129b8fb9da73081287a8098f71e5373243986f689` |
| `$HOME/.moon/bin/moonrun.exe`，0.1.20261218，Windows | 33360384 | `5bac4179d426c9dcd276317d231be818efc635e7198eff7a58dbde7c3bd61971` |

每次比较在用户的 `AppData/Local/Temp` 下新建目录，写入核验过的 Wasm 字节、两份规则和查询。执行固定的 `compare-range before.v4 after.v4 query.json --family ipv4 --partition global`，清理副本后才返回结果。不要将来历不明的检出作为入口。换构建须重新核验来源和摘要。

## 逐行请求

运行 `python -I -S -B bridges/mcp/server.py`，按下面顺序从标准输入送入四行 UTF-8 JSON。初始化后确认协商版本为 `2025-06-18`。第二行是通知，没有响应。最后送 EOF 退出。除了这些方法还支持 `ping`。原型按顺序处理请求，不提供 HTTP、资源、提示词、流式进度或取消。

```jsonl
{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"local-test","version":"1"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":"list","method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"compare-range","arguments":{"before":"*filter\n:INPUT DROP [0:0]\n-A INPUT -s 198.51.100.40/29 -p tcp --dport 8443 -j ACCEPT\nCOMMIT\n","after":"*filter\n:INPUT DROP [0:0]\n-A INPUT -s 198.51.100.44/30 -p tcp --dport 8443 -j ACCEPT\nCOMMIT\n","query":{"chain":"INPUT","src":"198.51.100.40/29","dst":"192.0.2.8","proto":"tcp","sport":42000,"dport":8443,"maxTotalSteps":3}}}}
```

读取 `result.structuredContent` 或内容相同的 `result.content[0].text`。改变最后一行的 `maxTotalSteps` 后重试，每个请求用新 ID。

| 共享步数 | CLI 退出码 | 判定 | 收回 removed | 未知 unknown | 完整 complete |
| ---: | ---: | --- | ---: | ---: | --- |
| 1 | 3 | UNKNOWN | 0 | 8 | false |
| 3 | 4 | DIFFERENT | 4 | 4 | false |
| 5 | 4 | DIFFERENT | 4 | 0 | true |

3 步时，`cells[0]` 覆盖 `.40–.43`，从旧规则第 3 行 ACCEPT 变为新规则第 2 行默认 DROP。`cells[1]` 的 `.44–.47` 因 `stepBudget` 未判，不能推断仍然放行。5 步时后四个来源才确认双侧放行。交换两份规则后看 `counts.added`。来源数按闭区间计，`changed` 包含所有已证动作变化，其中 `removed` 和 `added` 只计跨过 ACCEPT 的变化。首差格 `firstDifference` 从 0 起，停止行从 1 起。

## 输入与错误

- 每份原文以独占首行的 `*filter` 开头，最多 8,192 个 UTF-8 字节。查询字段如上，限 IPv4 INPUT，来源为单一地址或对齐的 /24 至 /32，目的为单一地址，协议为 tcp 或 udp。两个端口各为 0–65535 的整数。共享预算为 0–256 的整数，每侧每包至多 256 步。不给接口或连接状态作假设。
- 每次最多评估 16 格。其余区间仍会列在 `cells` 中，原因为 `regionLimit`，因此返回的格数可能大于 `budget.regionsUsed`。例如查 `198.51.100.0/24`，旧侧逐条放行 `.0` 到 `.16` 的 17 个 /32，新侧仅有默认 DROP。共享 256 步时共返回 18 格，前 16 格确认收回放行。后两格 `.16` 与 `.17–.255` 合计 240 个来源未判，`complete` 为 false。
- 帧含换行最多 65,536 字节。输入超限或 EOF 前缺换行时返回帧错误并退出 2。参数越界或夹带其他工具字段返回 JSON-RPC `-32602`。每次 CLI 子进程限 5 秒，标准输出限 128 KiB。等待客户端送入下一行的时间不计入 CLI 时限。
- CLI 退出 0 表示已证等价。3 和 4 都是有效结果，应同时看 `complete`、`counts.unknown` 及各段 `reason`。若新规则把端口写成 `BAD`，CLI 退出 2，工具返回 `isError: true`，诊断为右侧第 3 行 `PARSE006`。只保留诊断总数和前八项的侧别、代码与位置。缺文件、摘要不符、超时或 CLI 输出超限返回 `comparisonFailed`，不附裁决。
- 输出含查询地址和端口。仅在可信环境传输脱敏数据。本轮只做本机协议和 CLI 复验，未安装客户端或进行跨平台验证。

## 为什么仍然未知

这里返回的是供工具读取的摘要。若要在 VS Code 中导入文件，请用同一查询生成完整的 CLI 报告。摘要本身不含完整轨迹。

当 `cells[].reason.kind` 为 `unsupported` 时，先查顶层 `diagnostics`。与解析错误一样，`diagnosticCount` 是总数，最多返回前八项，每项只含 `side`、`code` 和 `span`。下面三个公开样例的 CLI 都退出 3，工具返回 `UNKNOWN`、`isError: false` 和 `complete: false`。增加步数无法补齐这些输入或扩展支持范围。

| 原件与单个目的端口 | 诊断 | 复查方向 |
| --- | --- | --- |
| [M19 ufw](../../vscode-extension/test/fixtures/m19/examples/compare/)，80 | 双侧第 5 行 `state` | 规则依赖连接状态，本工具未提供该字段 |
| [M18 07](../../vscode-extension/test/fixtures/m18/07-ports-12/)，22 | 双侧第 3 行 `interface` | 规则依赖入接口，本工具未提供该字段 |
| [放行变化](../policy/fixtures/access/)，22 | 右侧第 3 行 `action` | 当前比较器不支持该规则的 REJECT 动作，不能据此断言 DROP |
