# P2 · 用 IPSet 精简双栈地址清单

**适用场景**　维护者有一份准备生成规则的地址清单，其中有重复项、相邻网段和需要保留的空隙。用 [IPSet 0.3.4](https://github.com/tc-adventureking/moon-ipset) 归并，再用 [Moon-Fwcheck 0.3.0](https://mooncakes.io/docs/Dieci-Faust/moon_fwcheck) 检验裁决。原始策略保持不动。

## 运行演示

从仓库根目录执行。首次安装可先运行 `moon -C bridges/ipset update`。第一条命令打印完整 JSON，第二条运行两个后端并用 Python 标准库独立复核。

```sh
moon -C bridges/ipset run . --target wasm
python scripts/check_consumer.py ipset
```

[实验代码](example/report.mbt)为两份清单分别生成 `filter/INPUT` 规则。规则连续、都允许 TCP 443，只有源网段不同。链尾默认丢弃。每个地址族取网段内全部 8 个地址和左右各 1 个相邻地址，分别测试端口 443 和 80。源端口固定为 49152。

| 源地址窗口 | CIDR 条数 | 确定且相同的裁决 | 追踪步数合计 | 冗余诊断 |
| --- | ---: | ---: | ---: | --- |
| `192.0.2.8/29` | 6 → 3 | 20/20 | 112 → 63 | 1 条 `FW002` → 0 |
| `2001:db8::8/125` | 6 → 3 | 20/20 | 112 → 63 | 1 条 `FW002` → 0 |

例如，IPv4 清单归并后是 `192.0.2.8/30`、`192.0.2.12/31`、`192.0.2.15/32`。其中 `192.0.2.14` 仍留在允许列表之外。报告的 `byPort` 按 `sources` 顺序列出每个裁决，`checks` 分列已知、未知、不同和步数变化。追踪步数包含跳过、命中和走到链尾，不能换算成实际耗时。

## 用自己的清单

在 PowerShell 中运行以下命令，预期只输出 `192.0.2.8/30`。

```powershell
@("192.0.2.10/31", "192.0.2.8/31", "192.0.2.10/31") | moon -C bridges/ipset run cmd/compact --target wasm
```

在 Bash 中可用文件重定向。

```sh
moon -C bridges/ipset run cmd/compact --target wasm < networks.txt
```

- 只接受同一地址族的 UTF-8 清单，每行一个带显式前缀的网络地址。允许首个 BOM、LF 或 CRLF，忽略空白行。最多 64 KiB、1,024 个物理行。
- 空清单、无效输入、混用地址族和非零主机位均退出 `2`，标准输出为空。`192.0.2.10/24` 会被拒绝，避免把单个主机无意扩展为整个网段。需要该网络时显式传入 `192.0.2.0/24`。
- [`compact`](example/compact.mbt) 只返回 CIDR，不读写主机规则。[命令行](cmd/compact/main.mbt)使用 Wasm 标准输入。库函数与演示同时支持 Wasm、JS。

## 为什么保留主仓的原始分析

`counterexample` 把两条允许规则之间的 `DROP` 显式列为反例。原顺序先放行 `.8/31`，再拒绝 `.10/32`，最后放行 `.10/31`。若把允许项合并到最前面的 `.8/30`，`.10` 会由第 4 行拒绝变为第 3 行放行。

因此只在生成同条件地址清单时归并。审计时应保留规则顺序、原始行号和诊断。主仓已经有[单区间差集](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/analyzer.mbt#L1005-L1045)及[逐条遮蔽判断](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/rule_conflicts.mbt#L85-L162)，本实验没有替换这些逻辑。

[MoonBit 测试](example/consumer_test.mbt)检查主机位、集合差异、空隙、重复归并和反例。[另一个用例](example/report_wbtest.mbt)确保缺失接口时保留未知原因，区分 `REJECT` 和 `DROP`。[Python 对照](../../scripts/check_ipset.py)用 `ipaddress` 计算网段、逐个裁决和步数，并生成固定种子的双栈清单。
