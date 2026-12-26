# P10 可复现的变更评审

一项 SSH 要求在两版都违反。接手的人需要知道，哪些违反早已存在，哪些由本次修改引入，以及证据是否足以复验。这里用[四地址样例](../bridges/policy/README.md#首个反例和新增回归)演示两台机器分别从同一份输入重建，并核对同一个评审摘要。

## 先看一次结果

使用 MoonBit、Python 3.10+ 和 Node.js 24.5+。在可信的 Playgrounds 副本根目录执行。

```sh
moon -C bridges/policy update
python scripts/review.py
python scripts/review.py --offline --verify _build/review
```

两条 Python 命令都应返回 **4**。控制台各输出一行 JSON。四地址样例的关键结果如下。

| 字段 | 值 | 解释 |
| --- | ---: | --- |
| `complete` | `true` | 两侧范围和所选路径均已生成并核对，复验模式下还与保存的原件一致 |
| `summary.violated` | 1 | 新版违反一项要求 |
| `existingViolationChecks` | 1 | 这项要求中，前两个地址以前就被丢弃 |
| `regressedChecks` | 1 | 同一项要求中，后两个地址从放行变为丢弃 |
| `previouslyUnknownChecks` | 0 | 没有旧版未知、新版违反的地址 |

计数单位是**要求**。重复的要求各计一次，同一项可以同时属于多个类别，不能把三种违反来源相加当作新版违反总数。`summary` 中符合、违反、未知互斥。已有确定违反的要求仍可能包含未裁决地址，`undecidedChecks` 统计新版含任意未知的要求。任一侧缺少 filter 表或含推定默认放行时，分别计入 `missingTableChecks`、`implicitDefaultAcceptChecks`。

要定位规则，用 VS Code 扩展 0.5.0 打开 **`_build/review/regressions.json`**。新版首个反例 `.0` 两侧均停在第 2 行。新增回归 `.2` 停在旧版第 3 行和新版第 2 行。`review.json` 是复验记录，供命令行核对。同目录的 `policy.json` 仍可单独打开。

## 可信输入与候选提交

评审者负责提供可信的检查程序、工具链、旧版规则和独立要求。使用干净的可信检出目录，保持其代码和依赖与候选隔离。把旧规则和要求分别命名为 `before.v4` 和 `requirements.json` 放在同一个基线目录。继续使用 [P7 的 1–16 项 IPv4/TCP 要求](../bridges/policy/README.md#自定义要求)。

候选方只提供一份新版规则文件。下例使用仓库已有的 SSH 示例，第一项从整个管理网符合变成后半段违反。命令预期返回 `4`，已有违反计数为 0，新增回归计数为 1。

```sh
python scripts/review.py --baseline bridges/policy/fixtures --candidate bridges/policy/fixtures/after.v4 --out _build/ssh-change
python scripts/review.py --baseline bridges/policy/fixtures --candidate bridges/policy/fixtures/after.v4 --offline --verify _build/ssh-change
```

也可在本地可信 Git 仓库中按完整提交 ID 和仓库相对路径读取候选文件。下面的命令使用已有 P9 提交，可以直接在包含该对象的本仓副本中运行。

```sh
python scripts/review.py --candidate-commit 17e1f9b169dc4db3985afdd0c14a19eb8d5a0edc --rule bridges/policy/fixtures/four/after.v4 --out _build/from-commit
```

省略 `--baseline` 时使用[四地址旧规则和要求](../bridges/policy/fixtures/four/)。`--candidate-commit` 从当前 Git 仓库读取指定普通文件的原始字节，不检出或执行候选脚本。参数 `--rule` 由评审者指定，拒绝目录、链接和越界路径。复验时传入与生成时相同的候选来源和基线，把 `--out` 换成 `--verify`。若检查程序本身来自候选，或基线由候选替换，评审结论便失去了独立依据。

## 交给另一台机器

1. 固定可信检查程序的提交、输入来源与工具版本。生成端保留 `review.json` 和同目录证据。用 PowerShell 的 `(Get-FileHash _build/review/review.json -Algorithm SHA256).Hash.ToLowerInvariant()` 或 Linux 的 `sha256sum _build/review/review.json` 取得记录摘要。通过独立可信渠道交付 64 位小写十六进制摘要。
2. 接收端从可信来源准备相同的程序和输入，对照记录中的 `tools` 安装相同版本。首次准备按上节刷新 Mooncakes 索引。把下面的 `EXPECTED_SHA256` 换成收到的摘要，选一个新目录。自定义输入需同时传入原来的基线与候选参数。

```sh
python scripts/review.py --expect-sha256 EXPECTED_SHA256 --out _build/rebuilt
python scripts/review.py --expect-sha256 EXPECTED_SHA256 --offline --verify _build/rebuilt
```

3. 第一条命令独立重建并在发布前检查摘要。第二条还会逐字节核对原件。如果交接的是完整报告目录，直接对该目录使用 `--verify`，仍须提供独立输入。同一套输入和证据一起被替换时，只有独立的可信依据能识别替换。

**离线前置条件**　最简单的方式是在接收端用相同工具链先完成一次联网生成。离线构建需要 Mooncakes 注册表索引、三个模块内已安装的 `.mooncakes/` 源码、MoonBit core 和固定 CLI。仅复制项目的 `.mooncakes/` 仍会缺少注册表索引。CLI 可放在 `_build/fwcheck-v0.3.0.wasm`，也可指定 `--cli PATH`。查看现有报告只需 VSIX。

### 记录绑定哪些内容

- `moon-fwcheck-review/v1` 记录两版规则、要求和 P9 清单的 SHA-256。P9 继续关联原 P7 包和独立回放。候选来源按内置样例、外部文件或 Git 提交区分。Git 模式还记录提交和相对路径。文件模式以内容摘要识别输入，来源的授权和保管须另行确认。
- `tools` 记录 moon、moonc、moonrun 的版本和构建提交以及 Node、Python 的精确版本。`cliSha256` 绑定主仓 v0.3.0 CLI。`checkerSha256` 绑定评审脚本、参与构建的 MoonBit 源码、模块与包配置、嵌入的 SARIF Schema。
- [依赖校验](../scripts/review_environment.py)固定三份 `moon.mod` 和四个 Mooncakes 包的内容，包括间接依赖 `bobzhang/referencing@0.1.5`。按相对路径排序，把 UTF-8 路径、零字节和文件的原始 SHA-256 摘要依次送入 SHA-256。目录位置、时间和权限不参与。联网准备后及离线构建前均检查实际安装内容。
- 记录不含绝对安装路径或生成时间。它不能认证发布者、运行机器或编译器的来源。完整目录保留规则、地址和要求，请只在授权范围内使用。仅公开脱敏统计。

### 退出码

| 退出码 | 含义 |
| ---: | --- |
| 0 | 证据完整，新版全部符合 |
| 4 | 证据完整，新版存在确定违反，优先于未知 |
| 3 | 证据完整，新版无确定违反，至少一项未知 |
| 2 | 无完整结论。输入错误为 `input`，环境或 CLI 校验失败为 `environment`，超限或缺少预算内的追踪为 `limit`，复验或交接摘要不符为 `verification` |

失败时不发布新报告，保留已有文件。环境或检查程序升级后，原记录可能无法在新版本下逐字节复现。请使用原版本复验，另选新目录生成新版记录。

## 连接性与自动验收

[工作流](../.github/workflows/minimal-consumer.yml)中的原有 18 个作业继续跟随最新版 MoonBit。主分支另有两个 Ubuntu 作业，使用[固定工具链](../.github/actions/review-tools/action.yml)。第一台运行 [P10 验收](../scripts/check_review.py)，把合成样例的记录摘要传给第二台。第二台从同一提交独立生成，比较摘要并离线复验。公开摘要仅解释合成样例，不自动决定实际变更能否合并。

接收作业还下载同次运行的四份产物，检查压缩包摘要，再核对构建作业传递的 VSIX 文件摘要。它用[下载的扩展](../scripts/check_artifacts.py)打开三份下载的演示和重建的四地址报告，核对选区、裁决和跳转前的文件检查。评审包不另行上传。

Git 能访问仓库、Actions 列表可见，都不能证明浏览器能下载附件。下载需登录 GitHub，匿名请求可能返回 `401`。如果浏览器或所在网络不允许下载，可[从源码构建](../bridges/vscode/README.md#在仓库根目录构建)并在本地生成演示。
