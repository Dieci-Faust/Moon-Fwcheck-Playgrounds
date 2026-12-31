"""Screen external metadata with the pinned, offline M10 script and public fixtures."""

import argparse
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCREEN_COMMIT = "647faa3f88667149d45aecb4e528a66965894641"
M10 = Path("benchmarks/m10")
PINS = {
    "screen.mbtx": "032688d79ad7fd51239461ec017bc672a5c1c173f02671308a1bc7e2f58761fe",
    "seen.json": "e31f0d38e8688b894384031a658edb6991cb364b7805fee28beafd2fc0d3ca6e",
    "pilot.json": "89e967c1822711e414ac2055f12266a9e4e72e5830e40f131ef43529f2c6ed5f",
}
CASES = Path("minimal-consumer/cases/fixtures")
M18 = Path("vscode-extension/test/fixtures/m18")
# Before updating a fixture, append its previous SHA-256 LF to HISTORY under
# its old family, including on removal or rename. Keep all prior entries.
# Review changed paths and re-pin both hashes after extending the exclusions.
HISTORY: dict[str, set[str]] = {
    # Moon-Fwcheck 22f268a, examples/compare/ufw-before.v4 and ufw-after.v4.
    # The pinned M10 knows the family but predates both M19 inputs.
    "ufw-framework": {
        "1bd28d7253c6e27a7b13af355f15c882fc8090c08f5a09966a603fb00effbb2d",
        "30e63ae07992b0f53efca684b807c66b219403b467613503120843af08a93509",
    },
    # Moon-Fwcheck 386e411, M18 handoff. The pinned M10 index predates
    # dns-transports and records only one of these six inputs.
    "dns-transports": {
        # 01-06 and 11: forward-before.v6, forward-after.v6
        "a10d9ad6a84c7ea7b58b8f50d67f700372b95252ba0533b7258c111ec028c14b",
        "e7937ad99fdadecaedfc1dfbe21b59b9605e34b8f26b87327e933c81c875c618",
    },
    "admin-ssh": {
        # 07-09: eth-prefix.v4, exclusions.v4
        "e2209d882303ceccb60f635693350a249990bebc59a6024d1a06e570a66326b5",
        "e5737b3678c87b9a8505d36d43ceb6d076aaed555a545d51e67602b29bfe4ed2",
    },
    "rule-order": {
        # 10: after.v4 and its /32 SSH edit
        "a921d8867aa66ca01b526feb550a8b7dfbbfb642e77e1ee7f2276dcb7f4bf27d",
        "bcfce866a693a3295f368a70a43eff8656e1b393cdd72047ea69947dcbe1c280",
        # rangeTrust.test.cjs: /28 still matches every cell's lower bound.
        "609d834b76a657bb206b7cd3584c8c645454de7418ebbaa1a07450bc0b1d5022",
    },
    "playgrounds-vscode": {
        # range_replay_wbtest.mbt: OUTPUT before, after, and both skipped UDP actions.
        "d861fa9482858bd6c211ddb51d61bc9945a38cf526733cc18b5a9d0f2fdddd21",
        "c7e5e26f67fd3dde7cd54f2132b2289c02b81b0c756fd05ac968431e63d02d82",
        "0e0dc5285bede22b6a12cbc0988eb30b1d868d0ff027aaf9db19e5b731392705",
        "ee3fa398759b370fff7d1c4d0ac2ddd6f040a362d56e8a928ca88adff5ad1a5f",
    },
    # nftcheck tests narrow input.nft's SSH source from /24 to /30 in memory.
    "playgrounds-nftcheck": {
        "fb0193d1c001433ae290698b1aae59a49ae05870fff4264785d449830a95b592",
    },
    # Moon-Nftcheck 93f2d96, fixtures. Its input.nft was reviewed separately.
    # The remaining three rules are shared with the nftcheck and mooncap bridges.
    "moon-nftcheck": {
        # input.nft, multichain.nft, tied.nft, after.v4
        "5ad40dccb0cfe6549cfe125948362ec5262f9470d76067c9cec59c018f96ca8c",
        "8684a31d10b69858e10a635fd6245b36b9ce1b661d1cddf5c21b1a62d9c3ee2f",
        "6ce0bc400ce0a07cbbee3b5dcfd23d45fd87f734778151b966c8abf016aa5154",
        "a921d8867aa66ca01b526feb550a8b7dfbbfb642e77e1ee7f2276dcb7f4bf27d",
    },
    # Moon-Netpol 5c3ea66, examples/playgrounds. Keep the six original
    # parser inputs, including the default DROP also used in playgrounds-policy.
    "moon-netpol": {
        # main.mbt: multiline rule literal without trailing LF
        "e9dee1b8b1540efea2d26168a1a0aea35748ebc369f43aa087288d70fcfa1373",
        # main_wbtest.mbt: fragment, missing COMMIT, FORWARD, REJECT, preview
        "ace8f5dfe6855636bef8775df134687459678d5cbf62cff7bb7f2b99c3399338",
        "295d9f9b1823f6add59d516bbe43257e6e18c8b365fcf7f22f6a024cbe3de1f4",
        "c908728a59af53ec624e175a160e0b750030f5268632ecdcbf0fda6ce09ba6a7",
        "5b755cccadfc20e86e5044df8c4c2495f2a15237c5d88bf47e7f0fa746b758d8",
        "b90239d6f3b85e9b70c0c1719403c4fee6bf9e16f26c1a8f0b646f8f73080bb2",
    },
    # P2 (2d38942) only builds its policies in memory. Keep these LF hashes
    # even if the generator later changes or moves to checked-in fixtures.
    "playgrounds-ipset": {
        # compare_list: IPv4 and IPv6, before and after compaction
        "a999ff8b41d24a001c44d55a47587dd696374b36ae3e07eb14bda1678db56097",
        "956976a9be7502fe671c7afd01a0b02527f89b4e2e656e535acc84143bcbebf4",
        "41cb1c873c3a79ae9c943e968ff9f6b6f607743dc20844c50ad4b3a8acfef167",
        "620d70adaf59d9e0ca2cb780e5eba5b2ef4d565ddde221fbbb6b35fac8be8b0b",
        # counterexample: move an allow across a DROP
        "f4e75ee1402972b3ab14947eeac07d4d97e484d2d4441d4db6e42b3394929d7b",
        "6e6d58dd65393aec4254b3728ec9383319e50c0d823e9d34c49ab659ae5563d5",
        # report_wbtest: missing interface and REJECT vs DROP
        "43e1c098cf8a9e1f2b7eeb7409c380b11873beb52111f30bc5844bbd63533e7b",
        "ab3cdcc2b887577b897ac6f2b76618f14e6747d85c3ca703ef3b6fe722564e32",
    },
}
FILES_SHA256 = "da9401a6114a3708f95e53a89c3b420dcdb5f6d40fd475bc6a4ece612b858702"
IPSET_SOURCES_SHA256 = "4cfae05488dfc365c6462af80a95813cec4576da3a497cd37e64d71943fa4e25"
INVENTORY_SHA256 = "b661134de907ab7d06472ddfc7910eec1f4262137a4a473f72cf36cbee7a19c8"


class ScreenError(Exception):
    """A message safe to show without disclosing paths, metadata or tool output."""


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def normalized(path):
    return path.read_bytes().replace(b"\r\n", b"\n")


def fingerprint(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode())


def public_files(root):
    """Index public sources only. Build outputs and installed packages are not fixtures."""
    files = {}
    pending = [root]
    while pending:
        for path in pending.pop().iterdir():
            if path.name in {".mooncakes", "_build", "target", "node_modules", ".git"}:
                continue
            if path.is_symlink() or not path.resolve().is_relative_to(root):
                raise ScreenError("Unexpected link in public sources.")
            if path.is_dir():
                pending.append(path)
            elif path.suffix in {".v4", ".v6", ".nft"}:
                files[path.relative_to(root).as_posix()] = sha256(normalized(path))
    return files


def exclusions(files, history):
    families, digests = set(history), set(files.values())
    for retired in history.values():
        digests.update(retired)
    for name in files:
        path = Path(name)
        if path.is_relative_to(CASES):
            families.add(path.relative_to(CASES).parts[0])
        else:
            families.add("playgrounds-" + path.parts[0])
    return families, digests


def inventory(bridges):
    files = public_files(bridges)
    m18 = public_files(bridges.parent / M18)
    # A set of hashes alone cannot detect removal of a duplicate or a path swap.
    if fingerprint({"bridges": files, M18.as_posix(): m18}) != FILES_SHA256:
        raise ScreenError("Public fixture paths or LF hashes differ from the pinned inventory.")
    # There are no .v4/.v6 files to detect drift in P2. Review the generated
    # policies again when the template, examples or compaction code changes.
    example = bridges / "ipset/example"
    sources = {name: sha256(normalized(example / name))
               for name in ("report.mbt", "report_wbtest.mbt", "compact.mbt")}
    if fingerprint(sources) != IPSET_SOURCES_SHA256:
        raise ScreenError("IPSet example sources changed. Review generated policy exclusions.")
    families, digests = exclusions(files, HISTORY)
    if not set(m18.values()) <= digests:
        raise ScreenError("Register M18 rules under their upstream family in HISTORY.")
    index = {"m10": PINS, "families": sorted(families), "sha256LF": sorted(digests)}
    if fingerprint(index) != INVENTORY_SHA256:
        raise ScreenError("The exclusion inventory differs from the pinned version.")
    return families, digests


def require_external(directory, fwcheck):
    # Compare existing directories by identity too. Windows can spell the same
    # directory with either a drive path or an extended-length path prefix.
    directory = directory.resolve()
    for repo in (ROOT, fwcheck):
        if (not repo.is_dir() or directory.is_relative_to(repo)
                or any(p.samefile(repo) for p in (directory, *directory.parents))):
            raise ScreenError("Keep candidate metadata and temporary files outside both repositories.")


def run_m10(fwcheck, batch):
    with tempfile.TemporaryDirectory() as work:
        stage = Path(work)
        require_external(stage, fwcheck)
        (stage / M10).mkdir(parents=True)
        for name, expected in PINS.items():
            data = normalized(fwcheck / M10 / name)
            if sha256(data) != expected:
                raise ScreenError("M10 inventory or script differs from the pinned version.")
            (stage / M10 / name).write_bytes(data)
        # Give M10 the original bytes for its whole-batch and provenance checks.
        (stage / "batch.json").write_bytes(batch)
        result = subprocess.run(
            ["moon", "run", "benchmarks/m10/screen.mbtx", "--target", "wasm",
             "--frozen", "--", "batch.json"],
            cwd=stage, capture_output=True, timeout=90,
        )
        if result.returncode:
            raise ScreenError("M10 screening failed. Check candidate metadata and the MoonBit toolchain.")
        return json.loads(result.stdout)


def extend_report(report, rows, families, digests):
    # A duplicate in another bridge or in M10 needs no second registry owner.
    overlaps = {row["family"] for row in rows if row["sha256LF"] in digests}
    for group in report["groups"]:
        if group["family"] in families:
            group["reason"] = "seenFamily"
        elif group["family"] in overlaps and group["reason"] == "needsReview":
            group["reason"] = "seenContent"
    pending = sum(len(g["ids"]) for g in report["groups"] if g["reason"] == "needsReview")
    report.update(pending=pending, excluded=report["candidates"] - pending,
                  screenCommit=SCREEN_COMMIT, inventorySha256=INVENTORY_SHA256)
    return report


def metadata_row(pairs):
    # Reject accidental report bodies and private extra fields before staging.
    row = dict(pairs)
    if (len(pairs) != 3 or set(row) != {"id", "family", "sha256LF"}
            or not all(isinstance(v, str) for v in row.values())
            or not all(re.fullmatch("[a-z0-9-]{1,80}", row[k]) for k in ("id", "family"))
            or not re.fullmatch("[0-9a-f]{64}", row["sha256LF"])):
        raise ScreenError("Expected only opaque id, family and sha256LF fields.")
    return row


def screen(fwcheck, metadata):
    fwcheck = fwcheck.resolve()
    metadata = metadata.resolve()
    if metadata.suffix != ".json" or not metadata.is_file():
        raise ScreenError("Supply a JSON metadata file outside both repositories.")
    require_external(metadata.parent, fwcheck)
    if metadata.stat().st_nlink > 1:
        raise ScreenError("Use an external metadata file without other hard links.")
    batch = metadata.read_bytes()
    try:
        rows = json.loads(batch.decode("utf-8"), object_pairs_hook=metadata_row)
    except ValueError:
        raise ScreenError("Invalid UTF-8 JSON metadata.") from None
    if not isinstance(rows, list) or not rows or any(not isinstance(row, dict) for row in rows):
        raise ScreenError("Expected a non-empty candidate array.")
    families, digests = inventory(ROOT / "bridges")
    report = run_m10(fwcheck, batch)
    return extend_report(report, rows, families, digests)


class Parser(argparse.ArgumentParser):
    def error(self, message):
        # argparse normally echoes unexpected arguments, which may be private.
        super().error("expected --fwcheck FW_CHECK and an external JSON metadata file")


def main():
    parser = Parser(description=__doc__)
    parser.add_argument("--fwcheck", type=Path, required=True)
    parser.add_argument("metadata", type=Path)
    args = parser.parse_args()
    try:
        report = screen(args.fwcheck, args.metadata)
    except ScreenError as error:
        print(error, file=sys.stderr)
        return 2
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
        print("Cannot read the inventories, process metadata or run MoonBit.", file=sys.stderr)
        return 2
    print(json.dumps(report, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
