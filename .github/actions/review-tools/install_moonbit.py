"""Install the same RC3 build for the module matrix and both review runners."""

import hashlib
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import zipfile

VERSION = "1.0.0-rc3+59b6157b9"
CORE = "29b5deb23d0deee17dfac59f71a68e74df41d5c6fc3a94a8029a50404c88c5e8"
SDK = {
    ("Linux", "X64"): ("moonbit-linux-x86_64.tar.gz",
                       "578dae6dfa7abb5d2a3e7c5072457daeacfeb0ae025623a987a576d43cc10e74"),
    ("macOS", "ARM64"): ("moonbit-darwin-aarch64.tar.gz",
                         "a9cd546ac6b2580eb84a897d47e4796089521678b9ff52c2a1f753619238bcda"),
    ("Windows", "X64"): ("moonbit-windows-x86_64.zip",
                         "185e2d51d0e8f64fbd08b78927f5f3ef10c88b7207adcb3771ecd3222edae1b2"),
}


def install(source, expected, destination):
    with tempfile.TemporaryDirectory(dir=os.environ["RUNNER_TEMP"]) as staging:
        archive = Path(staging) / source.split("/")[-1]
        url = "https://cli.moonbitlang.com/" + source.replace("+", "%2B")
        subprocess.run(["curl", "-fsSL", "--retry", "3", url, "-o", archive], check=True)
        with archive.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
                raise SystemExit(f"Unexpected SHA-256 for {archive.name}")
        if archive.suffix == ".zip":
            with zipfile.ZipFile(archive) as package:
                package.extractall(destination)
        else:
            with tarfile.open(archive) as package:
                package.extractall(destination, filter="data")


def main():
    name, digest = SDK[os.environ["RUNNER_OS"], os.environ["RUNNER_ARCH"]]
    home = Path(tempfile.mkdtemp(prefix="moon-", dir=os.environ["RUNNER_TEMP"]))
    install(f"binaries/{VERSION}/{name}", digest, home)
    install(f"cores/core-{VERSION}.tar.gz", CORE, home / "lib")
    binaries = home / "bin"
    if os.name != "nt":
        for binary in [*binaries.iterdir(), binaries / "internal/tcc"]:
            if binary.is_file():
                binary.chmod(0o755)
    os.environ["MOON_HOME"] = str(home)
    os.environ["PATH"] = str(binaries) + os.pathsep + os.environ["PATH"]
    for flags in [["--all"], ["--target", "wasm-gc", "--quiet"]]:
        subprocess.run(["moon", "-C", home / "lib/core", "bundle", "--warn-list", "-a", *flags], check=True)
    subprocess.run(["moon", "version", "--all"], check=True)
    with open(os.environ["GITHUB_ENV"], "a", encoding="utf-8") as env:
        print(f"MOON_HOME={home}", file=env)
    with open(os.environ["GITHUB_PATH"], "a", encoding="utf-8") as path:
        print(binaries, file=path)


if __name__ == "__main__":
    main()
