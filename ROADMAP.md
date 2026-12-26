# Moon-Fwcheck-Playgrounds 路线图

[运行演示](README.md) · [开发交接](agent.md) · [兼容性实测](docs/compatibility.md) · [开发日志](docs/development-log.md)

目标是让别人能用已发布的 MoonBit 社区包，独立复现一次规则变更、找到受影响的地址，并回到两版规则核对原因。主仓继续负责规则语义，Playgrounds 负责验证包之间的协作。

**P0–P10 已实现。** [体验维护 #2](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/issues/2) 跟踪首次使用和离线复验反馈。[P11 公共拓展包 #1](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/issues/1) 等待第二个独立调用方。

## 已有能力

| 阶段 | 可以复现的结果 | 证据 |
| --- | --- | --- |
| P0–P1 独立调用 | 从 Mooncakes 拉取主仓根包，在 Wasm 和 JS 输出相同的诊断和追踪 | [最小调用方](bridges/minimal-consumer/) · [三平台 CI](.github/workflows/minimal-consumer.yml) |
| P2–P3 地址和查询 | 将双栈地址清单从 12 项缩到 6 项，保留归并改变裁决的反例。解码合成 PCAP，按序比较四个包 | [IPSet](bridges/ipset/) · [MoonCap](bridges/mooncap/) |
| P4–P5 证据和定位 | 发现通过 Schema 校验却丢失追踪的报告，在 VS Code 准确选中含非 BMP 字符的原文 | [SARIF](bridges/sarif/) · [坐标约定](bridges/vscode/README.md#坐标约定) |
| P6 双版回放 | 区分裁决变化和路径变化，复算报告后定位两侧规则 | [四包演示](docs/replay.md) |
| P7 策略验证 | 四个样本都没变化时，仍能从独立要求找出失去 SSH 权限的半个网段 | [范围与反例](bridges/policy/) |
| P8 双栈离线输入 | 从 PCAP 或 PCAPNG 提取查询，分批后按原记录号找回两版路径 | [66 条演示](docs/replay.md#p8-双栈演示) · [P8 验收](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/51960804372) |
| P9 新增回归回放 | 保留新版首个反例，另选每项要求中原本符合、新版违反的最小源地址，复算两侧路径 | [四地址演示](bridges/policy/README.md#首个反例和新增回归) · [P9 验收](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/51963992917) |
| P10 可复现的变更评审 | 从可信输入独立重建，核对程序、工具和证据摘要。接收端用同次下载的 VSIX 打开演示 | [跨机评审](docs/review.md) · [首版验收](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/runs/51966609435) |

## P9 回放新增回归

**哪个包能直接证明这次改动让原本符合的地址违反了要求？** [四地址样例](bridges/policy/README.md#首个反例和新增回归)的两版都违反同一条要求。P7 选出的新版首个反例 `.0` 一直被丢弃。IPSet 算出的回归范围是 `192.0.2.2/31`。运行 `python scripts/regressions.py` 后在扩展 0.5.0 打开 `_build/regressions/regressions.json`，点开 `.2`，可见旧版第 3 行放行、新版第 2 行默认丢弃。

### 实施顺序

| 步骤 | 已交付 | 验收结果 |
| --- | --- | --- |
| P9.1 固定预期 | [逐地址对照](scripts/check_policy.py)手写每个地址的两版预期，再核对范围和路径 | P7 仍选 `.0`，回归只有 `.2` 和 `.3` |
| P9.2 本地复验 | [MoonBit 选包](bridges/policy/engine/project.mbt)复用 P6 双版回放。[独立入口](scripts/regressions.py)和清单关联 P7 包与新增证据 | 每条有回归的要求都能定位一个确切地址。换目录复验一致，要求遗漏、索引错配、选包错误或伪造路径都被拒绝 |
| P9.3 编辑器复核 | 在现有视图中区分「新版首个反例」和「新增回归」，保留 P7 v1 的读取方式 | [安装 VSIX 后](vscode-extension/test/host.cjs)分别核对 `.0` 和 `.2` 的实际选区。过期文件禁止跳转，旧报告仍可打开 |

P9.2 可用 `python scripts/check_regressions.py` 独立验收。沿用 [P7 输入范围](bridges/policy/README.md#自定义要求)和固定验证器，公共 CI 产物仍为四份。P8 的 IPv6 和 UDP 支持限于样本回放。

### 如何判定

每项要求单独计算 `regressed = 旧版确定符合的源地址 ∩ 新版确定违反的源地址`。目的地址、协议、端口、入口和预期保持不变。下表先按单个地址判断，再汇总到要求。

| 旧版 | 新版 | 证据应表达的结论 |
| --- | --- | --- |
| 符合 | 违反 | 确认新增回归，纳入选包范围 |
| 违反 | 违反 | 既有违反，仍计入新版违反 |
| 未裁决 | 违反 | 新版违反已证实，无法归因于这次改动 |
| 任意 | 未裁决 | 保留未知区域和原因，不能判为符合 |
| 任意 | 符合 | 该地址在声明条件下符合，保留默认策略等假设 |

后续改动应保留以下验收条件。

- **选择和顺序**　每项非空回归集合按 IPv4 数值选最小地址，如 `.2` 优先于 `.10`。按原始要求索引一一对应，重复要求保留。用[现有混合样例](scripts/check_policy.py)核对第 1 和第 4 项都选 `.2`。
- **区域和路径**　新选地址可能位于某侧区域内部。分别检查它在两侧的区域归属，用同一五元组重跑两侧，核对裁决、步骤和停止位置。保留范围报告的原始起点和索引。
- **完整性**　从两份范围报告复算应有的要求索引和选包。即使更新了清单摘要，复验仍应拒绝漏项、乱序、与所选 P7 原件不符的回放或坐标。若整套输入和报告一起被替换，识别它需要外部可信依据。单独打开旧包只呈现 P7 已证明的内容，缺少新增证据时不能推断「无回归」。
- **失败语义**　沿用 [P7 退出码](bridges/policy/README.md#退出码)。报告完整且新版同时有违反和未知时返回 `4` 并保留未知。因预算不足缺少路径或复验失败时返回 `2`，标明证据不完整。

## P10 可复现的变更评审

**交接场景**　P9 在本机可以完整复验。GitHub 的运行列表和产物摘要也可读取，但匿名下载要求登录，浏览器还可能拦截文件。评审者需要在另一台机器独立重建结论，并确认同次运行上传的文件实际能打开。

| 步骤 | 实现和验收条件 |
| --- | --- |
| P10.1 固定环境 | [评审记录](scripts/review.py)绑定工具版本、CLI 摘要、依赖内容、检查程序、两版规则和要求。四地址逐项对照，只把要求的 TCP 22 改成 23 时保留已有违反，新增回归消失 |
| P10.2 独立基线 | 候选提交只提供指定文件。即使同时改掉旧版规则、要求和检查脚本，仍用可信输入识别原有问题。复验拒绝改变的工具、证据和外部摘要 |
| P10.3 跨机复核 | [两台固定版本的 Ubuntu 运行器](.github/actions/review-tools/action.yml)独立生成同一记录，接收端复验并[重新打开四份产物](scripts/check_artifacts.py)。只读摘要区分既有违反、新增回归、旧版未知、缺表、推定放行与证据不完整 |
| P10 稳定化 | 文件和 Git 候选均须显式指定可信基线。保留无参数演示。[验收脚本](scripts/check_review.py)固定两版规则，只将 SSH 要求从 `/30` 扩至 `/24`，确认结果从符合变为违反，回归范围为 `192.0.2.128/25` |

**边界**　主分支使用合成输入，不上传 P10 完整报告，不自动决定 PR 能否合并。仅凭回归集合为空会漏掉旧版未知、新版违反的情况。若只需要检查候选规则能否满足预期，可参考[主仓 M9 门禁](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/docs/m9.md)。

## P11 是否提取公共包

等第二个独立维护的调用方实际复用同一段 MoonBit 逻辑，再评估提取成本。候选包括地址集合投影或离线查询转换。先用两个调用方的固定输入验证最小接口、错误语义和版本迁移，在 Wasm 和 JS 上对照原有结果。

若复用只需少量适配，保留现有模块和样例即可。即使通过评估，也应单独决定是否发布到 Mooncakes。主仓继续保持零第三方依赖，任何精简建议都需先证明裁决、未知原因和审计证据得以保留。
