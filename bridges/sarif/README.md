# P4 · 合并 SARIF 后，路径还在吗？

两版规则都放行了第 4 个 SSH 包。旧版命中第 6 行，新版跳过第 6、7 行，在第 8 行放行。只看最终裁决会漏掉这次变化。即使删掉 SARIF 中记录路径的 `codeFlows`，文件仍可能通过格式校验。

这个实验用 MoonBit 合并报告，再用 `--verify` 对照原件检查每个字段。它保留先后顺序与重复结果，适合把双版比较和独立静态分析交给同一个查看器。

## 一次跑完

在本仓根目录执行。首次使用可先运行 `moon -C bridges/sarif update`。

```sh
python scripts/check_consumer.py sarif
```

[验收脚本](../../scripts/check_sarif.py)会下载并[核对摘要](../../scripts/fwcheck_cli.py)，用 [Moon-Fwcheck v0.3.0](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0) 的 `main.wasm` 从合成样例重建两份原件。已有附件可加 `--cli PATH_TO_MAIN_WASM`。脚本分别运行 Wasm 和 JS，要求输出逐字节一致，再按原件核对合并结果。

在 `bridges/sarif/_build/reports/` 打开 `merged.sarif`。同目录有两份原件和 `fixtures/` 下的两份规则。把整个目录一起移动可保留相对路径。

| 原件 | 合并后的 run | 结果 | 第 4 个包（`packetIndex = 3`） |
| --- | --- | ---: | --- |
| `compare.sarif` | `runs[0]`，旧版 | 3 条诊断 + 4 条追踪 | [第 6 行](fixtures/before.v4#L6)放行 |
| `compare.sarif` | `runs[1]`，新版 | 4 条追踪 | [第 6、7 行跳过，第 8 行放行](fixtures/after.v4#L6-L8) |
| `analysis.sarif` | `runs[2]`，旧版单独分析 | 3 条诊断 | 无包追踪 |

合计 14 条结果，含 8 条 `TRACE001` 和 4 处关联位置。第三个 run 重复了第一个 run 的三条诊断，保留它们可以追溯各自的分析来源。

## 合并与核对

以下命令从仓库根目录运行，文件参数相对于 `bridges/sarif/`。第一条把合并结果写到标准输出，第二条核对上一步验收保存的文件，成功时输出 `OK`。

```sh
moon -C bridges/sarif run cmd/merge --target wasm -- _build/reports/compare.sarif _build/reports/analysis.sarif
moon -C bridges/sarif run cmd/merge --target wasm -- --verify _build/reports/merged.sarif _build/reports/compare.sarif _build/reports/analysis.sarif
```

**复现丢失路径**　下面的命令只向标准输出写入改动后的副本。它从第一个追踪结果删除 `codeFlows`，再通过 `-` 把副本作为候选交给核对命令。预期标准错误为 `report 0: evidence_mismatch`，退出码为 `1`。同一副本单独合并可通过格式校验，[自动测试](merge/merge_wbtest.mbt)覆盖了这两种情况。

```sh
python -c "import json,pathlib; r=json.loads(pathlib.Path('bridges/sarif/_build/reports/merged.sarif').read_bytes()); del r['runs'][0]['results'][3]['codeFlows']; print(json.dumps(r))" | moon -C bridges/sarif run cmd/merge --target wasm -- --verify - _build/reports/compare.sarif _build/reports/analysis.sarif
```

## 用自己的报告

- [Wasm 命令](cmd/merge/main.mbt)接受 `FILE [FILE ...]` 或 `--verify MERGED FILE [FILE ...]`。所有参数中最多一个 `-` 表示标准输入。保存输出时使用 UTF-8，选择新的文件名，保留原件。
- 输入 1–16 份 UTF-8 报告，每份最多 16 MiB，合计最多 32 MiB。候选 `MERGED` 单独限 32 MiB。每份允许一个起始 BOM，计入字节数。拒绝重复对象键及超过 128 层的嵌套。
- 只合并自包含的 SARIF 2.1.0。每份 `runs` 非空，合计最多 64 个 run。顶层只接受 `version`、`runs` 和可选的 `$schema`，出现的 `$schema` 必须相同。拒绝 `externalPropertyFileReferences`。程序使用内嵌的官方 Schema，不访问报告中的链接。
- `--verify` 比较整个合并结果，忽略排版和对象键顺序。数组顺序、重复项和数字原文都要一致，例如 `1.0` 与 `1` 会被判为不同。退出码 `0` 表示成功，`1` 表示候选符合结构要求但内容不符，`2` 表示读写、参数、输入或结构错误。`report N` 从 1 开始计原件，`0` 指整批或候选。
- 先确认各报告的相对 URI 有共同基准。合并不会改写路径、重定位指向原文件 `/runs/N` 的引用或验证原始诊断是否正确。原件已丢失的字段无法恢复。报告可能含地址、规则和本地路径，分享前需复核。

## 实现与来源

[演示](main.mbt)从 Mooncakes 引用 `Dieci-Faust/moon_fwcheck@0.3.0`，现场分析旧版规则，并读取由固定 CLI 生成的[双版合成样例](fixtures/compare.json)。只看演示可运行 `moon -C bridges/sarif run . --target js`。[合并库](merge/merge.mbt)用 MoonBit 原生 `Json` 保留完整 run，通过 [bobzhang/jsonschema 0.1.7](https://github.com/bobzhang/jsonkit.mbt/tree/main/jsonschema) 校验输入与输出。另有 [Microsoft sarif-tools 对照记录](../../docs/compatibility.md)。

[before.v4](fixtures/before.v4)、[after.v4](fixtures/after.v4) 和 [packets.json](fixtures/packets.json) 分别来自主仓 [v0.3.0 的 examples](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/00229a37fce219b64696ff517eae9aab92919b41/examples) 下的 `ai-order.v4`、`compare/after.v4` 和 `compare/packets.json`，适用 [Apache-2.0](fixtures/LICENSE)。[SARIF 2.1.0 Schema](schema/sarif-schema-2.1.0.json) 保留 OASIS 原始字节，分发副本或嵌入该文件的构建时请附上 [OASIS 声明](schema/NOTICE.md)。
