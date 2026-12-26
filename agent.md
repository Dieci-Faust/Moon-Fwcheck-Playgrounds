# Moon-Fwcheck-Playgrounds 接手说明

## 当前进度

2026-12-26 已完成 P0 仓库初始化和 P1 最小调用方。当前只有 [`bridges/minimal-consumer`](bridges/minimal-consumer/) 是可运行实验。下一个计划是 P2 IPSet。P3 至 P5 的试验记录和选型见[兼容性记录](docs/compatibility.md)，项目状态以 [README](README.md) 和[开发日志](docs/development-log.md)为准。

## 接手时先跑

在仓库根目录执行。首次安装或注册表缺少固定版本时，在验收前运行 `moon -C bridges/minimal-consumer update`。

```sh
git status --short --branch
git log -1 --oneline
moon version --all
node --version
python --version
python scripts/check_consumer.py
```

预期 Wasm 与 JS 各通过 5 项测试，两份发布构建输出完全一致。`FW001` 第 5 行关联第 4 行，`TRACE001` 在第 4 行放行。单独调试可按[调用方说明](bridges/minimal-consumer/README.md)操作。托管结果按提交 SHA 查看 [Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml) 的三个作业。

## 开发边界

- 根目录用于组织实验。每个实验有自己的 `moon.mod`、用法、合成输入、测试和 CI。P1 只导入主仓根包。验收会检查 `moon tree`，防止上层 `moon.work` 或本地路径替换掉注册表版本。
- 优先用 MoonBit 实现转换、语义判断和关键测试。Python 用于运行检查及独立对照，编辑器交互留给 TypeScript。主仓和其他实验不依赖这里的实现。
- 主仓 [v0.3.0 公开接口](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/pkg.generated.mbti)覆盖解析、分析、单包追踪和报告。批量 `compare`、`verify`、`trace-path` 使用固定版 CLI，避免引用 `internal/`。主仓 [生态约定](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/main/docs/ecosystem.md)说明了语义边界。
- 使用合成或获授权并脱敏的数据，保留方向、顺序、重复项及未裁决原因。避免提交本机绝对路径、原始抓包、工具链缓存和生成物。
- 升级主仓版本时同步核对 `moon.mod`、[版本断言](bridges/minimal-consumer/example/consumer_test.mbt)、[验收脚本](scripts/check_consumer.py)和文档，复跑两个后端。记录行为差异及复现条件。

## 下一步建议

P2 单独建立 `bridges/ipset/`，先对照 `tc-adventureking/ipset@0.3.4` 的双栈网段边界。用 `192.0.2.10/24` 区分默认严格输入和归一化输入，分别写出预期。集合关系只说明地址范围，规则裁决仍由 Moon-Fwcheck 计算。

P4 已选 Microsoft `sarif-tools` 作为外部对照，P1 提供可选的 `--sarif-tools` 验收。继续开发时先读[字段保留测试](docs/compatibility.md)，完整保留原始报告。变更阶段状态时同步更新 README 和开发日志。
