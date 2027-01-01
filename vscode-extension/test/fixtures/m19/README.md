# M19 固定连接状态的范围报告

**本地开发候选**保留 [Playgrounds v0.12.0 的四份报告](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/tree/v0.12.0/vscode-extension/test/fixtures/m19)的原始字节，另附三份输入和[离线核对脚本](verify.py)。正式版 ZIP 只有四份报告。只想查看时，用扩展 0.12.0 的「打开范围比较报告」即可。带状态的报告在扩展内只读。

## 离线核对

准备 Python 3.10+、可在命令行直接运行的 `moonrun`、支持 M19 的可信 `main.wasm` 和该构建的独立可信 SHA-256。请先确认脚本与包的来源。包内 `SHA256SUMS` 用来检查文件是否齐全，不能认证包本身。不要用待验 Wasm 自算的值代替可信摘要。

在本目录运行，换成自己的 CLI 路径和 64 位十六进制摘要。也可从其他目录指定脚本路径，CLI 相对路径以启动目录为准。

```sh
python -I verify.py --cli "/path/to/trusted/main.wasm" --sha256 "TRUSTED_SHA256"
```

如需自行构建，请先从可信来源取得 [Moon-Fwcheck 提交 `22f268a1a9c86242fde2bf9df34ba166f8835980`](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/22f268a1a9c86242fde2bf9df34ba166f8835980) 的干净源码归档。在解压后的源码根目录用 MoonBit 1.0.0-rc3 执行 `moon build --target wasm --release cmd/main`。在该可信构建环境中记录 `_build/wasm/release/build/cmd/main/main.wasm` 的 SHA-256，独立交给核对方。脚本不会下载或构建 CLI。

核对成功退出 `0`。下表的退出码属于各次 `compare-range`。脚本先核对 CLI、三份输入和四份报告的摘要，再把已核过的 CLI 与输入字节复制到临时目录。四次标准输出逐字节比较，两次 `trace` 均须退出 `0`，六次标准错误都须为空。原件保持不变。

核对失败退出 `2`。若提示 SHA-256 不符，按文件名核对来源、左右顺序和换行。若首个查询提示 `unexpected range field`，请换用支持 `ctstate` 的构建。旧标签 `v0.3.7` 与上述提交均显示 `0.3.7`，版本号无法区分能力。不要删除状态来绕过错误。

## 结果与边界

两版都从 `filter/INPUT` 进入用户链。旧版第 5 行允许 `ESTABLISHED,RELATED`，新版只允许 `ESTABLISHED`。固定 `RELATED` 后，TCP 80、81 两个组合都从左侧第 5 行的 `ACCEPT` 变成右侧第 2 行的默认 `DROP`。

| 报告 | 预期结果 | 步数 | 退出码 |
| --- | --- | ---: | ---: |
| [related.json](related.json) | `DIFFERENT`，首差格 0，代表包目的端口 80 | 6 | 4 |
| [related-compact.json](related-compact.json) | 同一结果，按左右步骤表分别展开后与默认报告逐字节一致 | 6 | 4 |
| [missing.json](missing.json) | 省略状态，`UNKNOWN`，左右第 5 行均有 `state` 诊断 | 0 | 3 |
| [budget.json](budget.json) | 保留状态但总预算为 5，`UNKNOWN`，右侧第 2 行遇到 `stepBudget` | 5 | 3 |

脚本按[上游回放步骤](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/22f268a1a9c86242fde2bf9df34ba166f8835980/docs/m19.md#回放差异)取格 0 四个下界，固定 IPv4、TCP、`192.0.2.10:42000 → 198.51.100.20:80`、`--ctstate RELATED` 和单侧上限 10000 步。分别对旧、新规则执行 `trace`，用普通报告中的左右完整轨迹核对每个步骤、停止链、坐标和裁决，并检查文件名和诊断。左侧行号依次为 4、5，右侧为 4、5、3、2。状态由查询提供，重现这份样例不能证明线上可达性。

## 来源与许可

以下文件来自[上述提交的 examples/compare](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/22f268a1a9c86242fde2bf9df34ba166f8835980/examples/compare)，保持 Git 原件的 LF 和末尾换行。命令按下表先旧后新传入正斜杠相对路径，路径会写入报告。前两次使用原查询，紧凑版另传 `--format compact-json`。后两次通过标准输入分别传入只删除 `ctstate`、只增加 `maxTotalSteps: 5` 的副本。

| 文件 | SHA-256 |
| --- | --- |
| [旧规则](examples/compare/ufw-before.v4) | `1bd28d7253c6e27a7b13af355f15c882fc8090c08f5a09966a603fb00effbb2d` |
| [新规则](examples/compare/ufw-after.v4) | `30e63ae07992b0f53efca684b807c66b219403b467613503120843af08a93509` |
| [查询](examples/compare/ufw-related.json) | `b274da79e3fa818d206210b4d9649a495c054caf80d3990dc0fe4a6b3093247f` |

输入及报告沿用上游 [Apache-2.0](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/22f268a1a9c86242fde2bf9df34ba166f8835980/LICENSE)。候选包的 `moon-fwcheck-range/LICENSE` 与源码的 `vscode-extension/test/fixtures/m18/LICENSE` 共用原有 CRLF 副本，仅换行与上游不同。脚本与本说明适用 Playgrounds 根目录的 MIT 许可。
