# 用五个开源项目的规则做离线追踪

## 30 秒速览 · OpenStack 删除两条 DROP，哪条查询变了？

下载[本仓库源码](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/archive/refs/heads/main.zip)，在 VS Code 桌面版安装 [Moon-Fwcheck 0.8.0](../../../vscode-extension/README.md#用现有-json-一次查多条)。以下文件都在 [fixtures/openstack-neutron](fixtures/openstack-neutron/)。

1. 点左侧 Moon-Fwcheck 盾牌 →「打开规则」，选 [before.v4](fixtures/openstack-neutron/before.v4)。点「导入 JSON 追踪」，选 [before.json](fixtures/openstack-neutron/before.json)。
2. 在第 2 项（`FORWARD`，UDP 53）点「停止位置」，找到第 6 行的 `DROP`。
3. 用同样的步骤依次打开 [after.v4](fixtures/openstack-neutron/after.v4) 和 [after.json](fixtures/openstack-neutron/after.json)。第 2 项现在按第 3 行声明的默认策略 `ACCEPT` 放行。

两次查询完全相同。第 1、3 项都从 `INPUT` 进入，始终在第 4 行放行。旧版第 5 行的 TCP 丢弃规则已被第 4 行遮蔽，删除它对这批查询没有影响。

**请逐份导入。** P12「比较两版」固定从 `filter/INPUT` 开始，只接收五元组。保留 JSON 里的 `chain` 和接口字段，才能复现指定入口和路径。

## 再试八份规则

在 [fixtures](fixtures/) 对应目录打开 `.v4` 或 `.v6`，再导入同名 `.json`。

| 目录 | 规则 | 观察重点 |
| --- | --- | --- |
| [moby](fixtures/moby/) | `internal.v4` | 同桥通信在 `br-on` 放行、`br-off` 丢弃。第 5 项缺入接口，在 `ISOLATE` 第 10 行未裁决。 |
| | `published.v4` | 从 `FORWARD` 进入遇到 `conntrack` 未裁决。直接查 `PUBLISH`，TCP 80 放行、81 丢弃。 |
| [kubernetes](fixtures/kubernetes/) | `health.v4` | TCP 30000 放行，TCP 30001 和 UDP 30000 都按默认策略丢弃。 |
| | `endpoints.v4` | 从 `FORWARD` 进入遇到 `conntrack` 未裁决。直接查子链，无端点返回 `REJECT`，无本地端点返回 `DROP`。 |
| [flannel](fixtures/flannel/) | `forward4.v4`、`forward6.v6` | 源或目的在网段内就放行。两者都在时，第 5 行先命中。 |
| [go-iptables](fixtures/go-iptables/) | `pairs.v6`、`counter.v4` | IPv6 第 2 项地址配对不符，默认丢弃。IPv4 第 5 行带计数前缀 `[99:42]`，仍放行 TCP 1337。 |

## 在仓库根目录复核

需要 MoonBit、Python 3.10+ 和 Node.js 24.5+。首次联网运行 `moon -C bridges/minimal-consumer update` 和 `python scripts/check_consumer.py` 准备依赖。

```sh
python scripts/check_cases.py
python scripts/check_cases.py openstack-neutron/before.v4
python scripts/check_cases.py --verify-sources
```

默认离线检查全部 10 份规则、36 条查询。第二条按 `目录名/规则文件名` 精确选择一份，第三条额外联网核对固定版本的上游文件和三项模拟动作。另可[离线复核 28 项真实内核对照](../../../docs/kernel/)。[清单](catalog.json) 记录来源、摘要和逐项预期。`@` 后是本地规则的停止行号，`default` 表示链默认策略，`unknown` 表示未裁决。

公开案例必须包含一张明确写出 `*filter` 和 `COMMIT` 的完整表。只有裸规则时，解析器可能推定默认 `ACCEPT`，这类片段无法证明链声明的默认策略。构建[编辑器引擎](../../vscode/README.md#在仓库根目录构建)后，运行 `node scripts/check_case_editor.mjs` 可逐条对照单包与批量追踪、停止行和选区。脚本另给 Moby 网桥的第 5 项补上 `br-off`，应在第 10 行丢弃，这项补查单独核对。

## 来源与改编

下列链接固定到上游提交和行号。查询与预期均由本仓编写。上游测试、文档和生成器提供规则出处，下方三项可对照模拟场景的终止动作。追踪只覆盖所选 `filter` 片段，未模拟 NAT、路由和连接状态。子链结果不能证明完整入口可达或服务可用。

| 上游项目 | 取材与改编 | 许可 |
| --- | --- | --- |
| OpenStack Neutron | 按[删除规则测试](https://github.com/openstack/neutron/blob/8b7193b8b7d88f216b6ab89814750d9e8a2ed779/neutron/tests/unit/agent/linux/test_iptables_manager.py#L518-L543)中的初始列表和两条删除操作构造前后两版。上游只断言指定规则是否保留。 | [Apache-2.0](https://github.com/openstack/neutron/blob/8b7193b8b7d88f216b6ab89814750d9e8a2ed779/LICENSE) |
| Moby | 从生成文档提取[桥接隔离](https://github.com/moby/moby/blob/02a6a8329638181e54b7e3d9afbcd70a99bba381/integration/network/bridge/iptablesdoc/generated/usernet-internal.md#L71-L109)和[端口发布](https://github.com/moby/moby/blob/02a6a8329638181e54b7e3d9afbcd70a99bba381/integration/network/bridge/iptablesdoc/generated/usernet-portmap.md#L59-L81)规则，简化链名、桥名和地址。 | [Apache-2.0](https://github.com/moby/moby/blob/02a6a8329638181e54b7e3d9afbcd70a99bba381/LICENSE) · [NOTICE](https://github.com/moby/moby/blob/02a6a8329638181e54b7e3d9afbcd70a99bba381/NOTICE) |
| Kubernetes | 从 [kube-proxy 测试](https://github.com/kubernetes/kubernetes/blob/83ac48fc3a61a6e5a05246f1b1f73147d353c33c/pkg/proxy/iptables/proxier_test.go#L1385-L1395)提取健康检查和两类端点规则，替换地址、缩短链名，设置默认丢弃。 | [Apache-2.0](https://github.com/kubernetes/kubernetes/blob/83ac48fc3a61a6e5a05246f1b1f73147d353c33c/LICENSE) |
| Flannel | 按[双栈生成器](https://github.com/flannel-io/flannel/blob/0fe97c434f5eae781bd13bb8901006ea49878ed5/pkg/trafficmngr/iptables/iptables.go#L210-L231)构造两份转发规则，替换网段和链名，另设默认丢弃。 | [Apache-2.0](https://github.com/flannel-io/flannel/blob/0fe97c434f5eae781bd13bb8901006ea49878ed5/LICENSE) |
| CoreOS go-iptables | 从[列表测试](https://github.com/coreos/go-iptables/blob/04669a0474e3f0ca964cd70547c07b1df02255ad/iptables/iptables_test.go#L304-L423)和[输出格式测试](https://github.com/coreos/go-iptables/blob/04669a0474e3f0ca964cd70547c07b1df02255ad/iptables/iptables_test.go#L719-L735)保留地址配对和计数前缀，补充入口及默认丢弃策略。 | [Apache-2.0](https://github.com/coreos/go-iptables/blob/04669a0474e3f0ca964cd70547c07b1df02255ad/LICENSE) |

Kubernetes [TestTracePacket 的三项断言](https://github.com/kubernetes/kubernetes/blob/83ac48fc3a61a6e5a05246f1b1f73147d353c33c/pkg/proxy/iptables/proxier_test.go#L1520-L1540)使用同一组上游规则。`--verify-sources` 核对 TCP 端口和对应动作，分别为 endpoints 第 3 项 DROP、health 第 1 项 ACCEPT、endpoints 第 2 项 REJECT。上游[在 NAT 后手动运行四条子链](https://github.com/kubernetes/kubernetes/blob/83ac48fc3a61a6e5a05246f1b1f73147d353c33c/pkg/proxy/iptables/proxier_test.go#L1307-L1326)，未指定源端口。本地更换了地址和入口，这些模拟断言不能核对完整的 FORWARD 路径或停止行。

Kubernetes 另有[上游模拟报文测试](https://github.com/kubernetes/kubernetes/blob/83ac48fc3a61a6e5a05246f1b1f73147d353c33c/pkg/proxy/iptables/proxier_test.go#L2498-L2551)，期望健康检查端口 TCP 30000 被放行。本仓替换了地址并缩减了规则，所有案例都属于[已见样本](../../../docs/holdout.md)。

[NOTICE](NOTICE) 收录相关版权声明、Moby 适用声明和 Apache-2.0 许可全文。
