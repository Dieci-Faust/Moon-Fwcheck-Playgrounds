# 开发日志

## 2026-12-26 · P2 和 P3

- P2 接入 `tc-adventureking/ipset@0.3.4`，以 `cmd/compact` 处理独立的双栈地址清单。示例按族归并，共从 12 项变为 6 项。40 个查询裁决与独立模型一致，追踪从 224 步降至 126 步。诊断与路径会变化，另有跨越拒绝规则的反例。保留主仓的原始分析，未测量性能增益。
- P3 接入 `usagi-star/mooncap@0.1.0`，以 `cmd/queries` 转换离线数据。内存合成 PCAP 与主仓独立四包样例回放结果逐字节一致。固定 CLI 的 SHA-256 为 `9cfbe970609c2362a595ebc93d067b6dc6517fbc13ffdf7d51ca3dcc912423c4`。
- Windows 本地干净副本使用 `moonc v1.0.0-rc1`，P1、P2、P3 分别通过 Wasm、JS 各 5、6、7 项测试。两个 Wasm 命令另通过 21 和 5 组标准输入检查。CI 按模块和操作系统独立运行。下一项为 P4。

## 2026-12-26 · P0 和 P1

- 从远端 `6b82e4f` 起步，保留原有 Beer-Ware 许可证。建立独立模块约定、生成文件忽略规则、[接手说明](../agent.md)与[三平台 CI](../.github/workflows/minimal-consumer.yml)。
- P1 使用合成的六行规则，调用已发布的根包，输出可定位的 SARIF。验收同时核对注册表来源、实际导入、MoonBit 测试及 Wasm 和 JS 发布构建的标准输出。
- Windows 全新注册表和空缓存下安装成功。发布包 `0.3.0.zip` 的 SHA-256 与 Mooncakes 索引一致，为 `9d807a025812f66b75967e858ed1f368bd8f87aa976adfdc076ed88ed1de93d7`。
- Windows 的 `moonc v1.0.0-rc1`、`rc3` 与 WSL Ubuntu 24.04 的 `rc3` 均通过 Wasm 和 JS 各 5 项测试，两端报告逐字节一致。WSL 在线刷新索引超时，复测用了从 Windows 核验后复制的注册表条目及发布包。
- [报告兼容性对照](compatibility.md)选定 Microsoft `sarif-tools 3.0.5`，作为独立可选检查。P1 无需安装它。下一个计划是 P2 双栈 IPSet 实验。
