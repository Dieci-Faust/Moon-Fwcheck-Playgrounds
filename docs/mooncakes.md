# 三个 Mooncakes 模块的独立验收

三个模块的 **0.2.0** 版均依赖 `Dieci-Faust/moon_fwcheck@0.5.0`，策略另用 `tc-adventureking/ipset@0.3.4`。对应包上架后，按表中链接在独立调用方中执行 `moon add`、核对依赖，再运行 Wasm 和 JS 示例。[旧版安装记录](compatibility.md#mooncakes-下游导入)只覆盖 0.1.0。[VS Code 扩展 0.13.0](../bridges/vscode/README.md#安装和试用)另从 GitHub Releases 安装，历史回放 CLI 保持 v0.3.0。

| 说明与导入路径 | 独立调用方的结果 | 模块测试目录 |
| --- | --- | --- |
| [fwcheck_policy/engine](../bridges/policy/MOONCAKES.md) | 仅 `192.0.2.2/31` 回归 | `engine` |
| [fwcheck_consumer/example](../bridges/minimal-consumer/MOONCAKES.md) | FW001 第 5 行，TRACE001 第 4 行 ACCEPT | `example cases` |
| [fwcheck_vscode/engine](../bridges/vscode/MOONCAKES.md) | 第 2 行默认 DROP | `engine coordinates` |

## 本地候选

在仓外新目录解开来自可信来源且已独立核对 SHA-256 和成员的主包 ZIP 至 `fw/`，复制三份模块源码到 `bridges/`，排除构建、缓存和旧生成文件。用隔离的 MoonBit RC3 环境，预备 IPSet 0.3.4 的索引和缓存。不要改写注册表或正式缓存。

```sh
moon work init fw bridges/policy bridges/minimal-consumer bridges/vscode
moon -C bridges/policy tree --json
moon -C bridges/policy tree --package --target wasm --json
moon -C bridges/policy info --target wasm --target js --frozen . engine
moon -C bridges/policy fmt --check . engine
moon -C bridges/policy check --target wasm --frozen --deny-warn
moon -C bridges/policy test engine --target wasm --frozen --deny-warn
moon -C bridges/policy run . --target wasm --release --frozen --deny-warn
moon -C bridges/policy package --frozen --list
moon -C bridges/policy package --frozen
```

按表替换目录和测试包，目标命令分别跑 wasm、js。只测根包会漏掉子包。检查主包来源为 `fw/`，策略和最小调用方仅导入根包，编辑器另导入 `cmd/web`。本机两端各过 32、9、70 项。用同一工具链重新生成已发布 0.1.0 的接口对照，旧签名均保留。编辑器引擎已有的 `range_report`、`range_packet`、`range_replay`、`range_point_preview`、`range_point_replay` 五项从 0.2.0 起随包提供。

每个 ZIP 在另一空目录单独解包至 `library/`，再放入已核对的主包 `fw/`。在 `caller/` 创建可执行模块，`moon.mod` 仅导入对应的下游 0.2.0，照表中包内说明写入 `moon.pkg`、`main.mbt`。从三者的上级运行 `moon work init fw library caller`，用 `moon -C caller tree --json` 检查两份本地来源，再分别执行 `moon -C caller run . --target wasm --release --deny-warn` 和 JS 对照。逐字节比较输出。

## 正式实装顺序

三个公开模块的八份 `pkg.generated.mbti` 随仓库跟踪。请从 Git 检出和无 Git 元数据的源码归档各打一次包，核对成员和摘要。只运行 `moon info` 无法发现打包时被忽略的文件。

1. 先按最终主包 ZIP 重验以上步骤及 [P10 全部源码摘要](review.md#记录绑定哪些内容)。归档成员或内容变化须复核差异，禁止放宽校验。主包上架后，从新模块用 `moon add Dieci-Faust/moon_fwcheck@0.5.0` 实装，核对索引、下载摘要、解包文件及双端运行。通过后才能推进下游推送。
2. 在没有 `moon.work` 的干净检出中依次运行 `moon -C bridges/policy update`、`python scripts/check_consumer.py policy`、`python -B scripts/check_mooncakes.py policy`。另对 `minimal-consumer` 和 `vscode` 重复。三平台 [CI](../.github/workflows/minimal-consumer.yml)先验证注册表来源和目标测试，再[生成接口、验格式、实际打包和解包调用](../scripts/check_mooncakes.py)。此时只有被测下游使用本地 ZIP。另跑 P10 生成与离线复验。
3. 三个模块分别上架后，各用一个空白调用方按表内说明安装 0.2.0。核对注册表版本、索引与下载 SHA-256，比较已审查的文件内容，确认所有依赖来源为 `registry`，再跑两端示例。工作区覆盖和模拟索引不能作为正式安装证据。
