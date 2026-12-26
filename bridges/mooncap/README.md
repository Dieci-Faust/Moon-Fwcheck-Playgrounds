# P3 · 从合成 PCAP 回放规则变更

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

- [`queries(Bytes)`](bridge/queries.mbt)接受经典 PCAP 2.4、`LINKTYPE_RAW=101`、1–256 条未分片的 IPv4/TCP 记录。普通以太网链路和 PCAPNG 不在本版范围。Wasm [命令](cmd/queries/main.mbt)限制输入为 1 MiB。
- 保留原方向、物理顺序和重复包。第 `n` 条物理记录对应查询下标 `n−1`。只输出源地址、目的地址、协议和两端口，不推断连接状态、路由或接口。查询仍含地址信息，分享前需复核。
- 遇到截断、不支持的记录、长度不符或校验和错误时整批拒绝，退出 `2`，标准输出为空。标准错误报告记录号和原因，`0` 表示文件级错误。若文件恰好少了若干条完整记录，PCAP 自身无法说明原来有多少条，因此样例另核对记录总数。
- [测试](bridge/queries_wbtest.mbt)覆盖倒序时间戳、方向反转、重复包、记录数边界、截断、长度、校验和与不支持的输入。程序不抓包、不发包，不读取系统防火墙。

## 样例来源

`fixtures/` 中的 [before.v4](fixtures/before.v4)、[after.v4](fixtures/after.v4)、[packets.json](fixtures/packets.json) 分别来自主仓 [v0.3.0 的 examples](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/00229a37fce219b64696ff517eae9aab92919b41/examples) 下的 `ai-order.v4`、`compare/after.v4` 和 `compare/packets.json`，内容未修改，适用 [Apache-2.0](fixtures/LICENSE)。
