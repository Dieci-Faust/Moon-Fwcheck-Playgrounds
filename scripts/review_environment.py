"""Identify review tools and verify the installed Mooncakes sources without syncing."""

import hashlib
import os
import platform
import re
import stat
import subprocess
from pathlib import Path


BRIDGES = Path(__file__).resolve().parents[1] / "bridges"
FW = "Dieci-Faust/moon_fwcheck@0.5.0"
SARIF_FW = "Dieci-Faust/moon_fwcheck@0.3.0"
IPSET = "tc-adventureking/ipset@0.3.4"
SCHEMA = "bobzhang/jsonschema@0.1.7"
REF = "bobzhang/referencing@0.1.5"

# Hash every member of the extracted packages, including jsonschema's dependency.
# 0.5.0 verified against the published ZIP and a clean registry install.
SOURCES = {
    FW: "4ab9b3f31006e28468718e2d4e956828e388227b0c3127411858ed081a8d9e43",
    SARIF_FW: "0f901bd61424144da9719245d92d5661e6e9effcd8282290db65c507c50e7f3e",
    IPSET: "7927b91fb7a82b85165be22e9e8fd25c6e90bb273738a1f9540b882063235e18",
    SCHEMA: "fbe9bb4737d4604e99a7b0593df1dc07a1dfe931f0b2abd54d73f849adaa7b54",
    REF: "a24fab3b2ff8593969c74a7deb9e35e4723e9629b90561c4192cad362dbbc803",
}
# Pin each consumer's entire moon.mod as well as its resolved closure. This
# also rejects new imports and path overrides before a frozen build.
MODULES = {
    "policy": ("2e95966deb5826f3af9e577de7a2ef4a30be8107989e959e631c21ad5e2bda94", (FW, IPSET)),
    "sarif": ("6b934ca03caf07577334493c469bc42ed2168c1cfeb561244d1f0070dc8f0db9", (SARIF_FW, SCHEMA, REF)),
    "vscode": ("fa0e108a765053af1a1c018124b595f259e930d21d097ad2155bc18b65786f9b", (FW,)),
}


def environment():
    """Record exact versions without installation paths or release dates."""
    def version(command, pattern):
        raw = subprocess.check_output(command, stderr=subprocess.PIPE, timeout=20).decode().strip()
        match = re.fullmatch(pattern, raw)
        if not match:
            raise ValueError("Unrecognized tool version")
        return "+".join(match.groups())

    release = r"([0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?)"
    commit = r"([0-9a-f]{7,40})"
    date = r"\d{4}-\d{2}-\d{2}"
    build = rf"{release} \({commit} {date}\)"
    return {
        "moon": version(["moon", "version", "--no-path"], "moon " + build),
        "moonc": version(["moonc", "-v"], rf"v{release}\+{commit} \({date}\)"),
        "moonrun": version(["moonrun", "--version"], "moonrun " + build),
        "node": version(["node", "--version"], "v" + release),
        "python": platform.python_version(),
    }


def _is_directory(path):
    info = path.lstat()
    if getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError("Linked review dependency")
    if stat.S_ISDIR(info.st_mode):
        return True
    if not stat.S_ISREG(info.st_mode):
        raise ValueError("Unexpected review dependency file type")
    return False


def _source_hash(folder):
    # Sort relative POSIX names across platforms. Hash the original file
    # bytes (including line endings), with no filesystem times or permissions.
    files = {}
    pending = [folder]
    while pending:
        for item in pending.pop().iterdir():
            if _is_directory(item):
                pending.append(item)
            else:
                files[item.relative_to(folder).as_posix()] = hashlib.sha256(item.read_bytes()).digest()
    digest = hashlib.sha256()
    for name in sorted(files):
        digest.update(name.encode() + b"\0" + files[name])
    return digest.hexdigest()


def validate_modules():
    """Reject workspace and manifest overrides before asking Moon to resolve any packages."""
    if not _is_directory(BRIDGES):
        raise ValueError("Missing review modules")
    for name, (manifest, _) in MODULES.items():
        module = BRIDGES / name
        if any(os.path.lexists(parent / "moon.work") for parent in (module, *module.parents)):
            raise ValueError("Review requires standalone MoonBit modules")
        config = module / "moon.mod"
        if (not _is_directory(module) or os.path.lexists(module / "moon.mod.json") or
                _is_directory(config) or hashlib.sha256(config.read_bytes()).hexdigest() != manifest):
            raise ValueError("Unexpected review module manifest")


def validate_dependencies():
    """Check what moon build --frozen uses, independent of MOON_HOME and ZIP caches."""
    validate_modules()
    for name, (_, dependencies) in MODULES.items():
        cache = BRIDGES / name / ".mooncakes"
        expected = {dep.split("@")[0]: dep for dep in dependencies}
        owners = {dep.split("/")[0] for dep in dependencies}
        if not _is_directory(cache):
            raise ValueError("Missing installed dependencies")
        for owner in cache.iterdir():
            is_dir = _is_directory(owner)
            if not is_dir and owner.name == ".moon-lock":
                continue
            if not is_dir or owner.name not in owners:
                raise ValueError("Unexpected Mooncakes owner")
            for package in owner.iterdir():
                key = expected.pop(owner.name + "/" + package.name, None)
                if not key or not _is_directory(package) or _source_hash(package) != SOURCES[key]:
                    raise ValueError("Unexpected installed Mooncakes content")
        if expected:
            raise ValueError("Missing installed dependencies")
    return SOURCES.copy()
