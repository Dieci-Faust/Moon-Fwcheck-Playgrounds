# P10 可复现的变更评审

[四地址样例](../bridges/policy/README.md#首个反例和新增回归)在两版中都违反同一项 SSH 要求。评审报告区分已有违反和新增回归，接收者可在另一台机器独立重建并核对摘要。

## 先看一次结果

本版的策略和编辑器模块需要 Mooncakes 上的[主包 0.5.0](mooncakes.md)，SARIF 和回放 CLI 仍使用 0.3.0。请先核对[依赖源码摘要](#记录绑定哪些内容)。复验历史记录请保留当时的检出、工具链、依赖和原件。

使用 MoonBit 1.0.0-rc3、Python 3.10+ 和 Node.js 24.5+。在可信的 Playgrounds 副本根目录执行。若 `_build/review` 已有旧版报告，先看[复验旧记录](#复验旧记录)。

```sh
moon -C bridges/policy update
python scripts/review.py
python scripts/review.py --offline --verify _build/review
```

两条 Python 命令都应返回 **4**，各输出一行 JSON。

| 字段 | 值 | 解释 |
| --- | ---: | --- |
| `complete` | `true` | 两侧范围和所选路径均已生成并核对，复验模式下还与保存的原件一致 |
| `summary.violated` | 1 | 新版违反一项要求 |
| `existingViolationChecks` | 1 | 这项要求中，前两个地址以前就被丢弃 |
| `regressedChecks` | 1 | 同一项要求中，后两个地址从放行变为丢弃 |
| `previouslyUnknownChecks` | 0 | 没有旧版未知、新版违反的地址 |

计数单位是**要求**。重复的要求各计一次，同一项可以同时属于多个类别，不能把三种违反来源相加当作新版违反总数。`summary` 中符合、违反、未知互斥。已有确定违反的要求仍可能包含未裁决地址，`undecidedChecks` 统计新版含任意未知的要求。任一侧缺少 filter 表或含推定默认放行时，分别计入 `missingTableChecks`、`implicitDefaultAcceptChecks`。

要定位规则，用 VS Code 扩展 0.5.0 或更新版本打开 **`_build/review/regressions.json`**。新版首个反例 `.0` 两侧均停在第 2 行。新增回归 `.2` 停在旧版第 3 行和新版第 2 行。`review.json` 是复验记录，供命令行核对。同目录的 `policy.json` 仍可单独打开。从扩展 0.9.0 起，两个入口都可按要求查看[三类违反来源](../bridges/policy/README.md#同一项要求的三类来源)和[放行变化](../bridges/policy/README.md#按网段核对放行变化)，具体网段仅在本地展开，评审摘要仍按要求计数。

## 可信输入与候选提交

**使用 `--candidate` 或 `--candidate-commit` 时，生成和复验都必须指定 `--baseline`。** 遗漏时退出 `2`，输出 `complete=false` 和 `error="input"`。无参数运行仍使用四地址演示。

评审者在干净的可信副本中运行检查程序。基线目录由评审者提供，包含旧版规则 `before.v4` 和独立声明的 [`requirements.json`](../bridges/policy/README.md#自定义要求)。候选方只提供一份新版规则。

### 从文件读取

先确认要求覆盖了要检查的地址。对同一份 [SSH 新规则](../bridges/policy/fixtures/after.v4)，[四地址基线](../bridges/policy/fixtures/four/)仅检查 `192.0.2.0/30` 的 TCP 22，返回 `0`。[管理网基线](../bridges/policy/fixtures/)包含三项要求，能找出失去 SSH 权限的 `192.0.2.128/25`。下列两条命令都返回 `4`，已有违反为 0 项，新增回归为 1 项。

```sh
python scripts/review.py --baseline bridges/policy/fixtures --candidate bridges/policy/fixtures/after.v4 --out _build/ssh-change
python scripts/review.py --baseline bridges/policy/fixtures --candidate bridges/policy/fixtures/after.v4 --offline --verify _build/ssh-change
```

### 从 Git 提交读取

在包含 P9 提交的本地仓库中运行。评审者指定完整提交 ID 和仓库相对路径。命令只读取该提交中普通文件的原始字节，拒绝目录、链接和越界路径，不检出或执行候选脚本。以下命令使用四地址基线，均返回 `4`。

```sh
python scripts/review.py --baseline bridges/policy/fixtures/four --candidate-commit 17e1f9b169dc4db3985afdd0c14a19eb8d5a0edc --rule bridges/policy/fixtures/four/after.v4 --out _build/from-commit
python scripts/review.py --baseline bridges/policy/fixtures/four --candidate-commit 17e1f9b169dc4db3985afdd0c14a19eb8d5a0edc --rule bridges/policy/fixtures/four/after.v4 --offline --verify _build/from-commit
```

### 复验旧记录

评审脚本或参与复算的 MoonBit 引擎更新会改变 `checkerSha256`。0.9.0 增加[放行变化](../bridges/policy/README.md#按网段核对放行变化)和默认策略核对，仍能直接打开旧版的 `policy.json` 和 `regressions.json`。P10 完整复验须匹配原检查程序。请保留旧报告目录，在生成时的提交和工具版本下，用原基线与候选参数复验。首版 P10 对应[提交 `ceb3396`](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/commit/ceb3396f03a721fd9ebb6af332123567feed2758)，当时省略基线会使用四地址样例。

用新版重评候选时，显式选择基线并用 `--out` 指定新目录。重跑内置演示可执行 `python scripts/review.py --out _build/review-new`，复验时用 `--offline --verify _build/review-new`。

## 交给另一台机器

1. 固定可信检查程序的提交、输入来源与工具版本。生成端保留 `review.json` 和同目录证据。用 PowerShell 的 `(Get-FileHash _build/review/review.json -Algorithm SHA256).Hash.ToLowerInvariant()` 或 Linux 的 `sha256sum _build/review/review.json` 取得记录摘要。通过独立可信渠道交付 64 位小写十六进制摘要。
2. 接收端从可信来源准备相同的程序和输入，按 `tools` 安装相同版本，首次使用时[刷新索引](#先看一次结果)。把 `EXPECTED_SHA256` 换成收到的摘要，选一个新目录。自定义输入需同时传入原来的基线与候选参数。

```sh
python scripts/review.py --expect-sha256 EXPECTED_SHA256 --out _build/rebuilt
python scripts/review.py --expect-sha256 EXPECTED_SHA256 --offline --verify _build/rebuilt
```

3. 第一条命令独立重建并在发布前检查摘要。第二条还会逐字节核对原件。如果交接的是完整报告目录，直接对该目录使用 `--verify`，仍须提供独立输入。同一套输入和证据一起被替换时，只有独立的可信依据能识别替换。

**离线前置条件**　最简单的方式是在接收端用相同工具链先完成一次联网生成。离线构建需要 Mooncakes 注册表索引、三个模块内已安装的 `.mooncakes/` 源码、MoonBit core 和固定 CLI。仅复制项目的 `.mooncakes/` 仍会缺少注册表索引。CLI 可放在 `_build/fwcheck-v0.3.0.wasm`，也可指定 `--cli PATH`。查看现有报告只需 VSIX。

### 记录绑定哪些内容

- `moon-fwcheck-review/v1` 记录两版规则、要求和 P9 清单的 SHA-256。P9 继续关联原 P7 包和独立回放。候选来源按内置样例、外部文件或 Git 提交区分。Git 模式还记录提交和相对路径。文件模式以内容摘要识别输入，来源的授权和保管须另行确认。
- `tools` 记录 moon、moonc、moonrun 的版本和构建提交以及 Node、Python 的精确版本。`cliSha256` 绑定主仓 v0.3.0 CLI。`checkerSha256` 绑定评审脚本、参与构建的 MoonBit 源码、模块与包配置、嵌入的 SARIF Schema。
- [依赖校验](../scripts/review_environment.py)固定三份 `moon.mod` 和五份依赖源码。策略与编辑器使用主包 0.5.0，SARIF 仍用 0.3.0，两版不能互换。另核对 IPSet、JSON Schema 和间接依赖 `bobzhang/referencing@0.1.5`。按相对路径排序，把 UTF-8 路径、零字节和文件的原始 SHA-256 摘要依次送入 SHA-256。目录位置、时间和权限不参与。联网准备后及离线构建前均检查实际安装内容。
- 记录不含绝对安装路径或生成时间。它不能认证发布者、运行机器或编译器的来源。完整目录保留规则、地址和要求，请只在授权范围内使用。仅公开脱敏统计。

### 退出码

| 退出码 | 含义 |
| ---: | --- |
| 0 | 证据完整，新版全部符合 |
| 4 | 证据完整，新版存在确定违反，优先于未知 |
| 3 | 证据完整，新版无确定违反，至少一项未知 |
| 2 | 无完整结论。输入错误为 `input`，环境或 CLI 校验失败为 `environment`，超限或缺少预算内的追踪为 `limit`，复验或交接摘要不符为 `verification` |

失败时不发布新报告，保留已有文件。

## 连接性与自动验收

[工作流](../.github/workflows/minimal-consumer.yml)的 21 个三平台模块作业和两个 Ubuntu 评审作业都使用 [MoonBit RC3](../.github/actions/review-tools/install_moonbit.py)。固定 `moonc 1.0.0-rc3+59b6157b9`，分别校验各平台 SDK 与共用 core 的 SHA-256。两台评审机器还固定 [Node.js 24.14.0 和 Python 3.12.10](../.github/actions/review-tools/action.yml)。旧记录仍需按原工具版本复验。

第一台运行 [P10 验收](../scripts/check_review.py)，把合成样例的记录摘要传给第二台。第二台从同一提交独立生成，比较摘要并离线复验。公开摘要仅解释合成样例，不自动决定实际变更能否合并。

接收作业还下载同次运行的四份产物，检查压缩包摘要，再核对构建作业传递的 VSIX 文件摘要。它用[下载的扩展](../scripts/check_artifacts.py)打开三套回放演示和重建的四地址报告，核对选区、裁决和跳转前的文件检查。两组 M18 示例另核对模板、代表包和两侧停止位置。四份 M19 报告核对普通与紧凑格式的路径一致性、缺失连接状态和右侧预算耗尽的提示，以及只读限制。评审包不另行上传。

v0.13.0 发布后，可从 GitHub [下载完整试用包](https://github.com/Dieci-Faust/Moon-Fwcheck-Playgrounds/releases/download/v0.13.0/Moon-Fwcheck-Playgrounds-0.13.0.zip)。包内有三套回放演示，`moon-fwcheck-range` 下另有[五组 M18 示例和查询模板](../bridges/vscode/README.md#p15-只读范围报告)及[四份 M19 报告](../bridges/vscode/README.md#紧凑格式与固定连接状态)。本节的四地址评审记录需按[开头的步骤](#先看一次结果)单独生成。

若要核对特定提交的 Actions 产物，下载时仍需登录，匿名请求可能返回 `401`。如果所在网络不允许下载，可[从源码构建](../bridges/vscode/README.md#在仓库根目录构建)并在本地生成演示。
