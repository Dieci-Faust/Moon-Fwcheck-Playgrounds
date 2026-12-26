# 开发日志

## 2026-12-26 · P0 和 P1

- 从远端 `6b82e4f` 起步，保留原有 Beer-Ware 许可证。建立独立模块约定、生成文件忽略规则、[接手说明](../agent.md)与[三平台 CI](../.github/workflows/minimal-consumer.yml)。
- P1 使用合成的六行规则，调用已发布的根包，输出可定位的 SARIF。验收同时核对注册表来源、实际导入、MoonBit 测试及 Wasm 和 JS 发布构建的标准输出。
- Windows 全新注册表和空缓存下安装成功。发布包 `0.3.0.zip` 的 SHA-256 与 Mooncakes 索引一致，为 `9d807a025812f66b75967e858ed1f368bd8f87aa976adfdc076ed88ed1de93d7`。
- Windows 的 `moonc v1.0.0-rc1`、`rc3` 与 WSL Ubuntu 24.04 的 `rc3` 均通过 Wasm 和 JS 各 5 项测试，两端报告逐字节一致。WSL 在线刷新索引超时，复测用了从 Windows 核验后复制的注册表条目及发布包。
- [报告兼容性对照](compatibility.md)选定 Microsoft `sarif-tools 3.0.5`，作为独立可选检查。P1 无需安装它。下一个计划是 P2 双栈 IPSet 实验。
