# Moon-Fwcheck-Playgrounds

[![Minimal consumer](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml/badge.svg?branch=main)](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml)

这里是 [Moon-Fwcheck](https://github.com/Dieci-Faust/Moon-Fwcheck) 的下游实验仓。每个实验从 Mooncakes 引入已发布的包，在独立模块里验证跨包调用、报告交换或编辑器集成。主仓保持零第三方依赖。

**从一个问题开始**　[样例第 5 行](bridges/minimal-consumer/fixtures/https.v4#L4-L5)明明为 `192.0.2.10` 写了 `DROP`，为什么模拟的 HTTPS 请求仍被放行？第 4 行先放行了整个 `192.0.2.0/24`。下面的程序会同时给出遮蔽诊断、关联位置和逐步追踪。

## 快速运行

安装 [MoonBit](https://www.moonbitlang.com/download/)，在本仓根目录执行。首次解析依赖时需要访问 Mooncakes，无需克隆主仓。

```sh
moon -C bridges/minimal-consumer update
moon -C bridges/minimal-consumer run . --target wasm
```

标准输出是一份 SARIF 2.1.0 报告。`FW001` 指向第 5 行并关联第 4 行，`TRACE001` 记录跳过第 3 行、在第 4 行 `ACCEPT`。样例仅离线处理合成输入。详见[最小调用方](bridges/minimal-consumer/README.md)。

## 验收和计划

装有 Node.js 和 Python 3.10+ 时，运行 `python scripts/check_consumer.py`。脚本核对注册表来源和公开导入，分别测试 Wasm、JS，并逐字节比较两端输出。[三平台 CI](.github/workflows/minimal-consumer.yml) 使用相同入口。

| 阶段 | 进度 | 要验证的问题 |
| --- | --- | --- |
| P0 独立实验环境 | 已建立 | [接手说明](agent.md)、[兼容性记录](docs/compatibility.md)、[开发日志](docs/development-log.md) 和 CI |
| P1 [最小调用方](bridges/minimal-consumer/) | 已实现 | 只依赖 `Dieci-Faust/moon_fwcheck@0.3.0`，能否从规则得到可定位的诊断和路径？ |
| P2 IPSet | 计划 | 双栈地址边界与非零主机位的处理有何差异？ |
| P3 MoonCap | 计划 | 合成 PCAP 能否还原有序查询并复现主仓四包比较？ |
| P4 SARIF 汇流 | 已选型 | 用 MoonBit 保留原始数据，以 [Microsoft sarif-tools](https://github.com/microsoft/sarif-tools) 独立对照，检查两侧路径和包序号 |
| P5 VS Code | 计划 | 如何把 `.v4`、`.v6` 诊断准确映射到编辑器位置？ |

各实验独立维护依赖、测试与 CI。正式功能及适用范围以[主仓发布说明](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0)为准。另见 [Mooncakes 接口](https://mooncakes.io/docs/Dieci-Faust/moon_fwcheck) · [在线工作台](https://dieci-faust.github.io/Moon-Fwcheck/) · [本仓许可证](LICENSE)。
