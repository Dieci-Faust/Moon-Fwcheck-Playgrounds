# P3 / P8 · 从离线抓包回放规则变更

P8 的[双栈示例和自定义输入](../../docs/replay.md#p8-双栈演示)支持 1–256 条记录。运行 `python scripts/replay.py --demo-capture` 一次验证 Ethernet II、PCAPNG、IPv4/IPv6、TCP/UDP 和分批复算。下面保留 P3 的四包基线，便于单独测试解码器。

两版策略都允许管理网 SSH，放行它的依据却变了。这个实验用 [MoonCap 0.1.0](https://github.com/usagi-star/mooncap/tree/v0.1.0) 解码合成记录，通过 Moon-Fwcheck 的公开 `Packet::new` 检查查询，再用主仓发布的 `compare` 找出第一次分歧和最终裁决。

## 一次跑完

在本仓根目录运行。首次使用可先执行 `moon -C bridges/mooncap update`。

```sh
python scripts/check_consumer.py mooncap
```

脚本分别运行 Wasm 和 JS，核对两端输出与[主仓参考查询](fixtures/packets.json)的顺序和内容，再把实际查询与参考查询分别送入同一个 `compare`，要求整份报告逐字节一致。回放使用 IPv4 `filter/INPUT`，目的地址 `198.51.100.20`，TCP 源端口 42000。

| 记录 | 合成查询 | [原规则](fixtures/before.v4) | [修改后](fixtures/after.v4) | 变化 |
| --- | --- | --- | --- | --- |
| 1 | 外部 → Redis 6379 | 第 6 行放行 | 第 7 行丢弃 | 裁决 |
| 2 | 外部 → HTTPS 443 | 第 6 行放行 | 第 6 行放行 | 无 |
| 3 | 外部 → SSH 22 | 第 6 行放行 | 第 3 行默认丢弃 | 裁决 |
| 4 | 管理网 → SSH 22 | 第 6 行放行 | 第 8 行放行 | 仅路径 |

第 4 条在第 6 行就出现分歧。新策略跳过第 6、7 行，最后命中第 8 行。只比较最终裁决会漏掉这次变化。

[验收脚本](../../scripts/check_mooncap.py)首次下载 [v0.3.0 的 main.wasm](https://github.com/Dieci-Faust/Moon-Fwcheck/releases/tag/v0.3.0)，核对 SHA-256 后缓存在 `bridges/mooncap/_build/fwcheck-v0.3.0.wasm`。已有附件可用 `python scripts/check_consumer.py mooncap --cli PATH_TO_MAIN_WASM`，同样检查摘要。依赖及附件齐备后可断网复测。

## 只取查询或查看完整报告

进入 `bridges/mooncap` 目录。第一条命令只输出查询数组。[样例](bridge/sample.mbt)在内存中独立构造四条无载荷记录，不读取参考查询。第二条命令使用上一步验收后缓存的 CLI 直接回放。

```sh
moon run . --target js
moon run . --target wasm | moonrun _build/fwcheck-v0.3.0.wasm -- compare fixtures/before.v4 fixtures/after.v4 -
```

## 复用离线转换器

在 Bash 中通过标准输入读取合成或经授权脱敏的文件。PowerShell 使用下面的 Python 二进制输入示例，避免文本解码改写字节。

```sh
moon run cmd/queries --target wasm < sample.pcap
```

```powershell
python -c "import subprocess; subprocess.run(['moon','run','cmd/queries','--target','wasm'],stdin=open('sample.pcap','rb'),check=True)"
```

- [`queries(Bytes)`](bridge/queries.mbt) 和 Wasm [命令](cmd/queries/main.mbt)接受 1–256 条记录，文件最多 1 MiB。容器与链路可按下表组合。

| 层次 | 接受范围 |
| --- | --- |
| 经典 PCAP | 2.4，大小端，微秒或纳秒 |
| [PCAPNG](bridge/pcapng.mbt) | 单节 1.0，大小端，一个或多个 IDB，正数 snaplen。只从增强数据包块 EPB 提取记录，允许接口统计块 ISB。拒绝简单包、未知块、第二节与损坏的块长度 |
| 链路 | 原始 IP（101）、Ethernet II（1）。允许最多两层 0x8100 / 0x88a8 VLAN 标签。允许无填充或全零填充到 60 字节，拒绝显式 FCS |
| IP | IPv4 或 IPv6，可混合。拒绝分片及 IPv6 扩展头。核对 IPv4 首部校验和、IP 长度和记录长度 |
| 传输 | TCP、UDP。核对传输层校验和与 UDP 长度。只有 IPv4 UDP 可以省略校验和 |

- 保留原方向、物理顺序和重复包。第 `n` 条物理记录对应查询下标 `n−1`。只输出源地址、目的地址、协议和两端口，不推断连接状态、路由或接口。查询仍含地址信息，分享前需复核。
- 遇到截断、不支持的记录、长度不符或校验和错误时整批拒绝，退出 `2`，标准输出为空。标准错误报告记录号和原因，`0` 表示文件级错误。PCAPNG 元数据错误还会给出块号。若文件恰好少了若干条完整记录，文件自身可能无法说明原来有多少条，可用已有报告加 `--verify DIR --pcap FILE` 对照。
- [原始测试](bridge/queries_wbtest.mbt)、[双栈报文测试](bridge/datagrams_wbtest.mbt)和 [PCAPNG 测试](bridge/pcapng_wbtest.mbt)覆盖倒序时间戳、方向反转、重复包、记录数边界、截断、长度、校验和与不支持的输入。程序不抓包、不发包，不读取系统防火墙。

## 端到端验收

从仓库根目录运行 `python scripts/check_capture.py`，它用 Python 标准库生成独立校验向量，在临时目录比较 RAW PCAP 和 Ethernet II PCAPNG 的回放证据。若另装了 `dpkt==1.9.8`，可加 `--dpkt` 复测独立写入的 256 条混合记录。该包仅用于可选对照。

## 样例来源

`fixtures/` 中的 [before.v4](fixtures/before.v4)、[after.v4](fixtures/after.v4)、[packets.json](fixtures/packets.json) 分别来自主仓 [v0.3.0 的 examples](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/00229a37fce219b64696ff517eae9aab92919b41/examples) 下的 `ai-order.v4`、`compare/after.v4` 和 `compare/packets.json`，内容未修改，适用 [Apache-2.0](fixtures/LICENSE)。

[before.v6](fixtures/before.v6)、[after.v6](fixtures/after.v6) 和 [P8 输入生成器](../../scripts/capture_samples.py)为本仓合成示例。两个规则文件在第 3 行对 UDP 53 分别放行和丢弃。
