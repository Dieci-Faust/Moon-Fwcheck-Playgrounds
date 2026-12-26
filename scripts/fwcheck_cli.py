"""Fetch or reuse the checksum-pinned Moon-Fwcheck CLI for downstream checks."""

import hashlib
import tempfile
import urllib.request
from pathlib import Path


URL = "https://github.com/Dieci-Faust/Moon-Fwcheck/releases/download/v0.3.0/main.wasm"
SHA256 = "9cfbe970609c2362a595ebc93d067b6dc6517fbc13ffdf7d51ca3dcc912423c4"


def verified_cli(module, path):
    cached = module / "_build" / "fwcheck-v0.3.0.wasm"
    if path is not None:
        path = path.resolve(strict=True)
    elif cached.is_file():
        path = cached
    if path is None:
        print("Downloading", URL, flush=True)
        with urllib.request.urlopen(URL, timeout=60) as response:
            data = response.read(1024 * 1024)
    else:
        data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise SystemExit("Unexpected v0.3.0 CLI digest, refusing to run it")
    if path is None:
        with tempfile.TemporaryDirectory(dir=cached.parent) as tmp:
            download = Path(tmp) / "main.wasm"
            download.write_bytes(data)
            download.replace(cached)
        path = cached
    return path
