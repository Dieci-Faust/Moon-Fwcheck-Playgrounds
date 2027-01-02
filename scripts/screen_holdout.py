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
    # The web, VS Code and MCP reviews share a single source.
    "playgrounds-review-8443": {
        # With final LF: original, narrowed, BAD port, later gain (.40/30).
        "1857830c5a170ee706742cbdd68992cb598be260ffd53a83db8475fb20a1fb68",
        "20c5379e8cc1d13652fba5859a13c38ab0d75b013e6a687957f29ef296bdd009",
        "f5de3fe00f75fa3b2d748cf93c77ccc9817522f996cf35f23e17760d152a0a9b",
        "a65f1c9fafdb7e9241cd747ec6667826767389cbcf2e8f252802b08a6c833117",
        # Moon-Fwcheck cmd/web/review_wbtest.mbt, no final LF:
        # original, narrowed, .40/30, ACCEPT, DROP, REJECT, fragment.
        "b48ae9cdfb202e80c0ae6ae67efe66a834809af6aad9875b0ac99c9d599a9480",
        "26db0308667726657297efb4e96250b8431939fa2581f4ad317fa97ddd5879eb",
        "d60bd45a5a6c5ae4975b94f964cb86caa359e4e35a1abdafebd1ed56e9479fc4",
        "ea665ac35432be511dd19985eff840ffcb40fad388b1e90d9d0ab8485f570fca",
        "f84db2c2611c61608e4059ff50171d95c5f4172f937eb4e0ff322179e0ed537f",
        "85dd3c9651bf77baac8f9c3d1edd3af9cb545e35eee2bebe499ab0adfd4d6538",
        "6564755f0ba5596410dcac002d68354b0a182f41ddb8480a55aaad0c7bc63fc5",
        # VS Code localRange.test.cjs: late extra LF and invalid directive.
        "712aa7eb193a2b2da7b253e5e3532149cf42f21c54d08c1746c3afd9e4fb2e5a",
        "d1dd55ceb9b391cd2ff44497791e0fd456c70e775ae223158d7bc3c3d7446fe4",
        # MCP region limit: 17 host rules vs default DROP shared with policy.
        "ca19bbf982305e085028ca1717de63c409933ecef63531cd3d43dc5c8d61ab6b",
        "b90239d6f3b85e9b70c0c1719403c4fee6bf9e16f26c1a8f0b646f8f73080bb2",
    },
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
        # localRange.test.cjs: a comment-only edit keeps the 10-ssh report identical.
        "e5d277a71cad2f4a7012a936fa13bd2426968be83a6d6352daec05c1e0fd0226",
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
    # P23 public synthetic rules outside fixtures, including rejected rules.
    "playgrounds-migration": {
        "11c252e2401b96d66446b5b4e6197db330a01dc890ad9e9ad822482cd3327624",
        "11ec51df8d1d48b86eb5176114975d67d40944754d4d7414e43ec20c4ed214a8",
        "12034b19d09bd7b66590b2dbe5660085afcc0ca11f00dd947c03a35aa6a37214",
        "1a3880dffa901c8d8534b47f1bc66a2ed7806acfcb1c30c4eeea5d0694482579",
        "269aff44859cd4164615c07c1ef7c800a571d6b41c333e47dee30105c3c2680a",
        "44139b8e6e40063d562c22691b53b9909fea6dce40ee719b5c5151ca8734efd5",
        "6436087e408fb95e0641015a8f268271d4b3a0503c3fe511f6bc5e77fe35c143",
        "64b887b35bfbc638eae5caf7d9654c60b4c59aa638b4c357848ec67e57e1eb7e",
        "6990417ae76a28c4438d0ee95a01e0f3f815aebb2b43fcaa7d1bbfd8b71b1e74",
        "6b4fb08fafff05e7b40c2811c4d95e63e52ea7a5ce617fc475e16585f3bb201e",
        "7408d57d4e08b7fccce50de60858fdda7e122640c5016b1cfd9cdc7227622ccb",
        "74d81e26880d8ef773334d96bee7e16dc01f29e3d6f0458d708cffaafe1526a5",
        "76bac983665944d51ce26ef1788506225616a91c5d929e0d4ff8e1d55fbcd57d",
        "7940ed06d5e5d14a80a6a3de7addd5ea1aa4665407b6da2a839808a8208c968a",
        "7f528d066b9727f2ae72d4013bb1b9d31936b63b2105f3d93e3de831906a268b",
        "8ebc7ddde39ddc26016390f12df25116386f57f4f9943506ab57c3f14d16462d",
        "9032c0db130478f4bca69337f078bb65ea120c53a83b06c96260e8b3e774a29e",
        "93cc708b8918ccaec4b98218c331b18463d8b211bdcd0fec2b3febd0fddcf886",
        "9a661585de52a530bf263d9d0cf522aaf14167d3d4e882025afc6f20874c1fff",
        "9bd427c70f0008ffd5beed2e7fe35d6f078a7d52e83552ea304a0e24e496e225",
        "bc089b489fc9a700147a58fe0840f91fb7647d7e62ee70dd4f7818483fef4fb1",
        "bc6e20af0893b0e4b943f38956eb66e9fff641bc42910a4cae98256a6b4fabc4",
        "bcec283a03bba5e5065a5b38754b938a108e2a909b5138ae3ae8e7f5b682d597",
        "c231bdbdc237922677ae4e19a31197acb020b55adc17e006cac3f238fb5d1192",
        "c2a2fc0e8e66caf54e78211e592b51d999a92141049caa4f46323752a0c3aab2",
        "c37e1df0c5e34b79654a1badaf23c13274db241094920c3f81a44dabd941aff9",
        "c8c63f2844bcfe5b25f19510abe15299cf750898189968a112bd7c78b7dd40b5",
        "ca6d7d737f31b28c8d13456237fd4d0e6b49ddd4392aa615d8efce95b9acd1c2",
        "d1ce6ac82aa0e38e33c75defa736e063500c84f5415bd6089b83663eb1ef3888",
        "e1fb27b46f8a46802b96676568e1aa148926a967eb2757040a1b8efc2387c77a",
        "e2a21c446c8e5662f29b8493d9db82bed8c36737dd411cc2b20c1003d639aecb",
        "eb8da60edc2eb94e3010e40b24f4f3f87b31551c77c1fb9cc6f5e18b3a62de7d",
        "fee0e31915f29d1337d19acc805338f92eaed15d0904ac344d8edd9202e22f06",
    },
}
FILES_SHA256 = "b894de6ef8eee2d9fcd33582df47f4ee61c71a15b11bedfb1f6e92cd83749ef8"
IPSET_SOURCES_SHA256 = "4cfae05488dfc365c6462af80a95813cec4576da3a497cd37e64d71943fa4e25"
INVENTORY_SHA256 = "0a884e77e9854868f40a5df0166d2b5338be8c63c3284127477df509cfda801e"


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
