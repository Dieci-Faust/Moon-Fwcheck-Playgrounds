# P23 · 从 iptables 迁移到 nftables，哪些端口改变了放行权限？

只读两份本地规则。固定 IPv4 TCP `203.0.113.9:42000 → 198.51.100.20`，目的端口 0–65535。旧侧用显式 `*filter` 表的 INPUT 链，新侧限一条 `table ip` 中的 `type filter hook input` 基础链。请使用模型支持的规则子集。结果只描述这个离线模型，无法证明线上可达性。

## 从仓库根目录运行

需要 Python 3.10+、Git、MoonBit RC3（含 moonrun）和下表的本地 nft 仓库。默认还需要本地 fw 仓库，若只有可信的 fw ZIP，见[使用本地候选包](#使用本地候选包)。JS 或完整自测另需 Node.js 24.5+，实测 26.13.0。POSIX 文件路径须能用 UTF-8 无损传递。

```sh
python -B scripts/p23.py bridges/migration/fixtures/before.v4 bridges/migration/fixtures/after.nft
```

将两个路径依次换成自己的 [iptables-save 文件](fixtures/before.v4)和 [nft 文件](fixtures/after.nft)。默认用 Wasm，可加 `--target js`。文件须是本地普通文件，每份最多 262,144 字节，使用 UTF-8。运行时请保持文件不变，程序依次读取两份文件，不锁定跨文件快照。

| 本地 Git 目录（相对仓库根，可改） | 固定开发提交 |
| --- | --- |
| `--fw ../Moon-Fwcheck` | `5467c55c053c13cd432ff738557df199c69763ac` |
| `--nft ../Moon-Ntwcheck` | `d1db8146421a8c51d69653f9a03a4aea8e5b61dc` |

[脚本](../../scripts/p23.py)每次用本地 `git archive` 在新的临时目录组装工作区，核对提交、实际包路径、版本和导入关系后运行。目录名若为 `Moon-Nftcheck`，请显式传 `--nft ../Moon-Nftcheck`。无需切换上游分支，不在现有模块运行更新。注册表中的同版本 nft 包缺少切点接口，请通过脚本运行。

## 对照主仓的强类型查询

默认命令保持离线基线，用[原 JSON 入口](baseline/query.mbt)调用 `@range.compare`。若本机有正在开发的主仓工作树，另跑候选。两种模式都可用文件入口。

```sh
python -B scripts/p23.py --check
python -B scripts/p23.py --check --fw-candidate ../Moon-Fwcheck
python -B scripts/p23.py --fw-candidate ../Moon-Fwcheck bridges/migration/fixtures/before.v4 bridges/migration/fixtures/after.nft --max-regions 2
```

`--fw-candidate` 与 `--fw` 互斥。候选从指定仓库归档 `3551897e3be1394c8b1b04776a9a7afa5bfea85a`，仅用该工作树的 `range/compare.mbt`、`range/query.mbt`、`internal/verify/comparison_query.mbt` 覆入副本。请保持三份文件不变。nft 仍用表中提交。缺文件、接口不匹配或包图变化都会停止，不会改跑基线。

[候选适配器](query.mbt)用 `@range.Query::new` 传两端地址、单一源端口、全部目的端口和三项预算，沿用 IPv4 TCP INPUT 默认值，再调用 `@range.compare_query`。P23 只导入主仓公开的根包和 `range`。三种模式的 nft 侧都保持原有 JSON 批量输入。

两次 `--check` 各自输出归档提交、适配器及覆入文件的原始字节 SHA-256。在相同工具链上，按案例名核对 20 行报告的 `exit` 与 `sha256`。文件入口只输出审核结果，上面两格命令应退出 3。

## 使用本地候选包

本机有可信的 `moon package` ZIP 和独立取得的 SHA-256 时，可直接试用 0.5.0 候选的强类型查询。无需 fw 仓库，仍需上表的 nft 提交。这是本地源码包演练，未验证注册表安装。脚本会编译并运行包内代码，摘要只能核对文件与预期是否一致。

在主仓干净副本执行 `python -B scripts/check_candidate.py --output ../fw.zip`，记录它打印的 SHA-256。回到本仓，将下方的 `SHA256` 换成这次记录的摘要，并按实际位置调整 ZIP 路径。第一条自测应退出 0，第二条用 JS 限两格，应退出 3。

```sh
python -B scripts/p23.py --check --fw-package ../fw.zip --fw-sha256 SHA256
python -B scripts/p23.py --fw-package ../fw.zip --fw-sha256 SHA256 bridges/migration/fixtures/before.v4 bridges/migration/fixtures/after.nft --target js --max-regions 2
```

- `--fw-package FILE` 与 `--fw-sha256 HEX` 必须各给一次，不能再传 `--fw` 或 `--fw-candidate`。摘要为 64 位十六进制。脚本先读本地普通文件（最多 16 MiB），核对整包摘要，再从同一份字节组装临时工作区。来源或构建失败退出 2，不回落到其他来源。
- 仅取根包、`range`、`internal/terminal`、`internal/compare`、`internal/verify` 的 53 份生产源码和 6 份清单，每份最多 1 MiB。拒绝越界路径、链接和重名。脚本核对五份 `moon.pkg`，再按 `moon.mod` 与 `moon_fwcheck.mbt` 的成对摘要识别版本，混用时停止。这些内部比对允许 CRLF，整包摘要和落盘文件仍按原字节核对。若上游调整文件或清单，先复核[文件清单与依赖图](../../scripts/p23.py)。
- `--check` 首行应显示 `package@0.5.0`、整包摘要和 nft 提交。逐端核对 8 个非标准库包及 13 条导入，两个 Git 模式则核对 12 个包及 25 条导入。运行 `python -B scripts/test_p23.py` 可另查[来源互斥、摘要与版本混用反例](../../scripts/test_p23.py)，无需上游仓库。

### 复验旧版

[消费端清单](moon.mod)声明 fw 0.5.0。两个 Git 模式和第十四轮的 0.4.0 ZIP 仍可按原命令运行，脚本只在临时副本中将这一条依赖改为 0.4.0。旧 ZIP 须用当时独立记录的摘要，首行应显示 `package@0.4.0`。同版的其他包未必具备所需接口。

以上各次运行都从 nft 仓库归档 `d1db814`，使用该提交的 0.1.0 源码。即使相邻仓库已升至 0.2.0，工作树也不参与本次构建。检查实际包图时，nft 与 P23 必须解析到同一份本地 fw。按案例名核对两份 ZIP 和两个 Git 模式的 20 份报告及 22 次拒绝。

## 读报告

每行是目的端口闭区间、旧动作、新动作、nft 命中来源及分类。行列从 1 起，`rule` 表示规则，`policy` 表示默认策略。旧侧公开范围接口只给已判动作，不能从它推断命中行号。旧侧诊断中的位置只用于排查。

```text
[22,22] DROP -> ACCEPT policy L3:44 gained
[8001,8001] ACCEPT -> DROP rule L4:9 lost
```

样例新增和收回各 1 个端口，未变 65,534 个，未知 0 个。按首个已证实的 `firstProvedGain` 和 `firstProvedLoss` 找到对应区间，即可用表头五元组和原文复核。`-` 表示尚无该方向的证据。

再加 `--max-regions 2`，只判到 22，余下 65,513 个端口未知。此时 `provedChange=true`、`complete=false`，`lost=0` 仍不能排除收回。只有 `complete=true` 且 `provedChange=false` 才能判为全域放行权限相同。

- 退出 **0** 表示完整，有变化也可完整。退出 **3** 保留已证实部分和未知原因。退出 **2** 表示文件、参数、规则准入或整批求值失败，诊断在标准错误，标准输出为空。
- 旧侧 `--max-regions` 取 0–256，`--max-total-steps` 取 0–50000，默认均取上限。`--max-steps` 取 1–100000，默认 10000。总步数含自比两侧，单包上限分别计费。未获名额、两种步数中断和有效但未支持的旧侧条件均保留为未知。
- [MoonBit 核心](audit.mbt)用旧规则自比取格界及已判动作。按 `Chain.dport_cuts` 的相邻切点取左端点，一次 `evaluate` 后与旧格求交。65536 只作哨兵。nft 解析失败、不支持、超过 8,192 个代表或 8,388,608 次候选检查均停止，不拆批重算。

运行 `python -B scripts/p23.py --check` 在 Wasm 和 JS 上执行 [MoonBit 测试](audit_wbtest.mbt)及[逐端口独立复算](check.py)，包含等价、双向变化、端点、预算和拒绝边界。见[本机验收](../../docs/compatibility.md#p23-迁移审核)。
