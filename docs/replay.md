# P6 / P8 · 用离线抓包复核两版防火墙规则

第 4 个包来自管理网，目标为 TCP 22。两版规则都允许它通过。旧版在第 6 行放行整个端口集合，新版在第 6 行跳过这条规则，第 8 行才按来源网段放行。只看最终结果，无法看出放行依据已经改变。

要检查抓包中没有出现的源地址，请看 [P7 策略验证与反例回放](../bridges/policy/)。它把这里的新版作为起点，再缩小第 8 行的来源范围，展示四个样本都没变化时如何找到违反要求的地址。

## 在 VS Code 中复核

v0.13.0 发布后，[下载完整试用包（ZIP）](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.13.0/Moon-Fwcheck-Playgrounds-0.13.0.zip)并全部解压，保留三套回放演示和 `moon-fwcheck-range` 文件夹。后者含五组 M18 样例和[四份 M19 报告](../README.md#紧凑报告和固定连接状态)，请用「打开范围比较报告」查看。本地已有扩展和报告时，可直接使用本地文件。

1. 通过 VS Code 桌面版「扩展」视图右上角的 `…` →「从 VSIX 安装」安装 `moon-fwcheck.vsix`（0.2.0 起支持回放）。
2. 点盾牌侧栏「打开回放报告」，选择 `moon-fwcheck-replay/replay.json`。也可以在资源管理器中右键该文件执行命令。
3. 在「Moon-Fwcheck · 双版回放」展开第 4 条记录。点「首次分歧」会分别选中两版第 6 行的 `-A`，再点「停止位置」对照第 6 行和第 8 行。步骤按实际执行顺序排列，可以单独点击。

| 包序号 | 样例查询 | [旧版](../bridges/mooncap/fixtures/before.v4) | [新版](../bridges/mooncap/fixtures/after.v4) | 分类 |
| --- | --- | --- | --- | --- |
| 1 | 外部 → TCP 6379 | 第 6 行 ACCEPT | 第 7 行 DROP | 裁决变化 |
| 2 | 外部 → TCP 443 | 第 6 行 ACCEPT | 第 6 行 ACCEPT | 相同 |
| 3 | 外部 → TCP 22 | 第 6 行 ACCEPT | 第 3 行默认 DROP | 裁决变化 |
| 4 | 管理网 → TCP 22 | 第 6 行 ACCEPT | 第 8 行 ACCEPT | 路径变化 |

请从解压后的真实目录打开清单，避开符号链接或目录联接。扩展在跳转前会再核对整包，并检查同一文件在其他路径下是否存在未保存的编辑。若遇到冲突，请先另存需要保留的修改，恢复原件后重新打开报告。

界面中的 `#4` 对应 SARIF 的 `packetIndex = 3`。若规则依赖未知接口等条件，结果为「未裁决」。悬停在对应步骤可查看原因。没有源码位置的结果不会生成虚构坐标。扩展会把缺少入口链声明、依赖默认策略放行的结果标为「推定默认放行」。此时停止位置只是参考行。显式命中的放行规则仍显示为 `ACCEPT`。

**只想临时比较两份规则？** [安装扩展](../bridges/vscode/README.md#安装和试用)后点「比较两版」，依次选上面演示中的 `before.v4`、`after.v4` 和 `packets.json`。筛选「仅路径变化」可看到原编号 `#4`。[双版预览](../vscode-extension/README.md#直接比较两版规则)会使用未保存的编辑，显示两份文件的解析错误和推定默认放行。它不读取报告清单，也不生成证据。需要复核已有结果时，请保留原始报告包并使用「打开回放报告」。

**想看样本之外的变化？** 点「打开范围比较报告」，进入 `moon-fwcheck-range`，选择 `10-ssh/report.json` 查看 SSH 来源变化，或选 `05-budget-7/report.json` 核对 IPv6 转发时哪些端口仍未知。[两组示例](../bridges/vscode/README.md#p15-只读范围报告)旁的 `templates` 供命令行 `compare-range` 生成新报告。

## 一条命令生成演示

准备 MoonBit、Python 3.10+、Node.js 24.5+。在仓库根目录执行，无需克隆主仓或安装扩展。首次运行需要 Mooncakes 索引、编辑器引擎所依赖的主包 0.5.0 和 [v0.3.0 CLI](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0)。如果本机没有索引，先运行一次 `moon -C bridges/mooncap update`。

```sh
python scripts/replay.py
```

命令在终端列出每包的分类、两侧停止行和首次分歧，写入 `_build/replay/`。再次运行会复算并比对已有演示，保留原文件。自定义输出用 `--out` 指定新目录。首次在线准备后可以离线生成或复核。

```sh
python scripts/replay.py --offline --verify _build/replay
python scripts/replay.py --offline --out _build/second-run
```

主仓 CLI 默认缓存在 `_build/fwcheck-v0.3.0.wasm`。也可加 `--cli PATH_TO_MAIN_WASM`，两种方式都[核验 SHA-256](../scripts/fwcheck_cli.py)。`--offline` 仅使用已就绪的模块依赖和本地附件。构建自己的扩展见 [P5](../bridges/vscode/README.md#在仓库根目录构建)。

## P8 双栈演示

在仓库根目录运行[合成样例](../scripts/capture_samples.py)。它在内存中用 Ethernet II 封装 66 条记录，写入单节 PCAPNG 后交给 MoonCap 解码。时间戳刻意倒序。报告包保留原始物理顺序、方向和重复项。

```sh
python scripts/replay.py --demo-capture
python scripts/replay.py --offline --verify _build/capture
```

也可直接使用[整包](../README.md#选一个演示)内的 `moon-fwcheck-capture`。点「打开回放报告」，选择该目录顶层的 `capture.json`。预期 33 个裁决变化、17 个路径变化、16 个相同、0 个未裁决。

| 原记录号 | 查询 | 子目录 | SARIF 的 `packetIndex` | 首次分歧和停止位置 |
| --- | --- | --- | ---: | --- |
| #2 | IPv6 UDP 53 | `batch-03` | 0 | 两侧都在第 3 行命中，旧 ACCEPT，新 DROP |
| #66 | IPv4 TCP 22 | `batch-02` | 0 | 第 6 行分歧，旧第 6 行放行，新第 8 行放行 |

这两条都是所在批次的第一条。用 `capture.json` 才能按原始编号定位。单独打开某个子目录的 `replay.json` 时，扩展只显示批内编号。

## 使用自己的输入

仅使用有权分析、已脱敏的离线文件。选择与抓包中出现的地址族完全对应的规则对，每个输出目录必须是新目录。程序按文件内容识别容器，默认以每个地址族第一张 `filter` 表的 `INPUT` 链为观察点。

```sh
# 仅 IPv4
python scripts/replay.py --before old.v4 --after new.v4 --pcap sample.pcap --out _build/my-review
# 仅 IPv6
python scripts/replay.py --before-v6 old.v6 --after-v6 new.v6 --pcap ipv6.pcapng --out _build/v6
# 两个地址族混合
python scripts/replay.py --before old.v4 --after new.v4 --before-v6 old.v6 --after-v6 new.v6 --pcap mixed.pcapng --out _build/mixed
```

**复验可选原始抓包。** 第一条从快照和查询复算。第二条还会解码本地文件，逐条核对五元组，首次不同或数量不符时报告从 1 开始的记录号。用不同容器保存同一组五元组也可通过，不能据此确认载荷、时间戳或文件字节相同。

```sh
python scripts/replay.py --offline --verify _build/mixed
python scripts/replay.py --offline --verify _build/mixed --pcap mixed.pcapng
```

- [解码器支持范围](../bridges/mooncap/README.md#复用离线转换器)为经典 PCAP 2.4、单节 PCAPNG，原始 IP 或 Ethernet II，未分片的 IPv4/IPv6，TCP/UDP。每份文件 1–256 条、最多 1 MiB。含 ARP、ICMP、分片、IPv6 扩展头、截断或校验和错误时整份拒绝。网卡校验和卸载可能造成采集点上的校验失败，程序不会自动修复。
- 如果原文件还含其他协议，可在本地离线工具中明确选择要验证的记录，导出为新文件并保留原件。此时界面的原记录号以导出文件为准。选取样本及其局限应随结论一起说明。
- 每一批使用 [v0.3.0 的公开入口](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/cmd/web/compare.mbt)，上限为 64 条、30,000 步、比较响应最多 12 MiB。规则文件各限 256 KiB、2,000 行、每行 10,238 个 UTF-8 字节，支持 LF 和 CRLF。每批合并报告限 16 MiB。
- 没有接口、路由或连接状态推断。对反向记录也按原方向从 INPUT 追踪，需确认该观察点是否符合预期。样本结论只覆盖这些查询。本流程直接使用原始规则。
- 格式错误、超限、截断或解析失败会终止整批，目标目录中不会出现半份报告。主仓退出 `3` 表示存在未裁决的查询，报告仍可复核。生成器成功退出 `0` 表示报告已生成或已验证，不能据此推断规则没有变化。

## 回放包和验证边界

[生成器](../scripts/replay.py)通过独立的 Wasm 命令、标准输入和文件串联各阶段。它只在临时目录中运行工具，所有批次核对通过后再生成可移动的目录。

- 仅有 IPv4/TCP 且不超过 64 条时，继续生成原版 `replay.json`。P7 的策略核对也沿用此格式。
- 其他情况生成 `moon-fwcheck-capture/v1` 顶层 `capture.json`、原序 `packets.json` 和 1–5 个子目录。先取全部 IPv4 记录，再取 IPv6，各族保持相对顺序，每 64 条分一批。顶层清单记录每批对应的原始记录号、全局统计、原序查询和各子清单的 SHA-256。
- 复验时从原序查询重新构建映射，核对每批查询、同一地址族的两份规则快照以及统计。不把外部清单提供的路径当作命令或跳转目标。某批的 SARIF 编号只在该批内有效。

每份独立回放或子目录包含以下内容。

| 文件 | 内容 |
| --- | --- |
| `before.v4`、`after.v4` 或对应的 `.v6` 文件 | 原始字节快照，所有源码位置都指向同目录内的这两个文件 |
| `packets.json` | MoonCap 从合成样例或本地抓包解码得到的批内有序五元组 |
| `compare.sarif` | 主仓 CLI 对两份规则执行 `compare` 的原件，先旧后新 |
| `analysis.sarif` | 主仓 CLI 对旧版单独执行 `analyze` 的原件 |
| `merged.sarif` | [P4](../bridges/sarif/) 校验、合并并逐字段核对的三个 run，旧版重复诊断保留 |
| `replay.json` | 上述六份文件的 SHA-256 和四种分类计数。P8 子批次的 `moon-fwcheck-replay/v2` 清单另含地址族 |

合成演示另附样例的 [Apache-2.0 许可](../bridges/mooncap/fixtures/LICENSE)。原始抓包、链路地址和载荷不进入回放包。规则、查询、报告仍含地址和策略信息，分享前应逐项复核。

**复核的是快照。** 命令行 `--verify` 从包内规则和有序查询重新生成报告，不需要原始 PCAP。它不证明抓包的来源，也无法感知包外原始文件的变动。要检查新输入，应指定新的 `--out` 重新生成。摘要用于检出变动，不能证明发布者身份。

**跳转前再次检查。** 扩展按固定文件名读取本地目录，核验摘要并使用[内置 MoonBit 引擎](../bridges/vscode/engine/replay.mbt)复算。只从复算结果取位置，不跟随报告内的任意 URI。每次跳转前同时检查两份快照和编辑器缓冲区。快照变化、未保存编辑或重新打包后的不一致都会阻止使用旧位置。请保留生成器的目录布局与原始格式。
