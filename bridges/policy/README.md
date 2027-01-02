# P7 / P9 / P13 / P14 · 定位策略回归和放行变化

想直接核对一次改动收回了谁的权限，可以从[四地址演示](#首个反例和新增回归)开始。想区分已有问题和新出现的问题，可看[同一项要求的三类来源](#同一项要求的三类来源)。已有 P7 报告可以[复验并生成新包](#从已有报告生成新增回归回放)。要独立提供可信基线、从提交读取候选或跨机器重建，见 [P10 评审](../../docs/review.md)。

管理网的 SSH 放行来源从 [第 8 行的 `/24`](fixtures/before.v4#L8) 变成了 [`/25`](fixtures/after.v4#L8)。[原来的四个包](../mooncap/fixtures/packets.json)仍走相同路径，唯一的管理网样本 `192.0.2.10` 落在保留的一半。为了检查另一半，单独写下[三条要求](fixtures/requirements.json)。

下表固定目的地址 `198.51.100.20`、TCP 源端口 `42000` 和入口 `filter/INPUT`。

| 来源 | 目的端口 | 要求 | 旧版 | 新版 |
| --- | ---: | --- | --- | --- |
| `192.0.2.0/24` | 22 | ACCEPT | 全部符合 | `192.0.2.128/25` 违反 |
| `192.0.2.0/24` | 443 | ACCEPT | 全部符合 | 全部符合 |
| `203.0.113.0/24` | 22 | NO_ACCEPT | 全部符合 | 全部符合 |

## 复现与定位

要在自己的 MoonBit 项目中计算回归和放行变化，见 [fwcheck_policy 0.2.0 的安装和调用示例](MOONCAKES.md)。以下源码命令需要 Mooncakes 上的主包 0.5.0，另见[独立验收](../../docs/mooncakes.md)。

在仓库根目录使用 MoonBit、Python 3.10+ 和 Node.js 24.5+。初次使用需要 Mooncakes 索引和[主仓 v0.3.0 发布附件](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0)。没有索引时先运行 `moon -C bridges/policy update`。脚本会校验 CLI 的 SHA-256，可用 `--cli PATH_TO_MAIN_WASM` 指定已下载的附件。

```sh
python scripts/policy.py
python scripts/policy.py --offline --verify _build/policy
```

**这两条命令都会返回 4。** 演示刻意保留第一个反例 `192.0.2.128`。首次生成在 `_build/policy/`，再次运行默认命令会核对已有样例。复验只读取报告包中的快照和要求，重新运行两侧范围验证与代表包回放，并逐字节核对报告。原有文件不会被覆盖。

v0.13.0 发布后，可[下载完整试用包](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.13.0/Moon-Fwcheck-Playgrounds-0.13.0.zip)并[安装扩展](../vscode/README.md#安装和试用)。点盾牌侧栏「打开回放报告」，选择 **`moon-fwcheck-policy/policy.json`**。

1. 在「Moon-Fwcheck · 策略核对」展开第 1 项，查看旧版符合、新版违反的地址集合。
2. 点「首次分歧」，两侧都应选中第 8 行的 `-A`。旧版匹配，新版跳过。
3. 点「停止位置」，旧版停在第 8 行，新版选中第 3 行的 `:INPUT`，按默认策略丢弃。缺少源码位置时不创建虚构选区。

打开同目录的 `replay.json` 只显示代表包的[双版回放](../../docs/replay.md)。这些查询由验证器生成，不能视作观察到的流量。

**另一个 SSH 示例用了不同的新规则。** 整包的 [`moon-fwcheck-range/10-ssh`](../vscode/README.md#p15-只读范围报告) 将来源从 `/24` 缩到单个地址 `192.0.2.10`。点「打开范围比较报告」选择其中的 `report.json`，对比两版裁决，可看到 255 个来源失去放行。要核对上表的三项要求，请用 `moon-fwcheck-policy/policy.json`。

## 按网段核对放行变化

[安装扩展 0.13.0](../vscode/README.md#安装和试用)后，用「打开回放报告」选择 `policy.json` 或 `regressions.json`。下面的[两版 SSH 规则和要求](fixtures/access/)针对同一来源范围，各执行一次精确 DROP 和 NO_ACCEPT 验证。

```sh
python scripts/regressions.py --before bridges/policy/fixtures/access/before.v4 --after bridges/policy/fixtures/access/after.v4 --requirements bridges/policy/fixtures/access/requirements.json --out _build/p14-access
python scripts/regressions.py --offline --verify _build/p14-access
```

两条命令均预期退出 `4`。打开 `_build/p14-access/regressions.json`，对照两项要求。

| 要求 | 新增回归 | 回归代表包 | 放行变化 |
| --- | --- | --- | --- |
| DROP | `192.0.2.0/31` | `.0` 第 2 行 DROP → 第 3 行 REJECT | 仅 `.1/32` 新增放行 |
| NO_ACCEPT | `192.0.2.1/32` | `.1` 第 2 行 DROP → 第 4 行 ACCEPT | 仅 `.1/32` 新增放行 |

两项都显示 `.0/32`「拒绝方式变化」，都没有收回放行。第一项的代表包恰好没有获得放行。核对业务影响时，请看整个要求下的地址列表。另有[内核逐包对照](../../docs/kernel/)。

[MoonBit 集合运算](engine/access.mbt)逐项比较两侧的实际裁决。只有明确的 ACCEPT 与 DROP 或 REJECT 互换才确认放行变化。未知和实际依赖推定默认放行的地址按版本单列，其他地址的显式匹配仍参与比较。多段地址可展开，只有已核对的代表包提供路径。扩展核对默认策略与规则原文，按报告中的区域计算集合。全范围重新验证仍用上面的 `--verify`。原 v1 文件、退出码及 P10 统计口径保持不变。

## 自定义要求

将以下三个文件换为自己的两份策略和经独立确认的要求文件，指定尚不存在的输出目录。

```sh
python scripts/policy.py --before old.v4 --after new.v4 --requirements requirements.json --out _build/custom-policy
python scripts/policy.py --offline --verify _build/custom-policy
```

要同时回放新增回归，将两条命令中的 `policy.py` 换成 `regressions.py`，为新包另选输出目录。要按可信基线[评审候选规则](../../docs/review.md#可信输入与候选提交)，用 `review.py`，生成和复验都要传入 `--baseline` 和候选参数。

要求文件为 UTF-8 JSON 数组，1 至 16 项，最多 256 KiB。每项恰好六个字段，按原序保留重复要求。

```json
[
  {"src":"192.0.2.0/24","dst":"198.51.100.20","proto":"tcp","sport":42000,"dport":22,"expect":"ACCEPT"}
]
```

- `src` 接受一个 IPv4 地址或网络位对齐的 CIDR。写成 `192.0.2.10/24` 会报错，避免把单个地址意外扩展为整个网段。`dst` 为单个 IPv4 地址。
- `proto` 固定为 `tcp`，两端口均为 0–65535 的十进制整数。只有源地址变化，IPSet 的覆盖和差集才可以直接解释为该项要求下的地址集合。不同端口、协议或预期不能混算。
- `expect` 可填 `ACCEPT`、`DROP`、`REJECT` 或 `NO_ACCEPT`。最后一项同时接受 DROP 和 REJECT。任何缺少必要信息的结果都保留未裁决。
- 每版选第一张 `filter` 表的 `INPUT` 链。不推断接口、路由或连接状态。裸规则片段若使用推定的默认放行，命令行和扩展会标出 `implicitDefaultAccept`。请先核对实际默认策略。

### 退出码

| 退出码 | 含义 | 是否有完整报告 |
| ---: | --- | --- |
| 0 | 新版所有要求在声明范围内符合 | 有 |
| 4 | 新版至少一项确定违反，可能另有未知 | 有 |
| 3 | 新版没有确定违反，至少一项未知 | 有 |
| 2 | 输入、资源、生成或复验错误 | 不发布新包 |

退出码依据新版全部要求。即便旧版也违反同一要求，仍返回 4。复验成功表示证据可重复生成，策略结论保持原样。旧版未知、新版违反时可以确认新版有问题，但不能断定由本次修改引入。即使没有确认回归，仍可能返回 4 或 3。

上表描述策略脚本的常规结果。[CLI 摘要检查](../../scripts/fwcheck_cli.py)失败时工具会提前退出 `1`，此时没有可用的策略结论。

## 报告如何复核

| 文件 | 来源与用途 |
| --- | --- |
| `requirements.json` | 原始要求快照，不从抓包、旧规则或新版结果推导 |
| `before.verify.json`、`after.verify.json` | 固定 CLI 的 [`verify --mode ranges`](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/docs/m8b.md) 报告，含每个分区的闭区间、追踪、未裁决原因和首个反例索引 |
| `projection.json` | [MoonBit 引擎](engine/project.mbt)按要求列出两版状态、违反与未知的 CIDR、确认回归的 CIDR 和代表包所处的两版区域索引 |
| `replay.json` 及其六份文件 | P6 的两份规则快照、代表包与三份 SARIF。每项选择一个新版代表包，依次优先选第一个反例、第一个未裁决区域、首个符合区域 |
| `policy.json` | `moon-fwcheck-policy/v1` 清单，绑定要求、两份范围报告、投影和 `replay.json` 的 SHA-256。内层清单再绑定其余六份文件 |

策略引擎依赖 `tc-adventureking/ipset@0.3.4` 和 `Dieci-Faust/moon_fwcheck@0.5.0` 根包，范围报告仍用固定的 v0.3.0 CLI。先检查分区顺序和重叠，再核对并集覆盖原要求。对每条要求，`regressed` 等于旧版已符合的地址集合与新版违反集合的交集。首个新版反例可能也是旧版已有的问题，查看 `regressed` 才能确定新引入的范围。JSON 索引从 0 开始，界面序号从 1 开始。

扩展复算地址集合和所选包的双侧完整路径，用原文转换 UTF-16 坐标。区域追踪记录的是区间起点。MoonBit 先核对原始起点和所选地址所在的两侧区间，[路径核对](../../scripts/policy-review.mjs)再将两侧追踪中的源地址分别换成所选地址进行比较，其余字段必须一致。原始报告保持不变。未保存的证据或文件摘要变化会阻止跳转。**完整范围复验须运行相应生成器的 `--verify`**。报告含地址和策略，分享前请检查敏感内容。

两版规则分别受 [P6 的编辑器限制](../../docs/replay.md#使用自己的输入)约束。每个验证报告最多 16 MiB，地址集合与代表包汇总最多 1 MiB。每项最多 256 个已追踪区域。超出分区或步数预算导致部分区域缺少路径时，整批拒绝生成回放包，需拆分要求或缩小范围。模型只证明指定条件下的规则裁决，不能证明实际服务可达。

## 首个反例和新增回归

即使一项要求在两版中都显示 `VIOLATED`，受影响的地址也可能变多。演示[要求](fixtures/four/requirements.json)整个 `192.0.2.0/30` 能访问 TCP 22。[旧版第 3 行](fixtures/four/before.v4#L3)只放行后两个地址，[新版](fixtures/four/after.v4)删掉了这条规则。在仓库根目录运行，生成和复验都应返回 `4`。

```sh
python scripts/regressions.py
python scripts/regressions.py --offline --verify _build/regressions
```

| 源地址 | 旧版 | 新版 | 对这条要求的含义 |
| --- | --- | --- | --- |
| `192.0.2.0`、`.1` | 第 2 行默认 DROP | 第 2 行默认 DROP | 两版都违反 |
| `192.0.2.2`、`.3` | 第 3 行 ACCEPT | 第 2 行默认 DROP | 这次新增的违反 |

用扩展的「打开回放报告」选择 **`_build/regressions/regressions.json`**，展开第 1 项。点「新版首个反例 · 192.0.2.0」会在两侧选中第 2 行 `:INPUT`。点「回归代表包 · 192.0.2.2」（v0.6.1 中为「新增回归」）会选中旧版第 3 行 `-A` 和新版第 2 行 `:INPUT`。用箭头分别展开两条路径，查看首次分歧和执行步骤。只打开同目录的 `policy.json` 仍可核对原有范围和代表包，缺少新增回放不能解释为没有回归。

不用编辑器也能核对。根目录 `projection.json` 的 `packets[0].src` 为 `.0`，`checks[0].regressed` 为 `["192.0.2.2/31"]`。下表中的文件由 [P9 生成器](../../scripts/regressions.py)额外写入。

| 文件 | 核对内容 |
| --- | --- |
| `selection.json` | `packets[0].src` 为 `192.0.2.2`。`selections[0]` 的 `index=0`、`beforeRegionIndex=1`、`regionIndex=0` 指向原要求、旧版第 2 区和新版第 1 区。新版区间仍从 `.0` 开始 |
| `regression/replay.json` 和六份文件 | P6 v1 子包。两份规则与根目录逐字节相同。第 i 个回放包对应 `selections[i]`，其 `index` 才是原要求索引 |
| `regressions.json` | `moon-fwcheck-regressions/v1` 清单，绑定 `policy.json`、`selection.json` 和有回放时的 `regression/replay.json` 摘要 |

每项要求只在已确认的回归集合中按 IPv4 数值取最小地址，`.2` 排在 `.10` 前面。保留原顺序和重复要求。集合为空的要求跳过，所有集合都为空时两个数组均为空，不生成 `regression/`。当新版首个反例恰好也是首个新增回归时，两条证据会选到同一地址。控制台只列序号、结论和行号等摘要，具体地址见报告。

## 同一项要求的三类来源

把旧版换成[带接口条件的规则](fixtures/four/before-unknown.v4)，其他条件不变。在仓库根目录运行，生成和离线复验均预期退出 `4`。

```sh
python scripts/regressions.py --before bridges/policy/fixtures/four/before-unknown.v4 --after bridges/policy/fixtures/four/after.v4 --requirements bridges/policy/fixtures/four/requirements.json --out _build/p13-origins-demo
python scripts/regressions.py --offline --verify _build/p13-origins-demo
```

[安装 v0.13.0 扩展](../vscode/README.md#安装和试用)后，点「打开回放报告」，选择 `_build/p13-origins-demo/regressions.json`。新版默认丢弃全部四个地址，汇总仅记 **1 项违反**。

| 界面分组 | 源地址 | 旧版依据 |
| --- | --- | --- |
| 新增回归 | `192.0.2.2/31` | 第 4 行放行。点「回归代表包」对照 `.2` 在新版第 2 行被默认丢弃 |
| 既有违反 | `192.0.2.0/32` | 第 2 行默认丢弃。点「新版首个反例」看 `.0` 的两版路径 |
| 无法归因 | `192.0.2.1/32` | 第 3 行要求入站接口 `lan0`，范围查询未提供接口。无法确定旧版是否放行 |

三类地址互不重叠，合起来等于新版违反范围。**新版未裁决**另列。展开多段范围可看各个 CIDR，只有代表包有对应的执行路径。单独打开同目录的 `policy.json` 也能看三类来源，只回放新版代表包。回放中的「推定默认放行」说明片段缺少链声明，标出的参考行不能当作放行规则。

[MoonBit 引擎](engine/project.mbt)与 [P10 统计](engine/review.mbt)共用集合运算。扩展核对原投影、查询和所选路径后，在内存里展示归因。原有报告无需改写，清单和脱敏统计不增加地址字段。

## 从已有报告生成新增回归回放

已有完整的 P7 报告时，把 `--policy` 指向包含 `policy.json` 的目录。下例使用开头的 SSH 演示，两条命令都返回 `4`，新增回归与首个反例均选中 `192.0.2.128`。

```sh
python scripts/regressions.py --policy _build/policy --out _build/ssh-review
python scripts/regressions.py --offline --verify _build/ssh-review
```

原目录保持不变。生成器先用保存的规则和要求重跑两侧范围验证和 P7 回放，逐字节核对原件，再在新包中加入回归证据。可整体复制目录后离线复验。复验会重新确定所有应选要求、两侧区域和五元组，逐份核对回放与清单。漏项、乱序、错包、伪造坐标或预算不足导致路径缺失均返回 `2`，不发布残缺报告。如果整套输入和证据一起被替换，仍需外部可信基线来确认来源和要求。

## 开发验收

```sh
python scripts/check_consumer.py policy
python scripts/check_policy.py
python scripts/check_regressions.py
python scripts/check_review.py
```

四条验收命令成功时都返回 0。第一条在 Wasm 和 JS 核对集合运算、选包、脱敏统计和错误输入。第二条对照三组各 256 个地址和四地址逐项预期，第三条复核两组路径、重复要求、空集、预算不足和更新摘要后的改写。第四条检查候选隔离、输入变动与独立重建。用本地构建的可信扩展加测两个入口时，运行 `python scripts/check_regressions.py --vsix vscode-extension/_build/moon-fwcheck.vsix`。真实宿主步骤见[扩展构建](../vscode/README.md#在仓库根目录构建)。

[旧版规则](fixtures/before.v4)来自主仓 [v0.3.0 的 after.v4](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/examples/compare/after.v4)，新版在此基础上缩小 SSH 来源并标明改动，适用 [Apache-2.0](fixtures/LICENSE)。
