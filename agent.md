# Moon-Fwcheck-Playgrounds 接手说明

## 当前进度

2026-12-26 已实现 P0–P8。维护者希望证明 MoonBit 社区包能组合成可复现的应用。只有在准确性和审计证据得到验证后，才考虑精简主仓。现阶段保持主仓不变，六个实验各自独立运行。[P6 双版回放](docs/replay.md)串联 P3、P4、P5。[P7 策略验证](bridges/policy/)把范围验证的反例交回 P6，优先检查明确的策略要求。[P8 离线回放](docs/replay.md#p8-双栈演示)扩展 P3 和 P6 的输入与分批，P7 保持独立的输入范围。见[兼容性记录](docs/compatibility.md)与[开发日志](docs/development-log.md)。

## 接手时先跑

在仓库根目录执行。注册表缺少固定版本时，在对应实验目录运行 `moon update`。

```sh
git status --short --branch
git log -1 --oneline
moon version --all
node --version
python --version
python scripts/check_consumer.py
python scripts/check_consumer.py ipset
python scripts/check_consumer.py mooncap
python scripts/check_consumer.py sarif
python scripts/check_consumer.py vscode
python scripts/check_consumer.py policy
python scripts/check_replay.py
python scripts/check_policy.py
python scripts/check_capture.py
```

| 模块 | 每后端测试 | 重点复核 |
| --- | ---: | --- |
| [P1](bridges/minimal-consumer/) | 5 | `FW001` 第 5 行关联第 4 行，`TRACE001` 在第 4 行放行 |
| [P2](bridges/ipset/) | 6 | 每族 6 项变 3 项、20 次裁决一致、步数 112 → 63。跨过例外合并的反例必须改变裁决 |
| [P3 与 P8](bridges/mooncap/) | 21 | 主仓 CLI 比较产生 2 个裁决变化、1 个路径变化和 1 个相同。第 4 项第 6 行分歧，第 8 行最终放行 |
| [P4](bridges/sarif/) | 11 | 3 个 run 含 7、4、3 条结果，保留 8 条追踪和 4 处关联位置。删掉 `codeFlows` 仍符合 Schema，但 `--verify` 必须退出 1 |
| [P5、P6 与 P8](bridges/vscode/) | 19 | `unicode.v6` 选中 `BAD🌙`。双版回放时第 4 个包在第 6 行分歧，分别停在第 6、8 行。另有 20 项 Node 测试和[真实安装包测试](vscode-extension/test/host.cjs) |
| [P7 策略验证](bridges/policy/) | 11 | P3 四包在本例两版上均相同。范围验证发现 `192.0.2.128/25` 回归，反例在第 8 行分歧，旧第 8 行放行、新第 3 行默认丢弃 |

每个模块的 Wasm 与 JS 演示输出应逐字节一致。三个标准输入命令单独以 Wasm 验收。P3–P5 首次运行会[下载并校验主仓发布的 `main.wasm`](scripts/fwcheck_cli.py)，可用 `--cli` 传入已有文件。P4 的报告与对应规则会保存在 `bridges/sarif/_build/reports/`。

维护者已确认从 P4 起各阶段沿用当前交付流程。完成本地验收后推送本仓 `main`，按提交 SHA 核对 [Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml)。当前应有 6 个实验 × 3 个平台，P6–P8 端到端验收在三个 `vscode` 作业内执行。Ubuntu 的 P4 还须通过 Microsoft `sarif-tools` 对照，P8 另用 dpkt 1.9.8 交叉验证。核对宿主测试和 `moon-fwcheck-vsix`、`moon-fwcheck-replay`、`moon-fwcheck-policy`、`moon-fwcheck-capture` 四份产物。未发布到扩展市场。

## 开发边界

- 根目录用于组织实验。每个实验有自己的 `moon.mod`、用法、合成输入、测试和 CI。P1 只导入主仓根包。验收会检查 `moon tree`，防止上层 `moon.work` 或本地路径替换掉注册表版本。
- 优先用 MoonBit 实现转换、语义判断和关键测试。Python 用于运行检查及独立对照，编辑器交互留给 TypeScript。主仓和其他实验不依赖这里的实现。
- 主仓 [v0.3.0 公开接口](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/pkg.generated.mbti)覆盖解析、分析、单包追踪和报告。批量 `compare`、`verify`、`trace-path` 使用固定版 CLI，避免引用 `internal/`。主仓 [生态约定](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/main/docs/ecosystem.md)说明了语义边界。
- 使用合成或获授权并脱敏的数据，保留方向、顺序、重复项及未裁决原因。避免提交本机绝对路径、原始抓包、工具链缓存和生成物。
- 升级主仓版本时同步核对 `moon.mod`、[版本断言](bridges/minimal-consumer/example/consumer_test.mbt)、[验收脚本](scripts/check_consumer.py)和文档，复跑两个后端。记录行为差异及复现条件。

## 各实验注意事项

P2 只精简生成策略前的地址清单。不要拿合并后的规则覆盖原始审计输入。P3 的 `queries` 要么逐条保序转换，要么报告错误并拒绝整批。不能把未知记录静默过滤，也不能由记录推断连接状态。若新增输入类型，先补充对应正反样例。

P4 保留完整 run，禁止用外部对照产生的合并件覆盖原件。变更固定样例时用同一版本 CLI 在 `bridges/sarif` 下重新生成 `fixtures/compare.json`，保留相对 URI。OASIS Schema 保留原始字节及[声明](bridges/sarif/schema/NOTICE.md)。不要提交本机报告或 `*.generated.mbt`。

P5 的 [MoonBit 入口](bridges/vscode/engine/review.mbt)另调用主仓 `cmd/web`。它会移除一个开头 BOM，只有缓冲区中仍存在的 BOM 需要在第一行补回。起止位置都按原文逐码点换算为 UTF-16，不能将主仓长度直接加到起始偏移上。主位置、关联位置和追踪跳转均用这一套映射，保留文档 URI、版本和执行次序。

P5 使用 Node 24.5+，默认验收会以锁文件重建开发依赖并输出 `vscode-extension/_build/moon-fwcheck.vsix`。改动交互后运行 `npm --prefix vscode-extension run test:host`，可设 `VSCODE_EXECUTABLE_PATH` 指定本机可执行文件。使用临时配置和独立扩展目录，以编辑器实际选中的文本验收。保留两个显式 `onLanguage` 激活事件，避免必须先手动执行命令。变更阶段状态时同步更新 README、兼容性记录和开发日志。

P6 用 `python scripts/replay.py` 生成 `_build/replay/`，用 `python scripts/check_replay.py` 生成宿主测试依赖的 `_build/replay-demo/`。改动回放时先跑两个脚本，再跑宿主测试。不要覆盖已有报告。快照、查询和报告按原始字节计算摘要。改动格式时一并核对[生成器](scripts/replay.py)、[加载器](vscode-extension/src/bundle.ts)与 [MoonBit 复算](bridges/vscode/engine/replay.mbt)。主仓 CLI 的退出码 3 表示未裁决，应保留完整路径和原因。界面跳转只使用复算得到的坐标，拒绝过期文件及未保存的编辑。

P7 用 `python scripts/policy.py` 生成 `_build/policy/`，用 `python scripts/policy.py --offline --verify _build/policy` 复验。示例刻意验证失败一项，两者都应返回 4。新版全部符合返回 0，仅有未知和符合返回 3，输入或复验错误返回 2。[验收脚本](scripts/check_policy.py)自身成功返回 0，生成宿主必需的 `_build/policy-demo/`。跑真实宿主前同时准备 P6、P7、P8 三个演示包。

P7 的要求独立于规则和捕获流量。只在固定目的 IPv4、TCP 端口和 INPUT 入口的单项要求内用 IPSet 算源地址集合。旧版违反和未裁决都不能算进已确认的新回归。保留 `NO_ACCEPT` 与精确裁决的区别、未知原因和裸规则的隐式默认策略提示。主仓 `cmd/web` 不提供完整范围验证。扩展复核[地址集合](bridges/policy/engine/project.mbt)和[代表包双侧路径](scripts/policy-review.mjs)，完整分区需运行上述 `--verify`。调整包格式须同步生成器、两层清单、独立样例验收、插件与宿主测试。

P8 用 `python scripts/replay.py --demo-capture` 生成 `_build/capture/capture.json`，[验收脚本](scripts/check_capture.py)生成宿主测试所需的 `_build/capture-demo/`。用 `--verify DIR` 复算报告，可加 `--pcap FILE` 从本地原件重新解码并逐条核对五元组。不要将五元组相同理解为原始文件相同。注意 PCAPNG 单节及 EPB 限制，详见[解析边界](bridges/mooncap/README.md#复用离线转换器)。

按 IPv4、IPv6 顺序各自保序分批，每批至多 64 条。顶层 `capture.json` 的 `records` 从 1 开始，子批 SARIF 的 `packetIndex` 从 0 开始。界面按映射还原全局顺序。演示第 2 条（IPv6 UDP，第三批）和第 66 条（IPv4 TCP，第二批）局部下标都是 0，必须分别跳到第 3/3 行和第 6/8 行。不要把第二批的记录号直接加 64。修改格式时同时复测小型 IPv4/TCP 的 v1、P7 以及 v2 的单批与多批。保留错号、跨批快照不一致、其他批次未保存编辑和末批失败不交付的反例。
