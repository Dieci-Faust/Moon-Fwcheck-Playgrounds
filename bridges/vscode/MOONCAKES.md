# Dieci-Faust/fwcheck_vscode

供编辑器调用的离线 iptables 追踪、双版预览、范围报告复核和 UTF-16 坐标换算。

**0.2.0** 依赖 `Dieci-Faust/moon_fwcheck@0.5.0`。在 Mooncakes 可查到本版后，从独立的 MoonBit 模块根目录安装并检查依赖来源。

```sh
moon add Dieci-Faust/fwcheck_vscode@0.2.0
moon tree --json
```

确认本模块和依赖均来自 `registry`。在调用方的可执行包中保留 `pkgtype(kind: "executable")`，将下列内容加入 `moon.pkg`。

```moonbit
import {
  "Dieci-Faust/fwcheck_vscode/engine" @engine,
}

supported_targets = "js+wasm"
```

在同一包的 `main.mbt` 中运行示例。

```moonbit
fn main {
  let rules = "*filter\n:INPUT DROP [0:0]\nCOMMIT\n"
  let packet =
    #|{"src":"192.0.2.1","dst":"198.51.100.20","proto":"tcp","sport":42000,"dport":22}
  println(@engine.trace_batch(rules, "ipv4", packet))
}
```

这次查询应在第 2 行按默认策略 DROP。`trace_batch` 支持同族的单个对象或 1–64 项数组，`preview` 接收旧规则、新规则、查询数组原文和地址族。返回 JSON 字符串，使用结果前先检查 `error`。源码范围的行号和 UTF-16 偏移从 0 开始。

用 `range_report` 读取 `compare-range` 报告。`range_packet`、`range_replay` 分别提取和复算代表包，`range_point_preview`、`range_point_replay` 用于矩阵中的所选包。带 `ctstate` 的报告只读。VS Code 扩展另从 [GitHub Releases](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases) 选择 v0.13.0 的 VSIX 安装。

在该包目录用 `moon run . --target wasm` 或 `moon run . --target js` 验证。模块源码采用 MIT 许可证。[完整使用说明与样例](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/main/bridges/vscode)。
