# Moon-Fwcheck-Playgrounds

[![Mooncakes integrations](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml/badge.svg?branch=main)](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml)

这里是 [Moon-Fwcheck](https://github.com/Dieci-Faust/Moon-Fwcheck) 的下游实验仓。每个实验从 Mooncakes 引入已发布的包，在独立模块里验证跨包调用、报告交换或编辑器集成。主仓保持零第三方依赖。

## 从 PCAP 或 PCAPNG 回放双栈流量

在仓库根目录运行 66 条合成 Ethernet II 记录的离线演示。需要 MoonBit、Python 3.10+、Node.js 24.5+，首次使用需要下载固定依赖。

```sh
python scripts/replay.py --demo-capture
python scripts/replay.py --offline --verify _build/capture
```

用 VS Code 扩展 0.4.0 执行 `Moon-Fwcheck: Open Replay Report`，选择 `_build/capture/capture.json`。第 2 条是 IPv6 UDP 53，从放行变为丢弃。第 66 条是 IPv4 TCP 22，两版都放行，命中位置从第 6 行移到第 8 行。它们分属两个批次，界面保留原始记录号。

支持 1–256 条、最多 1 MiB 的离线文件。仅接受指定容器、链路与未分片 IPv4/IPv6 TCP、UDP。遇到不支持或损坏的记录时整份拒绝。详见[输入限制与自己的抓包用法](docs/replay.md#使用自己的输入)。也可从[同一次 CI](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml) 下载 `moon-fwcheck-vsix` 和 `moon-fwcheck-capture`。

## 四包都没变，管理网的 SSH 还符合要求吗？

把 SSH 的来源从 `192.0.2.0/24` 缩到 `/25` 后，四个样例包的裁决和路径都没变。管理网样例来自 `.10`。当要求写明整个 `/24` 都应放行时，范围验证找到了第一个反例 `.128`。IPSet 计算出原先符合、现在违反的网段是 `192.0.2.128/25`。

```sh
python scripts/policy.py
```

演示特意保留一次违反，**报告生成成功并返回退出码 4**。在 VS Code 执行 `Moon-Fwcheck: Open Replay Report`，选择 `_build/policy/policy.json`。展开第一项，查看旧版第 8 行放行和新版第 3 行默认丢弃。也可从同一次 [Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml) 下载并解压 `moon-fwcheck-vsix` 和 `moon-fwcheck-policy`。

[策略要求格式、退出码与复验](bridges/policy/) · [安装扩展](bridges/vscode/README.md#安装和试用)

## 从抓包到两版规则的差异

一个 SSH 包在修改前后都被放行，依据从第 6 行变成了第 8 行。用 MoonBit、Python 3.10+ 和 Node.js 24.5+ 在仓库根目录运行合成演示。

```sh
python scripts/replay.py
```

MoonCap 解码四个合成包，Moon-Fwcheck 逐包比较两版策略，SARIF 工具合并并核对证据。安装[扩展](bridges/vscode/README.md#安装和试用)后，执行 `Moon-Fwcheck: Open Replay Report`，选择 `_build/replay/replay.json`，展开第 4 个包，点击「首次分歧」或「停止位置」对照两侧源码。

[回放指南与自定义输入](docs/replay.md) · [下载同次构建的 VSIX 和演示包](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml)

## 独立实验

| 从一个问题开始 | 运行后能看到什么 |
| --- | --- |
| [为什么第 5 行的拒绝没生效？](bridges/minimal-consumer/) | 第 4 行先放行了整个网段。SARIF 把遮蔽诊断关联到原始规则 |
| [地址清单能缩短一半吗？](bridges/ipset/) | IPSet 将 12 项归并成 6 项，40 个样例裁决一致。另一个反例展示了跨过拒绝规则归并的风险 |
| [两版规则都放行 SSH，路径变了吗？](bridges/mooncap/) | MoonCap 解码合成 PCAP，主仓回放同一组查询。第 4 个包从第 6 行放行变为第 8 行放行 |
| [合并后的 SARIF 格式合法，路径还在吗？](bridges/sarif/) | 合并双版比较与静态分析，保留 3 个 run、14 条结果。删掉一条路径仍能通过格式校验，`--verify` 会检出差异 |
| [VS Code 能选中正确的规则吗？](bridges/vscode/) | 在 `.v4`、`.v6` 缓冲区检查规则，点到关联位置或追踪步骤。即使前面有 🌙，错误端口 `BAD🌙` 也能被完整选中 |
| [哪些地址从符合变成违反？](bridges/policy/) | 根据独立声明验证两版规则，核对分区并排除旧版违反、旧版未裁决的地址，再回放每条要求的代表包 |

## 快速运行

安装 [MoonBit](https://www.moonbitlang.com/download/)、Node.js 24.5+（含 npm）和 Python 3.10+，在本仓根目录执行。首次解析依赖时需要访问 Mooncakes，无需克隆主仓。下面六项可单独运行。只想试用插件可直接[安装 VSIX](bridges/vscode/README.md#安装和试用)。

```sh
moon -C bridges/minimal-consumer update
python scripts/check_consumer.py
python scripts/check_consumer.py ipset
python scripts/check_consumer.py mooncap
python scripts/check_consumer.py sarif
python scripts/check_consumer.py vscode
python scripts/check_consumer.py policy
```

脚本核对注册表来源，分别运行 Wasm 和 JS 测试，逐字节比较两端发布构建的输出。P3–P5 和端到端验收还会下载并校验 [v0.3.0 的 CLI](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0)，也可用 `--cli` 指定已有附件。P5 通过 `npm ci` 安装构建依赖，生成 `vscode-extension/_build/moon-fwcheck.vsix`。端到端验收分别运行 `python scripts/check_replay.py`、`python scripts/check_policy.py` 和 `python scripts/check_capture.py`。程序只在本地分析样例，不发包、不操作主机防火墙。

**只用 MoonBit 运行演示**　将以下命令的目录换成 `bridges/ipset`、`bridges/mooncap`、`bridges/sarif` 或 `bridges/vscode`，可以分别得到归并对照 JSON、有序查询数组、合并报告或带编辑器选区的诊断与路径。

```sh
moon -C bridges/minimal-consumer run . --target wasm
```

## 验收和计划

[三平台 CI](.github/workflows/minimal-consumer.yml) 为每个实验单独运行一组作业。[地址清单归并](bridges/ipset/README.md#用自己的清单)、[离线查询转换](bridges/mooncap/README.md#复用离线转换器)与 [SARIF 合并和核对](bridges/sarif/README.md#合并与核对)还提供读标准输入的 Wasm 命令。

| 阶段 | 进度 | 要验证的问题 |
| --- | --- | --- |
| P0 独立实验环境 | 已建立 | [接手说明](agent.md)、[兼容性记录](docs/compatibility.md)、[开发日志](docs/development-log.md) 和 CI |
| P1 [最小调用方](bridges/minimal-consumer/) | 已实现 | 只依赖 `Dieci-Faust/moon_fwcheck@0.3.0`，能否从规则得到可定位的诊断和路径？ |
| P2 [IPSet](bridges/ipset/) | 已实现 | 归并地址清单后，主仓的裁决、步数和诊断哪些会变？ |
| P3 [MoonCap](bridges/mooncap/) | 已实现 | 合成 PCAP 能否还原有序查询并复现主仓四包比较？ |
| P4 [SARIF 汇流](bridges/sarif/) | 已实现 | 用 MoonBit 和社区 JSON Schema 包，能否在合并后核对完整路径、关联位置和包序号？ |
| P5 [VS Code](bridges/vscode/) | 已实现 | 主仓的码点列如何准确映射到编辑器的 UTF-16 选区？[安装包与操作](vscode-extension/) |
| P6 [双版回放](docs/replay.md) | 已实现 | 同一批离线查询能否复核到两侧的具体规则，并在源文件已变化时阻止过期跳转？ |
| P7 [策略验证与反例回放](bridges/policy/) | 已实现 | 样本之外的哪些地址违反要求？能否把反例定位回两侧规则并保留未裁决原因？ |
| P8 [双栈离线输入](docs/replay.md#p8-双栈演示) | 已实现 | 从 PCAP 和 PCAPNG 提取混合五元组后，能否跨批次准确还原原始记录号和两版路径？ |

各实验独立维护依赖、测试与 CI。正式功能及适用范围以[主仓发布说明](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0)为准。另见 [Mooncakes 接口](https://mooncakes.io/docs/Dieci-Faust/moon_fwcheck) · [在线工作台](https://dieci-faust.github.io/Moon-Fwcheck/) · [本仓许可证](LICENSE)。
