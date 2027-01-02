# 外部评测怎样排除已见样本

[公开案例](../bridges/minimal-consumer/cases/)可以调试、复现和演示。**外部留出集尚未封存。** 正式评测前，由独立保管方核实来源，预先确定要问的问题和对照依据。参与开发的人手写的预期、不同后端算出相同结果、模拟使用者的 CI 都不能充当独立裁决证据。

[隔离内核对照](kernel/)为已见公开规则提供了独立的判定依据。28 项原查询、1 项补接口对照和 4 项放行变化查询均留在开发回归中。不要对待封存输入运行这个探针。

## 离线试跑

使用 Python 3.10+ 和 MoonBit。准备主仓 [`647faa3` 的 M10 目录](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/647faa3f88667149d45aecb4e528a66965894641/benchmarks/m10)，保留路径 `benchmarks/m10/` 下的 `screen.mbtx`、`seen.json` 和 `pilot.json`。仅需这三个文件，脚本会先检查各自的 SHA-256。其他提交若这三份文件相同也能复用。

在 Playgrounds 根目录执行。第一条只用合成元数据，第二条需要自行在两个仓库外准备下方的示例文件。

```sh
python scripts/test_screen_holdout.py --fwcheck ../Moon-Fwcheck
python scripts/screen_holdout.py --fwcheck ../Moon-Fwcheck ../candidates.json
```

将以下内容保存为 `../candidates.json`。第一项是改名后的 [OpenStack 旧版](../bridges/minimal-consumer/cases/fixtures/openstack-neutron/before.v4)，第二项模拟同源变体，第三项仅演示待复核。三项都不用于评测。

```json
[
  {"id":"a","family":"renamed","sha256LF":"a8d3e680a0216f8f0da288ee00625baadf28a301f8a632a795b863c09dc9762f"},
  {"id":"b","family":"renamed","sha256LF":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},
  {"id":"c","family":"example","sha256LF":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"}
]
```

结果应为 `excluded=2`、`pending=1`。即使只有 a 的内容已见，也排除整组 a、b。c 仍需人工核对。退出 0 表示完成筛选，输入不合规、清单不符或工具失败返回 2。

| 分组原因 | 处理 |
| --- | --- |
| `seenFamily` | 已见家族，改地址、协议、顺序或更换 IPv4/IPv6 仍排除 |
| `seenContent` | 组中至少一个摘要已见，整组排除 |
| `needsReview` | 按原顺序保留组内所有编号，未选择代表样本 |

## 交给保管方

1. **按来源归组。** 每项只含 `id`、`family` 和 `sha256LF`。前两项用不含敏感信息的 1–80 位小写英文字母、数字或连字符。编号不得重复，内容相同的文件须同组。只将完整规则的 CRLF 转为 LF 后计算 64 位小写十六进制 SHA-256，保留其他字节与末尾换行。原件、脱敏映射、清单和报告均留在两个仓库外。元数据文件使用独立副本，临时目录也放在仓外。输出含编号和家族名，不要上传。
2. **核实未见。** [筛选器](../scripts/screen_holdout.py)先调用[主仓 M10](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/647faa3f88667149d45aecb4e528a66965894641/docs/m10.md)排除已登记的开发家族、历史摘要与双栈试评，再合并本仓公开规则。提交者同时改名、改内容时，仍需比对上游出处、许可、历史接触和派生关系。内联样例、生成器和之前看过的变体也要排除。初筛无法核实申报的摘要或证明独立性。
3. **先写清对照条件。** 在查看模型输出前，记录代表样本、查询顺序、地址族、表和入口链、接口、连接状态及路由假设、参考来源、工具版本、超时与失败口径。将原始输入、计划和参考证据分别计算摘要并独立保管。只验证规则生成或恢复的上游测试不能给出报文裁决。依赖的条件无法复现时记为证据不足，禁止补猜默认值。
4. **分开报告。** 上游模拟测试与内核实测分列。保留全部尝试、可比数、已判定数和正确数，未裁决、错误与超时各列，零分母留空。调试过的家族转入回归。正式内核对照另需获授权的隔离环境。这里的命令不会加载规则、发包或计分。

## 维护排除记录

本仓清单包含 **20 个家族、102 个不同的 LF 摘要**，与主仓 M10 的既有记录有重叠。五个公开项目按 [catalog.json](../bridges/minimal-consumer/cases/catalog.json) 的顶层名称归组，原七个模块和迁移试验各用 `playgrounds-模块名` 归组。另用 `moon-netpol`、`moon-nftcheck` 和四个 Moon-Fwcheck 家族登记上游示例。下列 8443 样例跨工具共用一个家族。

- `bridges/` 下 31 条公开规则路径对应 27 个不同的摘要，涵盖 `.v4`、`.v6` 和 `.nft`，含[放行变化的两版规则](../bridges/policy/fixtures/access/)。
- 主仓工作台、[VS Code](../vscode-extension/test/localRange.test.cjs) 和 [MCP](../bridges/mcp/test_server.py) 试用的 TCP 8443 样例归入 `playgrounds-review-8443`，共 15 个摘要，净增 14 个。改动时核对 [review_8443_policies()](../scripts/test_screen_holdout.py) 中的实际字节，保留历史并追加新摘要。初筛无需另行检出工作台。
  - 旧版放行 `198.51.100.40/29`，新版缩至 `198.51.100.44/30`。这两份规则、新版端口改为 `BAD` 的反例、主仓 `scripts/check_web.py` 的 `.40/30` 变体都保留末尾换行。
  - 主仓 `cmd/web/review_wbtest.mbt` 的三份网段规则和四份对照（默认放行、默认丢弃、REJECT、仅含 `*filter`）均无末尾换行。
  - VS Code 另有两份变体。两处过期检查各给新版末尾再加一个换行，错误输入在表头和 `COMMIT` 之间仅有一行 `!!!`，末尾保留一个换行。
  - MCP 用 `198.51.100.0/24` 查询检查格数上限。旧版逐条放行 `.0` 至 `.16` 共 17 个来源，新版只保留默认丢弃。两份均保留末尾换行。新版与[策略示例](../bridges/policy/fixtures/access/before.v4)及 Moon-Netpol 已登记的默认丢弃规则相同。
- [P23 迁移试验](../bridges/migration/)的两个规则文件和 33 份内联、生成及拒绝用例中的规则共 35 份，归入 `playgrounds-migration`。改动 [Python 用例](../bridges/migration/check.py)或 [MoonBit 测试](../bridges/migration/audit_wbtest.mbt)时核对 `migration_digests()`。当前只从 MoonBit 提取单行字节字面量。保留历史摘要，同步更新清单指纹并复跑筛选测试。
- [M19 范围报告](../vscode-extension/test/fixtures/m19/)使用主仓 `examples/compare/` 下的 `ufw-before.v4` 和 `ufw-after.v4`。固定 M10 已登记 `ufw-framework` 家族，但未收录这两份规则。本仓按[主仓 22f268a 的清单](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/22f268a1a9c86242fde2bf9df34ba166f8835980/benchmarks/m10/seen.json)补登记两个保留末尾换行的 LF 摘要，排除改名副本。初筛不读取报告，也无需另行下载规则。
- [M18 样例](../vscode-extension/test/fixtures/m18/)的 22 条规则路径对应 6 个不同摘要，其中 [10-ssh 旧版](../vscode-extension/test/fixtures/m18/10-ssh/before.v4)与 MoonCap 的 `after.v4` 相同，本仓净增 5 个。固定 M10 仅登记这份旧版，尚未包含 `dns-transports`。本仓按[主仓 386e411 的家族](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/386e411c9cdebaacb054f087d2387673b885abc1/benchmarks/m10/seen.json)将 01–06 和 11 归入 `dns-transports`，07–09 归入 `admin-ssh`，10 归入 `rule-order`，包括 [SSH 收窄到 /32](../vscode-extension/test/fixtures/m18/10-ssh/after.v4) 的改名副本。核对交接清单时使用文件原始字节，筛选时统一转为 LF。查询和报告不计入规则摘要。
- [绑定测试](../vscode-extension/test/rangeTrust.test.cjs)把 10-ssh 旧版的 SSH 来源从 `/24` 缩到 `/28`。[本机范围比较](../vscode-extension/test/localRange.test.cjs)只把同一份旧版首行注释的 `Simulated` 换成 `Updated`。两份都保留末尾换行，归入 `rule-order`。即使生成的报告与原件相同，输入的摘要仍要另记。
- [代表包复算测试](../bridges/vscode/engine/range_replay_wbtest.mbt)的四份 OUTPUT 输入归入 `playgrounds-vscode`。左侧保留末尾换行，右侧原文和插入会被跳过的 UDP DROP、UDP ACCEPT 两个变体都以 `COMMIT` 结束，末尾没有换行。修改这四份输入或上面的 SSH 变体时，同步更新 `range_replay_policies()` 并追加新摘要。损坏输入和其他变体也按原家族排除。
- 本仓测试在内存中把 [`input.nft`](../bridges/nftcheck/fixtures/input.nft) 的 SSH 来源从 `192.0.2.0/24` 缩至 `192.0.2.0/30`，保留末尾换行。该变体另计 1 个摘要，登记在 `HISTORY["playgrounds-nftcheck"]` 中。修改生成方式时，同步更新 `nftcheck_narrowed()` 并追加新摘要。
- [本仓 nftables 示例](../bridges/nftcheck/fixtures/)与 [Moon-Nftcheck `93f2d96`](https://github.com/Dieci-Faust/Moon-Nftcheck/tree/93f2d96a88e1390951c3a6df82bae71cd0a964b3/fixtures)共用 `multichain.nft`、`tied.nft` 和 [`after.v4`](../bridges/mooncap/fixtures/after.v4)。两边的 `input.nft` 内容不同，除本仓文件外，另在 `HISTORY["moon-nftcheck"]` 保留上游四份摘要，净增 1 个不同摘要。变体按 `playgrounds-nftcheck` 或 `moon-nftcheck` 排除。初筛只核对家族和摘要，无需检出上游，也不解析 nftables 规则或评判裁决。共享的 `packets.json` 是查询输入，不计入规则摘要。
- [IPSet 示例](../bridges/ipset/example/report.mbt)和[接口条件测试](../bridges/ipset/example/report_wbtest.mbt)在内存生成规则，没有独立的规则文件。另登记双栈归并前后 4 份、跨过丢弃规则的反例 2 份和接口条件测试 2 份。申报为 `playgrounds-ipset` 的变体和这些规则的改名副本都排除。其他内联和生成样例仍需人工复核。
- [Moon-Netpol 联合示例 `5c3ea66`](https://github.com/Dieci-Faust/Moon-Netpol/tree/5c3ea66a9b2b76036e780f4f5cb64b3497c07e6d/examples/playgrounds)使用了 6 份内联 iptables 输入。主示例的多行字符串末尾没有换行，测试中的 5 份均保留末尾换行，包括规则片段和缺少 COMMIT 的反例。默认 DROP 与[已有规则](../bridges/policy/fixtures/access/before.v4)相同，因此新增 5 个不同摘要。后续增加或更改规则时，将实际输入的 LF 摘要追加到 `HISTORY["moon-netpol"]`，同步更新测试中的 `netpol_policies()`，保留原记录。初筛无需检出 Moon-Netpol。

报告的 `screenCommit` 固定 M10 工具来源，`baseCommit` 对应主仓清单起点，`inventorySha256` 绑定所用的 M10 文件和本仓家族及摘要集合。

[合成测试](../scripts/test_screen_holdout.py)的 `local_range_policies()` 直接从 `localRange.test.cjs` 读取单行、兼容 JSON 的双引号字面量、追加内容和替换参数，再核对 VS Code 与 MCP 的两份 8443 原文。若改用其他写法，先核对实际写入文件的字节，再更新提取方式。测试不启动编辑器。

更改、移除或改名时，先把旧版 LF 摘要按原家族追加到 [HISTORY](../scripts/screen_holdout.py)，保留既有记录。核实差异后更新路径与摘要映射的 `FILES_SHA256`、排除集合的 `INVENTORY_SHA256` 和[回归检查](../scripts/test_screen_holdout.py)。升级 M10 时一起核对固定文件和 [CI 检出版本](../.github/workflows/minimal-consumer.yml)。CI 只处理公开文件及临时合成元数据。

IPSet 的 `report.mbt`、`report_wbtest.mbt` 或 `compact.mbt` 内容变化时初筛会停止。运行 `python scripts/check_consumer.py ipset` 核对双栈清单和反例，逐份检查传给解析器的完整规则文本，包含末尾换行。新增摘要追加到 `HISTORY`，同步更新测试里的 `ipset_policies()`、源码摘要 `IPSET_SOURCES_SHA256` 和排除集合摘要，再运行上面的 M10 验收。
