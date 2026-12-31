# M19 固定连接状态的范围报告

这四份文件是 [Moon-Fwcheck `22f268a`](https://github.com/Dieci-Faust/Moon-Fwcheck/tree/22f268a1a9c86242fde2bf9df34ba166f8835980/examples/compare) 的 CLI 原始输出，沿用 [Apache-2.0](../m18/LICENSE)。[上游 M19 说明](https://github.com/Dieci-Faust/Moon-Fwcheck/blob/22f268a1a9c86242fde2bf9df34ba166f8835980/docs/m19.md)给出了两侧单包回放命令。这组 UFW 规则和变体属于[已见回归](../../../../docs/holdout.md#维护排除记录)。

两版都从 `filter/INPUT` 进入用户链。旧版第 5 行允许 `ESTABLISHED,RELATED`，新版只允许 `ESTABLISHED`。固定 `RELATED` 后，TCP 80、81 两个组合都从左侧第 5 行的 `ACCEPT` 变成右侧第 2 行的默认 `DROP`。

| 报告 | 预期结果 | 步数 | 退出码 |
| --- | --- | ---: | ---: |
| [related.json](related.json) | `DIFFERENT`，首差格 0，代表包目的端口 80 | 6 | 4 |
| [related-compact.json](related-compact.json) | 同一结果，按左右步骤表分别展开后与默认报告逐字节一致 | 6 | 4 |
| [missing.json](missing.json) | 省略状态，`UNKNOWN`，左右第 5 行均有 `state` 诊断 | 0 | 3 |
| [budget.json](budget.json) | 保留状态但总预算为 5，`UNKNOWN`，右侧第 2 行遇到 `stepBudget` | 5 | 3 |

## 复现

在上游指定提交的源码根目录运行 `moon build --target wasm --release cmd/main`，再用 Python 3.10+ 执行以下代码。相对路径会写进报告，故两份规则的路径和顺序均需保留。预发布版 `v0.3.7` 尚未支持 `ctstate`。

```python
import json
import subprocess
from pathlib import Path

cli = ["moonrun", "_build/wasm/release/build/cmd/main/main.wasm", "--", "compare-range",
       "examples/compare/ufw-before.v4", "examples/compare/ufw-after.v4"]
path = "examples/compare/ufw-related.json"
query = json.loads(Path(path).read_bytes())
missing = {k: v for k, v in query.items() if k != "ctstate"}
for name, args, data, code in [
    ("related.json", [path], b"", 4),
    ("related-compact.json", [path, "--format", "compact-json"], b"", 4),
    ("missing.json", ["-"], json.dumps(missing).encode(), 3),
    ("budget.json", ["-"], json.dumps(query | {"maxTotalSteps": 5}).encode(), 3),
]:
    result = subprocess.run(cli + args, input=data, capture_output=True)
    assert result.returncode == code and not result.stderr, result.stderr
    Path(name).write_bytes(result.stdout)
```

在同一目录运行 `python benchmarks/compact/expand.py related-compact.json expanded.json --expect related.json` 可独立核对两种编码。输出路径 `expanded.json` 需尚不存在。
