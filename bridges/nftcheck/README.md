# 用同一组报文对照 nftables 与 iptables

从 Playgrounds 根目录运行。初次使用时用 `moon -C bridges/nftcheck update` 刷新 Mooncakes 索引。只需要本仓和注册表里的 [Moon-Nftcheck 0.1.0](https://mooncakes.io/docs/Dieci-Faust/moon_nftcheck) 与 [Moon-Fwcheck 0.3.0](https://mooncakes.io/docs/Dieci-Faust/moon_fwcheck)。

```sh
moon -C bridges/nftcheck run . --target wasm
moon -C bridges/nftcheck run . --target js
```

两个命令都按原顺序用[四条 TCP 查询](../mooncap/fixtures/packets.json)比较三份 nft 规则与同一份 [iptables 保存文件](../mooncap/fixtures/after.v4)。每条查询先列出序号、五元组、INPUT 证据和 nft 最终裁决，再列出 nft 的路径。以 [multichain.nft](fixtures/multichain.nft) 的 HTTPS 为例。

```text
#2 tcp 203.0.113.9:42000 -> 198.51.100.20:443 | INPUT ACCEPT rule L6:1 | nft DROP (different)
  -10: entry.gate ACCEPT rule L11:9 -> 10: services.gate DROP policy L3:45
```

iptables 第 6 行放行。nft 先到优先级 −10 的链，第 11 行放行后，仍会进入优先级 10 的链。那里只有管理网的 SSH 例外，HTTPS 落到第 3 行的默认丢弃。行列均从 1 开始，`rule` 指规则，`policy` 指链的默认策略。`same` 和 `different` 只比较这条报文的最终动作。

| 规则 | 复核重点 |
| --- | --- |
| [单链](fixtures/input.nft) | 四条查询在两侧的最终动作分别相同。只将 nft SSH 来源缩至 `192.0.2.0/30`，第 4 条来自 `192.0.2.10` 的 SSH 查询在 nft 侧从 ACCEPT 变为 DROP |
| [跨表多链](fixtures/multichain.nft) | 第 1 条在入口链丢弃，路径到此结束。第 2 条在下一条链丢弃 |
| [同优先级](fixtures/tied.nft) | `unordered` 组内顺序未知。`required` 表示每种合法顺序都会经过，`possible` 表示可能经过。第 1 条有两条可能丢弃它的链，第 4 条经过两条同级链后才继续到 audit |

## 用自己的文件

`cmd/compare` 使用 Wasm，依次传入 nft 文件、原始查询 JSON 和 iptables 保存文件。用 `moon -C` 时相对路径从模块目录计算，也可以传入绝对路径。

```sh
moon -C bridges/nftcheck run cmd/compare --target wasm --release -- fixtures/multichain.nft ../mooncap/fixtures/packets.json ../mooncap/fixtures/after.v4
```

第二个参数换成 `-` 就能从标准输入读取。下面从仓库根目录构建并在 Bash 里把 [MoonCap](../mooncap/) 的合成报文直接传给对照命令。

```sh
moon -C bridges/nftcheck build cmd/compare --target wasm --release
moon -C bridges/mooncap run . --target wasm --release | moonrun bridges/nftcheck/_build/wasm/release/build/cmd/compare/compare.wasm -- bridges/nftcheck/fixtures/tied.nft - bridges/mooncap/fixtures/after.v4
```

- 输入为 UTF-8，每份最多 6,291,459 字节，接受文件开头的单个 BOM。解析器另有文本和批量上限。只处理 [Moon-Nftcheck 支持的 IPv4 input 基础链子集](https://github.com/Dieci-Faust/Moon-Nftcheck/tree/93f2d96a88e1390951c3a6df82bae71cd0a964b3)和完整的 IPv4 `filter/INPUT` 保存表。
- 查询是非空 JSON 数组，最多 8,192 项。每项恰好有 `src`、`dst` 两个规范 IPv4 地址、`proto` 值 `"tcp"`、`sport` 与 `dport` 两个 0–65535 的十进制整数。保留重复项。MoonCap 也能解出 UDP 和 IPv6，混入这些查询时整批拒绝。
- 成功退出 0，包括两侧动作不同的情况。命令参数、文件、格式、模型范围或证据有问题时退出 2，只向标准错误输出诊断。诊断中的 `packets[3]` 指报告的第 4 条。缺接口、缺 COMMIT 和命中 REJECT 都不会输出部分结论。

## 验收与来源

运行 `python scripts/check_consumer.py nftcheck`。两种后端的演示须逐字节一致，再与[手写预期](fixtures/expected.txt)比对。[命令测试](../../scripts/check_nftcheck.py)另核对文件和实际 MoonCap 输出。[对照代码](replay/replay.mbt)先把原始 JSON 交给 Moon-Nftcheck，再按序号用 Moon-Fwcheck 根包复查 INPUT 动作、来源与停止行列。两条路径使用相同的 iptables 引擎。这里的样例仅用于离线回归，不加载系统规则、不发包，也不构成内核实测或两套策略等价的证明。

`input.nft` 按四条查询编写。`multichain.nft` 和 `tied.nft` 取自 [Moon-Nftcheck 93f2d96](https://github.com/Dieci-Faust/Moon-Nftcheck/tree/93f2d96a88e1390951c3a6df82bae71cd0a964b3/fixtures)，与本仓同为 [MIT](../../LICENSE)，版权归 Dieci-Faust。复用的 [MoonCap 样例](../mooncap/fixtures/)来自 Moon-Fwcheck v0.3.0，保留 [Apache-2.0](../mooncap/fixtures/LICENSE)。
