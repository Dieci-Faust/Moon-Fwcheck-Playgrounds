# P23 · 从 iptables 迁移到 nftables，哪些端口改变了放行权限？

只读两份本地规则。固定 IPv4 TCP `203.0.113.9:42000 → 198.51.100.20`，目的端口 0–65535。旧侧用显式 `*filter` 表的 INPUT 链，新侧限一条 `table ip` 中的 `type filter hook input` 基础链。请使用模型支持的规则子集。结果只描述这个离线模型，无法证明线上可达性。

## 从仓库根目录运行

需要 Python 3.10+、Git、MoonBit RC3（含 moonrun）和下表两个本地 Git 仓库。JS 或完整自测另需 Node.js 24.5+，实测 26.13.0。POSIX 文件路径须能用 UTF-8 无损传递。

```sh
python -B scripts/p23.py bridges/migration/fixtures/before.v4 bridges/migration/fixtures/after.nft
```

将两个路径依次换成自己的 [iptables-save 文件](fixtures/before.v4)和 [nft 文件](fixtures/after.nft)。默认用 Wasm，可加 `--target js`。文件须是本地普通文件，每份最多 262,144 字节，使用 UTF-8。运行时请保持文件不变，程序依次读取两份文件，不锁定跨文件快照。

| 本地 Git 目录（相对仓库根，可改） | 固定开发提交 |
| --- | --- |
| `--fw ../Moon-Fwcheck` | `5467c55c053c13cd432ff738557df199c69763ac` |
| `--nft ../Moon-Ntwcheck` | `d1db8146421a8c51d69653f9a03a4aea8e5b61dc` |

[脚本](../../scripts/p23.py)每次用本地 `git archive` 在新的临时目录组装工作区，核对提交、实际包路径、版本和导入关系后运行。目录名若为 `Moon-Nftcheck`，请显式传 `--nft ../Moon-Nftcheck`。无需切换上游分支，不在现有模块运行更新。注册表中的同版本 nft 包缺少切点接口，请通过脚本运行。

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
- [MoonBit 核心](audit.mbt)用 `range.compare` 自比取格界及已判动作。按 `Chain.dport_cuts` 的相邻切点取左端点，一次 `evaluate` 后与旧格求交。65536 只作哨兵。nft 解析失败、不支持、超过 8,192 个代表或 8,388,608 次候选检查均停止，不拆批重算。

运行 `python -B scripts/p23.py --check` 在 Wasm 和 JS 上执行 [MoonBit 测试](audit_wbtest.mbt)及[逐端口独立复算](check.py)，包含等价、双向变化、端点、预算和拒绝边界。见[本机验收](../../docs/compatibility.md#p23-迁移审核)。
