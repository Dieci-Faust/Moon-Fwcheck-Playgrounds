# M18 范围比较样例

从盾牌侧栏选择「打开范围比较报告」，打开任一子目录下的 `report.json`。只需这一份文件。建议先试 [05-budget-7](05-budget-7/report.json)，UDP 53 已证实收回放行，54 仍未知。

| 样例 | 复核要点 |
| --- | --- |
| 01–03 | 同一对 IPv6 UDP 规则，仅 FORWARD 有差异。INPUT 和 OUTPUT 各自在指定范围内等价 |
| 04–06 | 总预算从 6 步增加到 7 步才确认首差。缺少出接口的另一例为整域未知，左右诊断都在第 7 行 |
| 07–09 | 8 个来源 × 4 个目的端口。总步数为 12、13、41 时，未知组合依次为 26、24、0 |
| [10-ssh](10-ssh/report.json) | 用「比较两版」选择同目录的两份规则和 [packets.json](10-ssh/packets.json)，四条样本均相同。固定其余条件比较整个来源范围，仅 `192.0.2.10` 保留放行，其余 255 个来源收回放行 |
| [11-ipv6-wide](11-ipv6-wide/report.json) | 零格预算，未知组合数为 2 的 128 次方 |

## 来源与复现

样例由 [Moon-Fwcheck 386e411](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/386e411c9cdebaacb054f087d2387673b885abc1/examples/compare) 的 [M18](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/386e411c9cdebaacb054f087d2387673b885abc1/docs/m18.md) 交接包提供，沿用 [Apache-2.0](LICENSE)。原包 `playgrounds-m18-386e411.zip` 的 SHA-256 为 `cbaef37cff5f625ffea3e35780a4dad818ac8febd45fa9afe00fb98536d27ee8`。本仓保留了 11 个子目录、预期和许可证的原始字节，改写本说明，并从[原包校验清单](SHA256SUMS.txt)移除了原说明那一行。

01–06 和 11 沿用 `forward-before.v6`、`forward-after.v6`，07–09 沿用 `eth-prefix.v4`、`exclusions.v4`，各自调整查询。10 以 `after.v4` 为旧版，新版将第 8 行 SSH 来源从 `192.0.2.0/24` 缩为 `192.0.2.10/32`。所有样例和派生变体都属于[已见回归](../../../../docs/holdout.md#维护排除记录)。

复现原始输出时，在对应子目录使用上述提交的 CLI，按 [expected.json](expected.json) 中的 `argv` 逐项传参，核对退出码和报告。10 的 [sampled.json](10-ssh/sampled.json) 另用 `compare before.v4 after.v4 packets.json` 生成。预期和校验清单仅供测试，扩展不需要 CLI。
