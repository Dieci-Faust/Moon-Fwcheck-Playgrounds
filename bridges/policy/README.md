# P7 · 从策略要求定位反例

管理网的 SSH 放行来源从 [第 8 行的 `/24`](fixtures/before.v4#L8) 变成了 [`/25`](fixtures/after.v4#L8)。[原来的四个包](../mooncap/fixtures/packets.json)仍走相同路径，唯一的管理网样本 `192.0.2.10` 落在保留的一半。为了检查另一半，单独写下[三条要求](fixtures/requirements.json)。

下表固定目的地址 `198.51.100.20`、TCP 源端口 `42000` 和入口 `filter/INPUT`。

| 来源 | 目的端口 | 要求 | 旧版 | 新版 |
| --- | ---: | --- | --- | --- |
| `192.0.2.0/24` | 22 | ACCEPT | 全部符合 | `192.0.2.128/25` 违反 |
| `192.0.2.0/24` | 443 | ACCEPT | 全部符合 | 全部符合 |
| `203.0.113.0/24` | 22 | NO_ACCEPT | 全部符合 | 全部符合 |

## 复现与定位

在仓库根目录使用 MoonBit、Python 3.10+ 和 Node.js 24.5+。初次使用需要 Mooncakes 索引和[主仓 v0.3.0 发布附件](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0)。没有索引时先运行 `moon -C bridges/policy update`。脚本会校验 CLI 的 SHA-256，可用 `--cli PATH_TO_MAIN_WASM` 指定已下载的附件。

```sh
python scripts/policy.py
python scripts/policy.py --offline --verify _build/policy
```

**这两条命令都会返回 4。** 演示刻意保留第一个反例 `192.0.2.128`。首次生成在 `_build/policy/`，再次运行默认命令会核对已有样例。复验只读取报告包中的快照和要求，重新运行两侧范围验证与代表包回放，并逐字节核对报告。原有文件不会被覆盖。

也可以从[同一次 GitHub Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml) 下载并解压 `moon-fwcheck-policy` 与 `moon-fwcheck-vsix`。在 VS Code 桌面版[安装扩展](../vscode/README.md#安装和试用) 0.3.0 或更高版本，执行 `Moon-Fwcheck: Open Replay Report`，选择 **`policy.json`**。

1. 在「Moon-Fwcheck · 策略核对」展开第 1 项，查看旧版符合、新版违反的地址集合。
2. 点「首次分歧」，两侧都应选中第 8 行的 `-A`。旧版匹配，新版跳过。
3. 点「停止位置」，旧版停在第 8 行，新版选中第 3 行的 `:INPUT`，按默认策略丢弃。缺少源码位置时不创建虚构选区。

打开同目录的 `replay.json` 只显示代表包的[双版回放](../../docs/replay.md)。这些查询由验证器生成，不能视作观察到的流量。

## 自定义要求

将以下三个文件换为自己的两份策略和经独立确认的要求文件，指定尚不存在的输出目录。

```sh
python scripts/policy.py --before old.v4 --after new.v4 --requirements requirements.json --out _build/review
python scripts/policy.py --offline --verify _build/review
```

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

退出码依据新版全部要求。即便旧版也违反同一要求，仍返回 4。复验成功表示证据可重复生成，策略结论保持原样。旧版未知、新版违反时可以确认新版有问题，但不能断定由本次修改引入。

上表描述策略脚本的常规结果。[CLI 摘要检查](../../scripts/fwcheck_cli.py)失败时工具会提前退出 `1`，此时没有可用的策略结论。

## 报告如何复核

| 文件 | 来源与用途 |
| --- | --- |
| `requirements.json` | 原始要求快照，不从抓包、旧规则或新版结果推导 |
| `before.verify.json`、`after.verify.json` | 固定 CLI 的 [`verify --mode ranges`](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/docs/m8b.md) 报告，含每个分区的闭区间、追踪、未裁决原因和首个反例索引 |
| `projection.json` | [MoonBit 引擎](engine/project.mbt)按要求列出两版状态、违反与未知的 CIDR、确认回归的 CIDR 和代表包所处的两版区域索引 |
| `replay.json` 及其六份文件 | P6 的两份规则快照、代表包与三份 SARIF。每项选择一个新版代表包，依次优先选第一个反例、第一个未裁决区域、首个符合区域 |
| `policy.json` | `moon-fwcheck-policy/v1` 清单，绑定前四个策略文件和 `replay.json` 的 SHA-256。内层清单再绑定其余六份文件 |

引擎通过 Mooncakes 使用 `tc-adventureking/ipset@0.3.4` 和 `Dieci-Faust/moon_fwcheck@0.3.0` 根包。先检查分区顺序和重叠，再核对并集覆盖原要求。对每条要求，`regressed` 等于旧版已符合的地址集合与新版违反集合的交集。首个新版反例可能也是旧版已有的问题，查看 `regressed` 才能确定新引入的范围。JSON 索引从 0 开始，界面序号从 1 开始。

扩展复算地址集合和每项代表包的双侧完整路径，用原文转换 UTF-16 坐标。旧版区域的起点可能与新版代表包不同，[路径核对](../../scripts/policy-review.mjs)仅允许这一处源地址差异。未保存的证据或文件摘要变化会阻止跳转。**完整范围复验需运行 `policy.py --verify`**。摘要不能证明发布者身份或要求本身正确。报告含地址和策略，分享前请检查敏感内容。

两版规则分别受 [P6 的编辑器限制](../../docs/replay.md#使用自己的输入)约束。每个验证报告最多 16 MiB，地址集合与代表包汇总最多 1 MiB。每项最多 256 个已追踪区域。超出分区或步数预算导致部分区域缺少路径时，整批拒绝生成回放包，需拆分要求或缩小范围。模型只证明指定条件下的规则裁决，不能证明实际服务可达。

## 首个反例和新增回归

即使一项要求在两版中都显示 `VIOLATED`，受影响的地址也可能变多。下面用四个合成地址复现这个情况。在仓库根目录的 `_build/` 下准备三个 UTF-8 文件，保留示例中的行序。

**`_build/old.v4`** 只允许后两个地址访问 TCP 22。

```text
*filter
:INPUT DROP [0:0]
-A INPUT -s 192.0.2.2/31 -p tcp --dport 22 -j ACCEPT
COMMIT
```

**`_build/new.v4`** 删掉这条允许规则。

```text
*filter
:INPUT DROP [0:0]
COMMIT
```

**`_build/req.json`** 要求整个源地址范围都能通过。

```json
[{"src":"192.0.2.0/30","dst":"198.51.100.20","proto":"tcp","sport":42000,"dport":22,"expect":"ACCEPT"}]
```

首次运行时输出目录 `_build/four-addresses` 应不存在。生成和复验都应返回 `4`。

```sh
python scripts/policy.py --before _build/old.v4 --after _build/new.v4 --requirements _build/req.json --out _build/four-addresses
python scripts/policy.py --offline --verify _build/four-addresses
```

| 源地址 | 旧版 | 新版 | 对这条要求的含义 |
| --- | --- | --- | --- |
| `192.0.2.0`、`.1` | 第 2 行默认 DROP | 第 2 行默认 DROP | 两版都违反 |
| `192.0.2.2`、`.3` | 第 3 行 ACCEPT | 第 2 行默认 DROP | 这次新增的违反 |

查看输出目录的 `projection.json`。当前 `packets[0].src` 是 `192.0.2.0`，它能证明新版违反要求。要知道哪些地址刚失去访问权限，请看 `checks[0].regressed`，其值为 `["192.0.2.2/31"]`。直接从这个集合选出 `.2` 并单独回放是 [P9 提案](../../ROADMAP.md#p9-回放新增回归)。

## 开发验收

```sh
python scripts/check_consumer.py policy
python scripts/check_policy.py
```

两条验收命令成功时返回 0。前者在 Wasm 和 JS 核对依赖、集合运算和错误输入。后者在两版规则上分别枚举三组各 256 个地址并对照独立预期，核对 P3 四包全部相同、反例选取、完整路径、未知、篡改和跨目录复现。真实宿主步骤见[扩展构建](../vscode/README.md#在仓库根目录构建)。

[旧版规则](fixtures/before.v4)来自主仓 [v0.3.0 的 after.v4](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/examples/compare/after.v4)，新版在此基础上缩小 SSH 来源并标明改动，适用 [Apache-2.0](fixtures/LICENSE)。
