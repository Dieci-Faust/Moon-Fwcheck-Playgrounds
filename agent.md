# Moon-Fwcheck-Playgrounds 接手说明

## 当前进度

2026-12-26 已实现 P0–P3。维护者希望证明 MoonBit 社区包能组合成可复现的应用。只有在准确性和审计证据得到验证后，才考虑精简主仓。现阶段保持主仓不变，P2、P3 各自独立运行。下一项计划为 P4 SARIF 汇流，见[兼容性记录](docs/compatibility.md)与[开发日志](docs/development-log.md)。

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
```

| 模块 | 每后端测试 | 重点复核 |
| --- | ---: | --- |
| [P1](bridges/minimal-consumer/) | 5 | `FW001` 第 5 行关联第 4 行，`TRACE001` 在第 4 行放行 |
| [P2](bridges/ipset/) | 6 | 每族 6 项变 3 项、20 次裁决一致、步数 112 → 63。跨过例外合并的反例必须改变裁决 |
| [P3](bridges/mooncap/) | 7 | 主仓 CLI 比较产生 2 个裁决变化、1 个路径变化和 1 个相同。第 4 项第 6 行分歧，第 8 行最终放行 |

每个模块的 Wasm 与 JS 演示输出应逐字节一致。两个标准输入命令单独以 Wasm 验收。P3 首次运行会下载并校验主仓发布的 `main.wasm`，可用 `--cli` 传入已有文件。按提交 SHA 核对 [Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml) 的 3 个实验 × 3 个平台。

## 开发边界

- 根目录用于组织实验。每个实验有自己的 `moon.mod`、用法、合成输入、测试和 CI。P1 只导入主仓根包。验收会检查 `moon tree`，防止上层 `moon.work` 或本地路径替换掉注册表版本。
- 优先用 MoonBit 实现转换、语义判断和关键测试。Python 用于运行检查及独立对照，编辑器交互留给 TypeScript。主仓和其他实验不依赖这里的实现。
- 主仓 [v0.3.0 公开接口](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/pkg.generated.mbti)覆盖解析、分析、单包追踪和报告。批量 `compare`、`verify`、`trace-path` 使用固定版 CLI，避免引用 `internal/`。主仓 [生态约定](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/main/docs/ecosystem.md)说明了语义边界。
- 使用合成或获授权并脱敏的数据，保留方向、顺序、重复项及未裁决原因。避免提交本机绝对路径、原始抓包、工具链缓存和生成物。
- 升级主仓版本时同步核对 `moon.mod`、[版本断言](bridges/minimal-consumer/example/consumer_test.mbt)、[验收脚本](scripts/check_consumer.py)和文档，复跑两个后端。记录行为差异及复现条件。

## 下一步建议

P2 只精简生成策略前的地址清单。不要拿合并后的规则覆盖原始审计输入。P3 的 `queries` 要么逐条保序转换，要么报告错误并拒绝整批。不能把未知记录静默过滤，也不能由记录推断连接状态。若新增输入类型，先补充对应正反样例。

P4 已选 Microsoft `sarif-tools` 作为外部对照，P1 提供可选的 `--sarif-tools` 验收。继续开发时先读[字段保留测试](docs/compatibility.md)，完整保留原始报告。变更阶段状态时同步更新 README 和开发日志。
