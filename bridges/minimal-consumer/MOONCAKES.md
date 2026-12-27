# Dieci-Faust/fwcheck_consumer

用 Moon-Fwcheck 分析内置的六行 IPv4 规则，输出带源码位置的诊断和单包追踪。

在自己的 MoonBit 模块中运行 `moon add Dieci-Faust/fwcheck_consumer@0.1.0`。在调用方的 `moon.pkg` 中导入下方包。

```moonbit
import {
  "Dieci-Faust/fwcheck_consumer/example" @example,
}
```

在可执行包的 `main.mbt` 中运行示例。

```moonbit
fn main {
  println(@example.report(Sarif))
}
```

SARIF 里应有两项结果。`FW001` 指向被遮蔽的第 5 行，`TRACE001` 显示 TCP 443 在第 4 行放行。传入 `Json` 可查看 JSON 报告。需要分析自己的规则时，直接使用 [Moon-Fwcheck 根包](https://mooncakes.io/docs/Dieci-Faust/moon_fwcheck)。

附带的改编样例保留 `cases/NOTICE` 中的署名和 Apache-2.0 许可。

支持 Wasm 和 JS。可用 `moon run . --target wasm` 或 `moon run . --target js` 验证。模块源码采用 MIT 许可证。[完整使用说明与样例](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/v0.9.0/bridges/minimal-consumer)。
