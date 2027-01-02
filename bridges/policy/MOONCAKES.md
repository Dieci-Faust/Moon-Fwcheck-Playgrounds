# Dieci-Faust/fwcheck_policy

用 Moon-Fwcheck 的两版 IPv4 TCP 验证报告计算来源网段的违反、回归与放行变化。

**0.2.0** 依赖 `Dieci-Faust/moon_fwcheck@0.5.0` 和 `tc-adventureking/ipset@0.3.4`。在 Mooncakes 可查到本版后，从独立的 MoonBit 模块根目录安装并检查依赖来源。

```sh
moon add Dieci-Faust/fwcheck_policy@0.2.0
moon tree --json
```

确认本模块和依赖均来自 `registry`。在调用方的可执行包中保留 `pkgtype(kind: "executable")`，将下列内容加入 `moon.pkg`。

```moonbit
import {
  "Dieci-Faust/fwcheck_policy/engine" @engine,
}

supported_targets = "js+wasm"
```

在同一包的 `main.mbt` 中运行示例。

```moonbit
fn main {
  println(@engine.example().stringify())
}
```

示例输出 `{"regressed":["192.0.2.2/31"]}`。`project`、`select_regressions`、`review_summary` 接收要求、旧版及新版验证报告三个 JSON 字符串。`project_for_editor` 还需要旧、新规则原文，返回投影、违反来源和放行变化。解析返回值后先检查 `error`。区间计算和默认策略核对不能替代完整的命令行范围复验。

改编自 Moon-Fwcheck 的示例规则保留 `fixtures/LICENSE` 中的 Apache-2.0 许可。

在该包目录用 `moon run . --target wasm` 或 `moon run . --target js` 验证。模块源码采用 MIT 许可证。[完整使用说明与样例](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/main/bridges/policy)。
