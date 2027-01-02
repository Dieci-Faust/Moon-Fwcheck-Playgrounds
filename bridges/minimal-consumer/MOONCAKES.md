# Dieci-Faust/fwcheck_consumer

用 Moon-Fwcheck 分析内置的六行 IPv4 规则，输出带源码位置的诊断和单包追踪。

**0.2.0** 依赖 `Dieci-Faust/moon_fwcheck@0.5.0`。在 Mooncakes 可查到本版后，从独立的 MoonBit 模块根目录安装并检查依赖来源。

```sh
moon add Dieci-Faust/fwcheck_consumer@0.2.0
moon tree --json
```

确认本模块和依赖均来自 `registry`。在调用方的可执行包中保留 `pkgtype(kind: "executable")`，将下列内容加入 `moon.pkg`。

```moonbit
import {
  "Dieci-Faust/fwcheck_consumer/example" @example,
}

supported_targets = "js+wasm"
```

在同一包的 `main.mbt` 中运行示例。

```moonbit
fn main {
  println(@example.report(Sarif))
}
```

SARIF 里应有两项结果。`FW001` 指向被遮蔽的第 5 行，`TRACE001` 显示 TCP 443 在第 4 行放行。传入 `Json` 可查看 JSON 报告。需要分析自己的规则时，直接使用 [Moon-Fwcheck 根包](https://mooncakes.io/docs/Dieci-Faust/moon_fwcheck)。

附带的改编样例保留 `cases/NOTICE` 中的署名和 Apache-2.0 许可。

在该包目录用 `moon run . --target wasm` 或 `moon run . --target js` 验证。模块源码采用 MIT 许可证。[完整使用说明与样例](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/main/bridges/minimal-consumer)。
