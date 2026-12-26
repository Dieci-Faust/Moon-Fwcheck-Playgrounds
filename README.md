# Moon-Fwcheck-Playgrounds

Experimental integrations, editor plugins, and cross-package prototypes built on [`Dieci-Faust/moon_fwcheck@0.3.0`](https://github.com/Dieci-Faust/Moon-Fwcheck) (`mooncakes.io`).

本仓库是 [Moon-Fwcheck](https://github.com/Dieci-Faust/Moon-Fwcheck) 的**实验性集成与跨仓通信实验场**，用于在不污染主仓零依赖核心的前提下，验证：

1. **主仓 ↔ 下游包通信**：通过 `mooncakes.io` 独立安装并调用 `Dieci-Faust/moon_fwcheck@0.3.0` 公开接口；
2. **编辑器/工具桥接**：基于主仓 JS/Wasm 桥接探索轻量化 IDE 诊断体验；
3. **社区生态联调**：与现有 MoonBit 网络/安全社区包（如 `ipset`、`mooncap`、`moonsarif`）的端到端衔接原型。

## 当前状态

- 状态：**初始化与打样中（WIP）**
- 依赖基线：`Dieci-Faust/moon_fwcheck@0.3.0`
- 原则：所有实验子目录相互独立、自带最小测试与 CI；验证稳定后再回链至主仓文档或孵化为独立副仓（如 `moon-nftcheck`）。

## 规划目录

| 目录 | 定位 | 通信方式 |
| :--- | :--- | :--- |
| `bridges/` | 社区包端到端联调原型（CIDR/IPSet、PCAP 回放、SARIF 汇流） | `moon add Dieci-Faust/moon_fwcheck@0.3.0` |
| `vscode-extension/` | 面向 `.v4`/`.v6` 规则文件的轻量波浪线诊断原型 | 主仓 JS/Wasm 桥接 |

## 关联仓库

- **核心引擎（主仓）**：[Dieci-Faust/Moon-Fwcheck](https://github.com/Dieci-Faust/Moon-Fwcheck) · [在线工作台](https://dieci-faust.github.io/Moon-Fwcheck/) · [Mooncakes 文档](https://mooncakes.io/docs/Dieci-Faust/moon_fwcheck)

---

> 实验基地，欢迎随便拆去借鉴复用；正式生产/评审请以主仓 [Moon-Fwcheck](https://github.com/Dieci-Faust/Moon-Fwcheck) 为准。
