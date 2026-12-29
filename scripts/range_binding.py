"""由可信报告生成方对同一次 compare-range 的报告、左规则、右规则生成绑定摘要。
通过独立可信渠道将摘要交给接收方。摘要只核对三份原件的字节与顺序，
无法验证来源或范围结论。接收方不要对待核对的文件自行生成预期摘要。
"""

import argparse
import hashlib
import json
import os
import stat
import sys
from pathlib import Path


def snapshot(info):
    # Windows can report different creation times in lstat and fstat.
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns


def read_local(path, limit):
    if path.drive.startswith("\\\\") or (os.name == "nt" and ":" in str(path)[len(path.drive):]):
        raise ValueError("请选择本地文件")
    entry = path.lstat()
    if not stat.S_ISREG(entry.st_mode) or path.resolve(strict=True) != Path(os.path.abspath(path)):
        raise ValueError("请选择不含链接的本地常规文件")
    if not 0 < entry.st_size <= limit:
        raise ValueError(f"文件应为 1 至 {limit} 字节")
    with path.open("rb") as stream:
        if snapshot(os.fstat(stream.fileno())) != snapshot(entry):
            raise ValueError("文件已替换")
        data = stream.read(limit + 1)
    if len(data) != entry.st_size:
        raise ValueError("文件大小已变化")
    text = data.decode("utf-8-sig")
    if text.startswith("\ufeff"):
        raise ValueError("文件中有重复 BOM")
    return text, hashlib.sha256(data).hexdigest(), entry


def unique_fields(pairs):
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError("报告包含重复字段")
    return fields


def reject_number(_):
    raise ValueError("报告中的数字须为整数")


def binding_digest(report, left, right):
    suffix = left.suffix.lower()
    if report.suffix.lower() != ".json" or suffix not in (".v4", ".v6") or right.suffix.lower() != suffix:
        raise ValueError("请依次指定报告 JSON 和两份同族的 .v4 或 .v6 规则")
    # Only the three explicit paths are used. The family check catches a
    # common input mix-up. Full report and trace checks belong to the reader.
    raw, report_sha, report_stat = read_local(report, 16 << 20)
    doc = json.loads(raw, object_pairs_hook=unique_fields, parse_constant=reject_number, parse_float=reject_number)
    family = "ipv4" if suffix == ".v4" else "ipv6"
    if (not isinstance(doc, dict) or not isinstance(doc.get("model"), dict)
            or doc["model"].get("family") != family or not isinstance(doc.get("cells"), list) or not doc["cells"]):
        raise ValueError("请选择与规则地址族相符的 compare-range 报告")
    _, left_sha, left_stat = read_local(left, 256 << 10)
    _, right_sha, right_stat = read_local(right, 256 << 10)
    if os.path.samestat(left_stat, right_stat):
        raise ValueError("两侧需选择不同的规则文件")
    for path, info in ((report, report_stat), (left, left_stat), (right, right_stat)):
        if snapshot(path.lstat()) != snapshot(info):
            raise ValueError("读取期间文件已变化")
    payload = f"moon-fwcheck-range/v1\n{report_sha}\n{left_sha}\n{right_sha}\n"
    return hashlib.sha256(payload.encode("ascii")).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path, help="原始报告 JSON，最多 16 MiB")
    parser.add_argument("left", type=Path, help="旧版规则 .v4 或 .v6，最多 256 KiB")
    parser.add_argument("right", type=Path, help="新版规则，同族，最多 256 KiB")
    args = parser.parse_args()
    try:
        result = binding_digest(args.report, args.left, args.right)
    except (OSError, ValueError, RecursionError) as error:
        parser.error(str(error))
    print(__doc__.strip(), file=sys.stderr)
    print(result)


if __name__ == "__main__":
    main()
