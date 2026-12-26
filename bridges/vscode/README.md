# P5 · VS Code 能否选中正确的规则？

打开 [unicode.v6](fixtures/unicode.v6)，第 3 行的注释和错误端口各有一个 🌙。期望 `PARSE006` 选中 `BAD🌙`，左端不多选空格，右端不切开表情。打开 [https.v4](fixtures/https.v4)，第 5 行的 `FW001` 应关联到第 4 行先放行的规则。默认查询在第 4 行放行，展开路径可以定位被跳过的第 3 行。

## 安装和试用

1. 从 [GitHub Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml) 成功的运行中下载 `moon-fwcheck-vsix` 并解压，或按下节自行生成。
2. 在 VS Code 桌面版打开「扩展」视图，点右上角 `…`，选择「从 VSIX 安装」，选中 `moon-fwcheck.vsix`。
3. 点左侧盾牌 →「打开示例」。悬停在第 4 或第 5 行对照两条规则，点击侧栏行号来回定位。搜 `192.0.2.10 443` 可找到两条关联规则，点「试用数据」可直接追踪。更多操作见[扩展使用说明](../../vscode-extension/README.md)。

安装包内含分析器，运行时无需额外工具。安装包仅用于实验，未发布到 Marketplace。

0.6.1 起，`moon-fwcheck-vsix` 整包附带[三套演示](../../README.md#选一个演示)。点盾牌侧栏「打开回放报告」，选择 `moon-fwcheck-replay/replay.json` 对照两版规则的首次分歧和停止位置，选择 `moon-fwcheck-policy/policy.json` 核对[范围要求与反例](../policy/)，或选择 `moon-fwcheck-capture/capture.json` 按[原始记录号](../../docs/replay.md#p8-双栈演示)查看 IPv4、IPv6 与 TCP、UDP 混合回放。

扩展 0.5.0 起支持[新增回归回放](../policy/README.md#首个反例和新增回归)。本地执行 `python scripts/regressions.py` 后打开 `_build/regressions/regressions.json`，可分别定位原来就被丢弃的 `.0` 和因本次改动被丢弃的 `.2`。同目录的 `policy.json` 保留原有读取方式。

0.6.0 新增[规则搜索](engine/search.mbt)和[批量追踪](engine/batch.mbt)。前者从已解析规则及词法单元读取明确写出的条件，按原行号返回。后者在同一份规则上追踪单个 JSON 对象或至多 64 项的数组，沿用单包的地址族、入口和坐标约定。单个查询最多 10,000 步，超限时保留未裁决，整批超过 30,000 步请分批提交。

## 在仓库根目录构建

需要 MoonBit、Python 3.10+、Node.js 24.5+ 和 npm。首次使用需能访问 Mooncakes、npm 和主仓发布附件。可用 `--cli PATH_TO_MAIN_WASM` 复用已有 v0.3.0 附件。

```sh
moon -C bridges/vscode update
python scripts/check_consumer.py vscode
```

[验收脚本](../../scripts/check_vscode.py)会在 `vscode-extension/` 中运行 `npm ci --ignore-scripts`，根据锁文件重建开发依赖。输出为 `vscode-extension/_build/moon-fwcheck.vsix`。脚本核对 VSIX 文件清单与内容，并用 v0.3.0 CLI 独立生成两个样例的原始报告，再用 Python 的 UTF-16 编码计算期望位置。Node 测试覆盖原文切片、两种地址族、实际执行顺序、未裁决路径和回放文件校验。

只看 MoonBit 演示可执行 `moon -C bridges/vscode run . --target wasm` 或将后端换为 `js`。两者均调用相同的[分析入口](engine/review.mbt)。

**真实宿主验收**　构建后执行以下命令，先生成四份合成报告，再启动测试。

```sh
python scripts/check_replay.py
python scripts/check_policy.py
python scripts/check_capture.py
python scripts/check_regressions.py
npm --prefix vscode-extension run test:host
```

上述检查通过后，在仓库根目录运行 `python scripts/package_playgrounds.py`。生成的 `_build/Moon-Fwcheck-Playgrounds-0.6.1.zip` 内含安装包、[上手说明](../../docs/quickstart.txt)、许可证、三套合成演示及 `SHA256SUMS`。打包时只收录指定文件，保留已有同名 ZIP。新增回归和完整评审目录留在本地。

Linux 无桌面环境时在 npm 命令前加 `xvfb-run -a`。默认下载固定版 VS Code 1.151.1，也可将 `VSCODE_EXECUTABLE_PATH` 设为已有的 VS Code 可执行文件（Windows 为 `Code.exe`）。[测试程序](../../vscode-extension/test/run.cjs)用全新临时配置和扩展目录安装 VSIX，检查加载位置，再在[实际编辑器](../../vscode-extension/test/host.cjs)核对诊断、双栏选区、跨批第 2 与第 66 条、两类策略证据和过期报告拒绝行为。不会安装到个人配置。

## 坐标约定

| 输入或输出 | 行 | 列与长度 |
| --- | --- | --- |
| 主仓 `span` | 从 1 开始 | `column` 从 1 开始，`length` 按 Unicode 码点计数 |
| 扩展 `range` | 从 0 开始 | `start`、`end` 是行内 UTF-16 码元偏移，左闭右开 |

[坐标模块](coordinates/coordinates.mbt)按原始缓冲区分行，分别查起点 `column − 1` 与终点 `column − 1 + length`。例如 [unicode.v6](fixtures/unicode.v6) 的原始位置为 `(3, 70, 4)`，编辑器选区为第 `2` 行 `[70, 75)`。前一个 🌙 影响起点，第二个 🌙 还会影响长度。

- CRLF 计一次换行，制表符计一个码元。保留组合字符、零宽连接符和引号，不按视觉宽度或字素簇计算。主仓 `cmd/web` 拒绝单独的 CR。
- 通常 VS Code 已消费文件开头的 BOM。仅当 `getText()` 仍以 U+FEFF 开始，才补回入口移除的一个码点，而且只在第一行补一次。
- 主位置、关联位置、每个追踪步骤和停止位置分别映射。保留原始 `span` 便于核对。合法的空选区不会扩大，越界会拒绝整份结果。没有停止位置时不创建跳转。
- [扩展](../../vscode-extension/src/extension.ts)用原文档 URI 和版本绑定结果。打开、编辑后自动检查，旧标记随修改清除。文档关闭或版本变化时丢弃过时结果，切换编辑器后取消旧追踪的跳转。

## 依赖边界

本模块只从 Mooncakes 引入 `Dieci-Faust/moon_fwcheck@0.3.0`，使用根包的 `SourceSpan` 和公开的 [cmd/web.run](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/cmd/web/pkg.generated.mbti)。主仓负责规则解析、分析、单包追踪和输入限制。下游 MoonBit 负责请求与坐标转换，TypeScript 负责文档生命周期和交互。扩展还单独打包 [P7 的策略引擎](../policy/engine/)，两模块不相互导入。安装包附本仓、主仓、MoonBit core、IPSet 与相关参考材料的许可声明。
