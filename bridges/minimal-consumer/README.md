# P1 · 从 Mooncakes 调用 Moon-Fwcheck

该模块只依赖 [`Dieci-Faust/moon_fwcheck@0.3.0`](https://mooncakes.io/docs/Dieci-Faust/moon_fwcheck)。单独复制本目录也能构建。以下命令在本目录运行，首次使用先执行 `moon update`。

```sh
moon tree --json
moon run . --target wasm --release
moon run . --target js --release
```

`moon tree` 中主仓包的来源应为 `registry`。JS 需要 Node.js。要在本目录保存结果，可在 Bash 或 PowerShell 7.4+ 中使用 `moon run . --target wasm --release > report.sarif`，这样相对路径 `fixtures/https.v4` 可直接定位到样例。

还可用[五个开源项目的十份规则](cases/)核对 36 条查询。第二个可执行包 [cases](cases/main.mbt) 复用同一依赖，原入口的 SARIF 输出不变。

## 沿一次调用读代码

1. [构建配置](example/moon.pkg)用 `moon tool embed` 将[六行规则](fixtures/https.v4)编入程序。只改样例源文件即可，生成的 `rules.generated.mbt` 不入库。
2. [`report`](example/report.mbt) 解析 IPv4 策略，构造 TCP 查询 `192.0.2.10:49152 → 198.51.100.20:443`，从 `filter/INPUT` 追踪，再把解析诊断、静态诊断和追踪一起交给 `render_report`。
3. [入口](main.mbt)只输出 SARIF。查看 `runs[0].results`，应恰好有两条记录。

| 记录 | 证据 | 预期 |
| --- | --- | --- |
| `FW001` | `locations`、`relatedLocations` | 第 5 行的拒绝被第 4 行的放行遮蔽 |
| `TRACE001` | `properties.outcome`、`properties.stopSpan`、`codeFlows` | 跳过第 3 行，命中第 4 行并放行 |

这里特意保留一条 `error` 诊断。进程成功表示样例完成分析，规则里确实有应当报告的问题。

## 单独跑测试

```sh
moon fmt --check
moon check --target wasm --deny-warn
moon test --target wasm --deny-warn
moon check --target js --deny-warn
moon test --target js --deny-warn
```

[五项 MoonBit 测试](example/consumer_test.mbt)覆盖版本与双栈 CIDR、IPv6 规则与默认策略、接口缺失和不完整输入、JSON 诊断定位、SARIF 查询及有序路径。缺接口时保留 `UncertainMatch`，缺 `COMMIT` 或解析失败时保留 `IncompletePolicy`。

[案例测试](cases/main_wbtest.mbt)另有 3 项，验证停止行和顺序、无效输入及未裁决原因。整仓验收从仓库根目录运行 `python scripts/check_consumer.py`，再运行 `python scripts/check_cases.py`。可选的 [SARIF 对照](../../docs/compatibility.md)不改变本模块的依赖。
