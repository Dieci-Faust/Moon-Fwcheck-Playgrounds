# Dieci-Faust/fwcheck_vscode

供编辑器调用的离线 iptables 追踪、双版预览和 UTF-16 坐标换算。

在自己的 MoonBit 模块中运行 `moon add Dieci-Faust/fwcheck_vscode@0.1.0`。在调用方的 `moon.pkg` 中导入下方包。

```moonbit
import {
  "Dieci-Faust/fwcheck_vscode/engine" @engine,
}
```

在可执行包的 `main.mbt` 中运行示例。

```moonbit
fn main {
  let rules = "*filter\n:INPUT DROP [0:0]\nCOMMIT\n"
  let packet =
    #|{"src":"192.0.2.1","dst":"198.51.100.20","proto":"tcp","sport":42000,"dport":22}
  println(@engine.trace_batch(rules, "ipv4", packet))
}
```

这次查询应在第 2 行按默认策略 DROP。`trace_batch` 支持同族的单个对象或 1–64 项数组，`preview` 接收旧规则、新规则、查询数组原文和地址族。返回 JSON 字符串，使用结果前先检查 `error`。源码范围的行号和 UTF-16 偏移从 0 开始。要安装 VS Code 扩展，请使用 [GitHub Release 中的 VSIX](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/tag/v0.12.0)。

支持 Wasm 和 JS。可用 `moon run . --target wasm` 或 `moon run . --target js` 验证。模块源码采用 MIT 许可证。[完整使用说明与样例](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/v0.9.0/bridges/vscode)。
