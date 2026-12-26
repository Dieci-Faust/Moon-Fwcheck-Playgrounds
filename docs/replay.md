# P6 · 用同一批查询复核两版防火墙规则

第 4 个包来自管理网，目标为 TCP 22。两版规则都允许它通过。旧版在第 6 行放行整个端口集合，新版在第 6 行跳过这条规则，第 8 行才按来源网段放行。只看最终结果，无法看出放行依据已经改变。

要检查抓包中没有出现的源地址，请看 [P7 策略验证与反例回放](../bridges/policy/)。它把这里的新版作为起点，再缩小第 8 行的来源范围，展示四个样本都没变化时如何找到违反要求的地址。

## 在 VS Code 中复核

从 [GitHub Actions](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/actions/workflows/minimal-consumer.yml) 选择同一次成功运行，分别下载并解压 `moon-fwcheck-vsix` 和 `moon-fwcheck-replay`。本地已经生成这两项时，可直接使用本地文件。

1. 通过 VS Code 桌面版「扩展」视图右上角的 `…` →「从 VSIX 安装」安装 `moon-fwcheck.vsix`（0.2.0 起支持回放）。
2. 在命令面板执行 `Moon-Fwcheck: Open Replay Report`，选择解压目录中的 `replay.json`。也可以在资源管理器中右键该文件执行命令。
3. 在「Moon-Fwcheck · 双版回放」展开 `#4 路径变化`。点「首次分歧」会分别选中两版第 6 行的 `-A`，再点「停止位置」对照第 6 行和第 8 行。步骤按实际执行顺序排列，可以单独点击。

| 包序号 | 样例查询 | [旧版](../bridges/mooncap/fixtures/before.v4) | [新版](../bridges/mooncap/fixtures/after.v4) | 分类 |
| --- | --- | --- | --- | --- |
| 1 | 外部 → TCP 6379 | 第 6 行 ACCEPT | 第 7 行 DROP | 裁决变化 |
| 2 | 外部 → TCP 443 | 第 6 行 ACCEPT | 第 6 行 ACCEPT | 相同 |
| 3 | 外部 → TCP 22 | 第 6 行 ACCEPT | 第 3 行默认 DROP | 裁决变化 |
| 4 | 管理网 → TCP 22 | 第 6 行 ACCEPT | 第 8 行 ACCEPT | 路径变化 |

界面中的 `#4` 对应 SARIF 的 `packetIndex = 3`。若规则依赖未知接口等条件，结果为「未裁决」。悬停在对应步骤可查看原因。没有源码位置的结果不会生成虚构坐标。

## 一条命令生成演示

准备 MoonBit、Python 3.10+、Node.js 24.5+。在仓库根目录执行，无需克隆主仓或安装扩展。首次运行需要 Mooncakes 索引和已发布的 [v0.3.0 CLI](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0)。如果本机没有索引，先运行一次 `moon -C bridges/mooncap update`。

```sh
python scripts/replay.py
```

命令在终端列出每包的分类、两侧停止行和首次分歧，写入 `_build/replay/`。再次运行会复算并比对已有演示，保留原文件。自定义输出用 `--out` 指定新目录。首次在线准备后可以离线生成或复核。

```sh
python scripts/replay.py --offline --verify _build/replay
python scripts/replay.py --offline --out _build/second-run
```

主仓 CLI 默认缓存在 `_build/fwcheck-v0.3.0.wasm`。也可加 `--cli PATH_TO_MAIN_WASM`，两种方式都[核验 SHA-256](../scripts/fwcheck_cli.py)。`--offline` 仅使用已就绪的模块依赖和本地附件。构建自己的扩展见 [P5](../bridges/vscode/README.md#在仓库根目录构建)。

## 使用自己的输入

仅使用有权分析、已脱敏的离线数据。三个输入参数须一起提供。下面的路径替换成自己的两份 IPv4 规则和抓包文件。

```sh
python scripts/replay.py --before old.v4 --after new.v4 --pcap sample.pcap --out _build/my-review
python scripts/replay.py --offline --verify _build/my-review
```

- 抓包沿用 [P3 的输入范围](../bridges/mooncap/README.md#复用离线转换器)。经典 PCAP 2.4、`LINKTYPE_RAW=101`、未分片 IPv4/TCP、最多 1 MiB。普通以太网抓包和 PCAPNG 不适用。按物理记录顺序保留方向和重复项。
- 回放接受 1–64 条记录。P3 和主仓 CLI 的单独上限更高，编辑器复算使用 [v0.3.0 的公开入口](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/v0.3.0/cmd/web/compare.mbt)，上限为 64 条、30,000 步、比较响应最多 12 MiB。两份规则各限 256 KiB、2,000 行、每行 10,238 个 UTF-8 字节，支持 LF 和 CRLF。合并报告限 16 MiB。
- 以第一个 `filter` 表的 `INPUT` 链为观察点。没有接口、路由或连接状态推断。四个包只能验证这四次查询的行为，不能证明两版策略整体等价。IPSet 归并会改变部分规则路径，本流程直接使用原始规则。
- 格式错误、超限、截断或解析失败会终止整批，目标目录中不会出现半份报告。主仓退出 `3` 表示存在未裁决的查询，报告仍可复核。生成器成功退出 `0` 表示报告已生成或已验证，不能据此推断规则没有变化。

## 回放包和验证边界

[生成器](../scripts/replay.py)通过独立的 Wasm 命令、标准输入和文件串联各阶段。它只在临时目录中运行工具，核对通过后再生成可移动的目录。

| 文件 | 内容 |
| --- | --- |
| `before.v4`、`after.v4` | 原始字节快照，所有源码位置都指向同目录内的这两个文件 |
| `packets.json` | MoonCap 从合成样例或本地 PCAP 解码得到的有序五元组 |
| `compare.sarif` | 主仓 CLI 对两份规则执行 `compare` 的原件，先旧后新 |
| `analysis.sarif` | 主仓 CLI 对旧版单独执行 `analyze` 的原件 |
| `merged.sarif` | [P4](../bridges/sarif/) 校验、合并并逐字段核对的三个 run，旧版重复诊断保留 |
| `replay.json` | `moon-fwcheck-replay/v1` 清单、上述六份文件的 SHA-256 和四种分类计数 |

合成演示另附样例的 [Apache-2.0 许可](../bridges/mooncap/fixtures/LICENSE)。原始 PCAP 不进入回放包。规则、查询、报告仍含地址和策略信息，分享前应逐项复核。

**复核的是快照。** 命令行 `--verify` 从包内规则和有序查询重新生成报告，不需要原始 PCAP。它不证明抓包的来源，也无法感知包外原始文件的变动。要检查新输入，应指定新的 `--out` 重新生成。摘要用于检出变动，不能证明发布者身份。

**跳转前再次检查。** 扩展按固定文件名读取本地目录，核验摘要并使用[内置 MoonBit 引擎](../bridges/vscode/engine/replay.mbt)复算。只从复算结果取位置，不跟随报告内的任意 URI。每次跳转前同时检查两份快照和编辑器缓冲区。快照变化、未保存编辑或重新打包后的不一致都会阻止使用旧位置。请保留生成器的目录布局与原始格式。
