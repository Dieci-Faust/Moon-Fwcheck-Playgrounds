# 用真实 Linux 内核核对公开查询

2026-12-27 在 WSL2 的隔离网络里实测。公开案例 36 项中，**28 项可比，28 项的裁决、规则命中或默认策略类型、停止行均与内核一致**。另测 1 个接口对照和 4 个放行变化查询，五项也一致。内核提供独立裁决依据。案例来自已经看过的规则，不能据此估算外部留出集或生产准确率。

## 离线复核

在仓库根目录按 [README](../../README.md#在本地生成和复验) 准备 MoonBit、Python 和 Node.js，先运行一次 `python scripts/check_consumer.py` 准备依赖。

```sh
python scripts/test_kernel.py
python scripts/check_kernel.py
```

两条命令均预期退出 0，无需 Linux、管理员权限或发包。第二条从[归档的前后计数表](observations.json)重算每项查询的裁决和原文件行号，再用这些结果检查[已发布根包的 Wasm 与 JS 调用](../../bridges/minimal-consumer/cases/main.mbt)。`default:ACCEPT@3` 表示第 3 行声明的默认放行。对照不读取案例清单中的手写裁决作为答案。CI 在三平台复核同一份记录。

| 公开案例 | 可比数 / 总数 | 内核确认的结果 |
| --- | ---: | --- |
| OpenStack 删除前后 | 6 / 6 | 第 2 项 UDP 53 在 FORWARD 从第 6 行 DROP 变为第 3 行默认 ACCEPT |
| Moby internal | 4 / 5 | 依次在第 7、8、11、12 行终止。第 5 项缺入接口，不能代填 |
| Moby published | 0 / 4 | 前两项依赖连接状态，后两项直接进入 PUBLISH |
| Kubernetes health | 3 / 3 | TCP 30000 在第 5 行放行，另外两项默认丢弃 |
| Kubernetes endpoints | 0 / 3 | 第 1 项依赖连接状态，另两项直接进入子链 |
| Flannel 双栈 | 8 / 8 | 两族均依次在第 5、6、5 行放行，末项第 2 行默认丢弃 |
| go-iptables 双栈 | 7 / 7 | IPv6 地址配对有 1 项默认丢弃，IPv4 带计数前缀的第 5 行只放行 TCP 1337 |

28 项中 INPUT 和 FORWARD 各 14 项，TCP 和 UDP 各 14 项，IPv4 有 20 项，IPv6 有 8 项。16 项命中放行规则，4 项命中丢弃规则，另有 1 项默认放行、7 项默认丢弃。排除的 8 项没有计入一致数或错误数。[上游的三项模拟断言](../../bridges/minimal-consumer/cases/README.md#来源与改编)单列，未纳入内核统计。

- **接口对照**　只给 Moby internal 第 5 项补 `br-off`，内核在 ISOLATE 第 10 行丢弃。补 `br-on` 与原第 1 项完全相同，内核在 BRIDGE 第 7 行放行。原始缺接口查询仍然未裁决。
- **[P14 两个源地址](../../bridges/policy/README.md#按网段核对放行变化)**　旧版两包均在第 2 行默认 DROP。新版 `.0` 在第 3 行 REJECT，`.1` 在第 4 行 ACCEPT。内核只核对这四个具体裁决，策略验证器另按要求计算回归。

## 按固定计划重新采集

**仅在允许创建隔离网络的 Linux 或 WSL2 环境运行。** 本次为非特权用户、Linux 6.18.54.1-microsoft-standard-WSL2、Python 3.12.3、iptables 和 ip6tables 1.8.10（nf_tables）。需要 Python 3.12+、unshare、iproute2、iptables、ip6tables 和用户命名空间。以下第一条命令会在临时网络命名空间内加载规则并发送合成报文。第二条可在已准备好 MoonBit 的系统上执行。

```sh
python3 scripts/probe_kernel.py --out _build/kernel-new.json
python scripts/check_kernel.py _build/kernel-new.json
```

先确保 `_build` 目录存在，输出文件须为新路径。普通扩展、报告生成器、初筛和 CI 均不会启动采集。若环境禁止用户命名空间，请改用离线复核。

1. [计划](../../scripts/kernel_cases.py)按公开清单编号固定查询、规则和排除项。采集只接受这一批输入，每个查询限定 30 秒。任何采集错误、超时或证据不全都会中止整批，不能把失败记为 DROP。
2. [采集器](../../scripts/probe_kernel.py)对每项启动独立的 `unshare -Urn`，在其中再隔离发包端和过滤端。两端初始只有未启用的回环接口且路由为空。用 veth 相连，按目的地址配置本地接收或转发。不同出口使用 dummy，进出同名时路由回同一接口。网桥名只复现接口匹配条件，未搭建真实网桥或容器。
3. 过滤端先检查初始规则为空，再执行 `restore --test` 和实际恢复。在入口插入一条没有跳转目标的精确五元组及接口计数规则，OUTPUT 丢弃本地响应。发送一个 TCP SYN 或 UDP 数据报，前后各读一次 `save -c`。判定依据来自计数器，未使用连接响应或超时。原始规则无须改写，带初始计数的规则按默认恢复方式从零计数。
4. [复核器](../../scripts/check_kernel.py)核对隔离记录、命令退出码、两侧整表、入口计数、必经跳转、唯一终止规则或入口默认策略。按链内序号映射回原文件，允许内核工具补出的 TCP 模块及默认 REJECT 参数。计数不证明完整执行次序、真实服务可达性或原始记录来源的真实性。归档文件另有固定 LF 摘要，换一轮实测请使用新文件，保留原记录。
