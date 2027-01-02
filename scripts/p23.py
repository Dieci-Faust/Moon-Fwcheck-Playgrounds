"""Build P23 from local Git archives or a digest-pinned local fw package."""

import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile
import zlib


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "bridges" / "migration"
FW = "Dieci-Faust/moon_fwcheck"
NFT = "Dieci-Faust/moon_nftcheck"
FW_SHA = "5467c55c053c13cd432ff738557df199c69763ac"
FW_CANDIDATE_BASE = "3551897e3be1394c8b1b04776a9a7afa5bfea85a"
CANDIDATE_FILES = (
    "range/compare.mbt",
    "range/query.mbt",
    "internal/verify/comparison_query.mbt",
)
NFT_SHA = "d1db8146421a8c51d69653f9a03a4aea8e5b61dc"

# Pin moon.mod and the version() source together. Both Git modes and the
# historical ZIP use 0.4.0. All five package manifests are shared.
FW_VERSION = "0.5.0"
LEGACY_FW_VERSION = "0.4.0"
FW_VERSIONS = {
    FW_VERSION: ("55f2852ec212e5a7daee1cf5b563a6b0b501b57efefe4af9f98c1a2b49b95b09",
                 "db5882c4fe08e35c9892b4d75cc252a0cebdd6d3d37db1ddba74de17ff8e5fd6"),
    LEGACY_FW_VERSION: ("9865552e4d3f54b2b70a6f1ff3d6de721f835a0ca43762fc0ab3dffb98b90e89",
                        "ca77c9de1d9ab8a86bbb88456bb624f0da182eafe299cecf2a702fcd13b01947"),
}
FW_MANIFESTS = {
    "moon.pkg": "c0e8b331591d3105b8c3f2666cb220ece1b67267199d790818a8dfc9b0107ede",
    "range/moon.pkg": "01546342ee466b31ca323e49385217ca2b601148db57d18669df958bc4b60c32",
    "internal/compare/moon.pkg": "92b5d08da9a7e8fb6c739991587521c37a1c628b82c0f16ac580b7a66257f91c",
    "internal/terminal/moon.pkg": "2ea1b3e26a1e6f7e53462a666cff5d8695608e5f02fa905d3be56e819d493b60",
    "internal/verify/moon.pkg": "f9042b162947940cc859d8f1216111e8ca11f326c55baf16a6686ec9ae338ba5",
}
FW_SOURCES = {
    "": ("analyzer candidate_axes candidate_index candidate_query diagnostic entry_audit "
         "flow_accept flow_budget flow_calls flow_match flow_state flow_step ipv4 ipv6 lexer "
         "match_space moon_fwcheck parser parser_extensions parser_match parser_options "
         "parser_rule policy report rule_conflicts topology trace trie"),
    "range/": "compare query",
    "internal/compare/": "compare input report",
    "internal/terminal/": "control input",
    "internal/verify/": ("comparison comparison_chains comparison_compact comparison_local "
                         "comparison_query comparison_regions comparison_report comparison_snapshot "
                         "comparison_uniform input iptables_adapter ordered_input partition range "
                         "range_input range_report report verify"),
}
FW_FILES = {"moon.mod", *FW_MANIFESTS} | {
    prefix + stem + ".mbt" for prefix, stems in FW_SOURCES.items() for stem in stems.split()
}
MAX_ZIP = 16 * 1024 * 1024
MAX_MEMBER = 1024 * 1024


def command(*args, cwd, env=None):
    p = subprocess.run(args, cwd=cwd, env=env, capture_output=True, timeout=120)
    if p.returncode:
        sys.stderr.buffer.write(p.stdout + p.stderr)
        raise RuntimeError(f"{args[0]} {args[1]} failed ({p.returncode})")
    return p.stdout


def archive(repo, commit, dest):
    # No replacement refs, ambient Git worktree overrides, or lazy fetches.
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_NO_LAZY_FETCH="1", GIT_ALLOW_PROTOCOL="")
    path = dest.with_suffix(".zip")
    command("git", "--no-replace-objects", "archive", "--format=zip",
            f"--output={path}", commit, cwd=repo, env=env)
    with zipfile.ZipFile(path) as z:
        if z.comment != commit.encode():
            raise RuntimeError(f"wrong archive for {dest.name}")
        z.extractall(dest)


def overlay_candidate(repo, dest):
    # Keep manifests, tests, generated interfaces and all other packages pinned.
    root = repo.resolve(strict=True)
    for name in CANDIDATE_FILES:
        source = root / name
        if source.resolve(strict=True) != source or not source.is_file():
            raise RuntimeError(f"expected a regular candidate file: {name}")
        shutil.copyfile(source, dest / name)


def pin(data):
    # Allow CRLF in a checkout. Keep the outer ZIP digest and copied bytes exact.
    return hashlib.sha256(data.replace(b"\r\n", b"\n")).hexdigest()


def fw_version(root):
    pair = (pin((root / "moon.mod").read_bytes()), pin((root / "moon_fwcheck.mbt").read_bytes()))
    for version, expected in FW_VERSIONS.items():
        if pair == expected:
            return version
    raise RuntimeError(f"unexpected {FW} manifest or version source")


def unpack_fw(path, digest, dest):
    if not stat.S_ISREG(path.lstat().st_mode):
        raise RuntimeError("--fw-package requires a regular file")
    with path.open("rb") as f:
        raw = f.read(MAX_ZIP + 1)
    if len(raw) > MAX_ZIP:
        raise RuntimeError("--fw-package exceeds 16 MiB")
    if hashlib.sha256(raw).hexdigest() != digest:
        raise RuntimeError("--fw-package SHA-256 mismatch")

    # Parse the same bytes we hashed. Never derive an output path from the ZIP.
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        seen = set()
        for info in z.infolist():
            name = info.orig_filename
            if (name != info.filename or name.casefold() in seen
                    or re.search(r'[\\:<>"|?*\x00-\x1f]', name)
                    or any(not part or part.endswith((".", " ")) for part in name.split("/"))
                    or stat.S_IFMT(info.external_attr >> 16) not in (0, stat.S_IFREG)
                    or info.external_attr & 0x410 or info.flag_bits & 1):  # directory, reparse, encrypted
                raise RuntimeError(f"unsafe or duplicate fw package member: {name!r}")
            seen.add(name.casefold())
            directory, sep, _ = name.rpartition("/")
            if (directory + sep in FW_SOURCES and name.endswith(".mbt") and name not in FW_FILES
                    and not name.endswith(("_test.mbt", "_wbtest.mbt"))):
                raise RuntimeError(f"unexpected fw package source: {name}")
        missing = FW_FILES.difference(z.namelist())
        if missing:
            raise RuntimeError(f"missing fw package file: {min(missing)}")
        for name in sorted(FW_FILES):
            info = z.getinfo(name)
            if (not 0 < info.file_size <= MAX_MEMBER
                    or info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)):
                raise RuntimeError(f"invalid fw package member: {name}")
            with z.open(info) as src:
                data = src.read(MAX_MEMBER + 1)
            if len(data) != info.file_size:
                raise RuntimeError(f"truncated fw package member: {name}")
            if name in FW_MANIFESTS and pin(data) != FW_MANIFESTS[name]:
                raise RuntimeError(f"unexpected {FW} manifest: {name}")
            target = dest / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as f:
                f.write(data)
    return fw_version(dest)


def prepare(work, args):
    # Earlier comparison drivers pass a Namespace with just the two Git modes.
    package = getattr(args, "fw_package", None)
    version = LEGACY_FW_VERSION
    if package is not None:
        version = unpack_fw(package, args.fw_sha256, work / "fw")
    elif args.fw_candidate is not None:
        if not args.fw_candidate.is_dir():
            raise RuntimeError(f"invalid --fw-candidate directory: {args.fw_candidate}")
        archive(args.fw_candidate, FW_CANDIDATE_BASE, work / "fw")
        overlay_candidate(args.fw_candidate, work / "fw")
    else:
        archive(args.fw, FW_SHA, work / "fw")
    archive(args.nft, NFT_SHA, work / "nft")
    app = work / "p23"
    app.mkdir()
    manifest = (SOURCE / "moon.mod").read_bytes()
    dependency = f'"{FW}@{FW_VERSION}"'.encode()
    if manifest.count(dependency) != 1:
        raise RuntimeError(f"expected {FW}@{FW_VERSION} in P23 moon.mod")
    (app / "moon.mod").write_bytes(manifest.replace(dependency, f'"{FW}@{version}"'.encode()))
    for name in ("moon.pkg", "main.mbt", "audit.mbt", "audit_wbtest.mbt"):
        shutil.copyfile(SOURCE / name, app / name)
    adapter = SOURCE if package or args.fw_candidate else SOURCE / "baseline"
    shutil.copyfile(adapter / "query.mbt", app / "query.mbt")
    (work / "moon.work").write_text(
        'members = [\n  "./p23",\n  "./fw",\n  "./nft",\n]\n', encoding="utf-8")
    return app


def describe_sources(app, args):
    base = FW_CANDIDATE_BASE if args.fw_candidate else FW_SHA
    if args.fw_package:
        base = f"package@{fw_version(app.parent / 'fw')} sha256={args.fw_sha256}"
    print(f"archives: fw={base} nft={NFT_SHA}", flush=True)
    files = [app / "query.mbt"]
    if args.fw_candidate or args.fw_package:
        files.extend(app.parent / "fw" / name for name in CANDIDATE_FILES)
    for path in files:
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        print(f"sha256 {digest}  {path.relative_to(app.parent).as_posix()}", flush=True)


# All non-core packages in the two pinned archives, including packages outside
# P23's dependency closure. Keys within each package are import aliases.
IMPORTS = {
    "p23": {"fw": "fw", "range": "fw/range", "nft": "nft"},
    "nft": {"fw": "fw"},
    "nft/cmd/main": {"nft": "nft"},
    "fw": {"terminal": "fw/internal/terminal"},
    "fw/range": {"fw": "fw", "verify": "fw/internal/verify"},
    "fw/internal/terminal": {},
    "fw/internal/compare": {"lib": "fw", "terminal": "fw/internal/terminal"},
    "fw/internal/verify": {"lib": "fw", "terminal": "fw/internal/terminal",
                           "compare": "fw/internal/compare"},
    "fw/internal/path": {"lib": "fw", "terminal": "fw/internal/terminal",
                         "compare": "fw/internal/compare"},
    "fw/benchmarks/m21/oracle": {},
    "fw/cmd/main": {"lib": "fw", "terminal": "fw/internal/terminal",
                    "compare": "fw/internal/compare", "verify": "fw/internal/verify",
                    "ingress": "fw/internal/path"},
    "fw/cmd/web": {"lib": "fw", "terminal": "fw/internal/terminal",
                   "compare": "fw/internal/compare", "verify": "fw/internal/verify"},
}


PACKAGE_IMPORTS = {p: deps for p, deps in IMPORTS.items()
                   if not p.startswith("fw/") or p.removeprefix("fw/") + "/" in FW_SOURCES}


def verify_tree(app, target, *, packaged=False, fw_release=LEGACY_FW_VERSION):
    # Check resolved package locations, including nft's transitive fw import.
    tree = json.loads(command("moon", "tree", "--package", "--json",
                              "--target", target, cwd=app))
    expected = {FW: (fw_release, "fw"), NFT: ("0.1.0", "nft"), "local/p23": ("0.1.0", "p23")}
    nodes = {}
    imports = {}
    for i, n in enumerate(tree["nodes"]):
        source = n["source"]
        version, directory = expected[n["module"]]
        if (source["kind"] != "local" or n["version"] != version
                or Path(source["path"]).resolve() != app.parent / directory):
            raise RuntimeError(f"unexpected package source for {n['module']}")
        package = directory + ("/" + n["rel"] if n["rel"] else "")
        if package in imports:
            raise RuntimeError(f"duplicate package: {package}")
        nodes[i] = package
        imports[package] = {}
    for e in tree["edges"]:
        deps = imports[nodes[e["from"]]]
        if e["kinds"] != ["source"] or e["alias"] in deps:
            raise RuntimeError("unexpected import kind or duplicate alias")
        deps[e["alias"]] = nodes[e["to"]]
    expected_imports = PACKAGE_IMPORTS if packaged else IMPORTS
    if (tree["status"] != "success" or tree["target"] != target
            or [nodes[i] for i in tree["root"]] != ["p23"] or imports != expected_imports):
        raise RuntimeError("unexpected P23 dependency graph")


def build(app, target, check, *, packaged=False):
    flags = ("--target", target, "--release", "--frozen", "--deny-warn")
    command("moon", "check", ".", *flags, cwd=app)
    verify_tree(app, target, packaged=packaged, fw_release=fw_version(app.parent / "fw"))
    if check:
        print(f"{target} local package graph verified", flush=True)
        output = command("moon", "test", ".", *flags, cwd=app)
        print(output.decode().strip(), flush=True)
        if not re.search(rb"Total tests: (9|[1-9][0-9]+), passed: \1, failed: 0\.", output):
            raise RuntimeError(f"{target}: missing P23 tests")
    command("moon", "build", ".", *flags, cwd=app)
    return app.parent / "_build" / target / "release" / "build" / "local" / "p23" / f"p23.{target}"


def rule_path(raw):
    # Path would silently turn "rules/" and "rules/." into "rules".
    # Leave the regular-file and size checks to the reader on each backend.
    if os.path.basename(raw) in ("", os.curdir, os.pardir):
        raise argparse.ArgumentTypeError("expected a file name")
    return Path(raw)


def main():
    cli = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    cli.add_argument("old", nargs="?", type=rule_path, help="iptables-save filter/INPUT")
    cli.add_argument("new", nargs="?", type=rule_path, help="nft single input base chain")
    source = cli.add_mutually_exclusive_group()
    source.add_argument("--fw", type=Path, default=ROOT.parent / "Moon-Fwcheck",
                        help="local Git repository for the fixed JSON baseline")
    source.add_argument("--fw-candidate", type=Path, metavar="REPO",
                        help="test the typed range API from this local fw worktree")
    source.add_argument("--fw-package", type=rule_path, action="append", metavar="FILE",
                        help="test the typed range API from a trusted local moon package ZIP")
    cli.add_argument("--fw-sha256", action="append", metavar="HEX", help="required SHA-256 of --fw-package")
    cli.add_argument("--nft", type=Path, default=ROOT.parent / "Moon-Ntwcheck")
    cli.add_argument("--target", choices=["wasm", "js"])
    cli.add_argument("--max-regions", help="0..256 (default 256)")
    cli.add_argument("--max-total-steps", help="0..50000 (default 50000)")
    cli.add_argument("--max-steps", help="1..100000 (default 10000)")
    cli.add_argument("--check", action="store_true", help="run synthetic tests on both targets")
    args = cli.parse_args()
    packaged = args.fw_package is not None
    if packaged != (args.fw_sha256 is not None):
        cli.error("--fw-package and --fw-sha256 must be supplied together")
    if packaged:
        if len(args.fw_package) != 1 or len(args.fw_sha256) != 1:
            cli.error("supply exactly one --fw-package and one --fw-sha256")
        args.fw_package, args.fw_sha256 = args.fw_package[0], args.fw_sha256[0]
        if not re.fullmatch(r"[0-9a-fA-F]{64}", args.fw_sha256):
            cli.error("--fw-sha256 must be 64 hexadecimal digits")
        args.fw_sha256 = args.fw_sha256.lower()
    limits = (args.max_regions, args.max_total_steps, args.max_steps)
    if args.check:
        if args.old or args.new or args.target or any(x is not None for x in limits):
            cli.error("--check takes no rule files, target or budget")
    elif not args.old or not args.new:
        cli.error("supply OLD.v4 NEW.nft or --check")
    base = ROOT / "_build"
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=base, prefix="p23-") as temp:
        app = prepare(Path(temp), args)
        if args.check:
            describe_sources(app, args)
            command("moon", "fmt", ".", "--check", cwd=app)
            wasm, js = [build(app, t, True, packaged=packaged) for t in ("wasm", "js")]
            return subprocess.run([sys.executable, "-IB", SOURCE / "check.py", wasm, js],
                                  cwd=temp).returncode
        target = args.target or "wasm"
        binary = build(app, target, False, packaged=packaged)
        run = ["moonrun", binary, "--"] if target == "wasm" else ["node", binary]
        for path in (args.old.absolute(), args.new.absolute()):
            # The runtimes interpret argv as UTF-8 on POSIX. Reject filenames
            # that would otherwise be decoded with replacement characters.
            if os.name == "posix" and os.fsencode(path) != str(path).encode("utf-8"):
                cli.error("file paths must be representable as UTF-8")
            run.append(path)
        run.extend(x if x is not None else default
                   for x, default in zip(limits, ("256", "50000", "10000")))
        p = subprocess.run(run, capture_output=True, timeout=120)
    # A cleanup error must not turn an already published report into exit 2.
    if p.returncode not in (0, 3) or p.stderr or not p.stdout:
        sys.stderr.buffer.write(p.stderr or b"p23: execution failed\n")
        return 2
    sys.stdout.buffer.write(p.stdout)
    return p.returncode


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError,
            zipfile.BadZipFile, EOFError, zlib.error) as exc:
        print(f"p23: {exc}", file=sys.stderr)
        sys.exit(2)
