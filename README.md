# Moon-Fwcheck-Playgrounds

[![Mooncakes integrations](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml/badge.svg?branch=main)](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml)

这里是 [Moon-Fwcheck](https://github.com/Dieci-Faust/Moon-Fwcheck) 的下游实验仓。每个实验从 Mooncakes 引入已发布的包，在独立模块里验证跨包调用、报告交换或编辑器集成。主仓保持零第三方依赖。

| 从一个问题开始 | 运行后能看到什么 |
| --- | --- |
| [为什么第 5 行的拒绝没生效？](bridges/minimal-consumer/) | 第 4 行先放行了整个网段。SARIF 把遮蔽诊断关联到原始规则 |
| [地址清单能缩短一半吗？](bridges/ipset/) | IPSet 将 12 项归并成 6 项，40 个样例裁决一致。另一个反例展示了跨过拒绝规则归并的风险 |
| [两版规则都放行 SSH，路径变了吗？](bridges/mooncap/) | MoonCap 解码合成 PCAP，主仓回放同一组查询。第 4 个包从第 6 行放行变为第 8 行放行 |

## 快速运行

安装 [MoonBit](https://www.moonbitlang.com/download/)、Node.js 24+ 和 Python 3.10+，在本仓根目录执行。首次解析依赖时需要访问 Mooncakes，无需克隆主仓。下面三项可单独运行。

```sh
moon -C bridges/minimal-consumer update
python scripts/check_consumer.py
python scripts/check_consumer.py ipset
python scripts/check_consumer.py mooncap
```

脚本核对注册表来源，分别运行 Wasm 和 JS 测试，逐字节比较两端发布构建的输出。P3 还会下载并校验 [v0.3.0 的 CLI](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0)，也可用 `--cli` 指定已有附件。依赖和 CLI 就绪后可离线复现。程序只在本地分析样例，不发包、不操作主机防火墙。

**只用 MoonBit 运行演示**　将以下命令的目录换成 `bridges/ipset` 或 `bridges/mooncap`，可以分别得到归并对照 JSON 或有序查询数组。

```sh
moon -C bridges/minimal-consumer run . --target wasm
```

## 验收和计划

[三平台 CI](.github/workflows/minimal-consumer.yml) 为每个实验单独运行一组作业。[地址清单归并](bridges/ipset/README.md#用自己的清单)与[离线查询转换](bridges/mooncap/README.md#复用离线转换器)还提供读标准输入的 Wasm 命令。

| 阶段 | 进度 | 要验证的问题 |
| --- | --- | --- |
| P0 独立实验环境 | 已建立 | [接手说明](agent.md)、[兼容性记录](docs/compatibility.md)、[开发日志](docs/development-log.md) 和 CI |
| P1 [最小调用方](bridges/minimal-consumer/) | 已实现 | 只依赖 `Dieci-Faust/moon_fwcheck@0.3.0`，能否从规则得到可定位的诊断和路径？ |
| P2 [IPSet](bridges/ipset/) | 已实现 | 归并地址清单后，主仓的裁决、步数和诊断哪些会变？ |
| P3 [MoonCap](bridges/mooncap/) | 已实现 | 合成 PCAP 能否还原有序查询并复现主仓四包比较？ |
| P4 SARIF 汇流 | 已选型 | 用 MoonBit 保留原始数据，以 [Microsoft sarif-tools](https://github.com/microsoft/sarif-tools) 独立对照，检查两侧路径和包序号 |
| P5 VS Code | 计划 | 如何把 `.v4`、`.v6` 诊断准确映射到编辑器位置？ |

各实验独立维护依赖、测试与 CI。正式功能及适用范围以[主仓发布说明](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0)为准。另见 [Mooncakes 接口](https://mooncakes.io/docs/Dieci-Faust/moon_fwcheck) · [在线工作台](https://dieci-faust.github.io/Moon-Fwcheck/) · [本仓许可证](LICENSE)。
