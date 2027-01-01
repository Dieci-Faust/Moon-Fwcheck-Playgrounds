"""Offline, bidirectional P21 handoff rehearsal. Run from a trusted P22 checkout."""

import argparse
import base64
import hashlib
import io
import json
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path

from package_playgrounds import ROOT, PORT_REPORTS, check_files, vsix_members


# Freeze BOTH layers before any code runs. Sources and derivation in docs/p22.md.
# Never learn a pin from the files beside the archive or from a received code.
PINS = {
    "accepted": (
        "689f161126ec8130e5755be90f614d7c545d04db2d06117333df5bc8968a43d4",
        "d1ef262e28e860c0bcffe95451cb4469bc06b758f33a2cbdfbb0c965403209ea",
        "f028f3c76ad3d7556f60186a6e5e2b08b86a8e93832ac49ae2e47291a1abe6e3",
    ),
    "github": (
        "a7bcb33acbbeb26edbe507ca7b383a37ac7d5679763383a0f6de8fb0ef3a8833",
        "3e393c6ed0611503d6e12c5fd1a75f24b3508f1632283cd54334731cef80e3c9",
        "1198225d6ed73076b8d7c5cb0d54c77a626d288959f0b22b00e938a6b04a8613",
    ),
}
VSIX = "moon-fwcheck.vsix"
MANIFEST = "SHA256SUMS"
RANGE = "moon-fwcheck-range"
OUTPUT = ROOT / "_build/p22-aa4850b"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def authenticate(label, archive, directory):
    raw = archive.read_bytes()
    outer, vsix, manifest = PINS[label]
    require(digest(raw) == outer, f"{label} ZIP SHA-256 mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        require(len(z.namelist()) == len(set(z.namelist())) == 81, f"{label} ZIP members")
        kit = {name: z.read(name) for name in z.namelist()}
    require(digest(kit[VSIX]) == vsix, f"{label} VSIX SHA-256 mismatch")
    require(digest(kit[MANIFEST]) == manifest, f"{label} manifest SHA-256 mismatch")
    expected = "".join(f"{digest(data)}  {name}\n" for name, data in sorted(kit.items()) if name != MANIFEST)
    require(kit[MANIFEST] == expected.encode(), f"{label} 80 ordered checksums")
    check_files(directory, kit)
    for name, data in kit.items():
        require((directory / name).read_bytes() == data, f"{label} extracted file differs: {name}")
    package = json.loads((ROOT / "vscode-extension/package.json").read_bytes())
    members = vsix_members(kit[VSIX], package)
    require(len(members) == 22, f"{label} VSIX members")
    return kit, members


def originals(accepted, checkpoint):
    local = authenticate("accepted", accepted / "P21-candidate.zip", accepted / "P21-candidate")
    ci = authenticate("github", checkpoint / "ci-P21-18394106595.zip", checkpoint / "ci-downloads/moon-fwcheck-vsix")
    for a, b, different in (
        (local[0], ci[0], {VSIX, MANIFEST}),
        (local[1], ci[1], {"extension/dist/engine.mjs", "extension/dist/policy.mjs"}),
    ):
        require(a.keys() == b.keys() and {k for k in a if a[k] != b[k]} == different, "P21 file differences")
    for name in ("engine.mjs", "policy.mjs"):
        key = "extension/dist/" + name
        # Diagnostic comparison only. Never execute or bind the rewritten bytes.
        diagnostic, count = re.subn(rb"\b1e\+0(?=\d\d\b)", b"1e+", local[1][key])
        require(count == 22 and diagnostic == ci[1][key], f"Unexpected difference in {name}")
    return {"accepted": local, "github": ci}


def materialize(folder, files):
    for name, data in files.items():
        path = folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as stream:
            stream.write(data)


def binding(report, before, after):
    parts = ["moon-fwcheck-range/v1", digest(report), digest(before), digest(after), ""]
    return digest("\n".join(parts).encode("ascii"))


def code(bound, cell, row, column):
    head = f"FWP1.{cell}.{row}.{column}"
    check = hashlib.sha256(f"{head}\n{bound}\n".encode("ascii")).digest()
    return head + "." + base64.urlsafe_b64encode(check).decode("ascii").rstrip("=")


def expected_wire(kit):
    # Independent of the JS locator, matrix and sender. Only completed cells travel.
    codes = []
    for case, completed in zip(PORT_REPORTS, (3, 4, 12), strict=True):
        report, left, right = (kit[f"{RANGE}/{case}/{n}"] for n in ("report.json", "before.v4", "after.v4"))
        bound = binding(report, left, right)
        for row, group in enumerate((0, 0, 4, 4, 8, 8, 8, 8)):
            for column in range(4):
                if group + column < completed:
                    codes.append(code(bound, group + column, row, column))
    # One explicitly external fixture. Its independent pin lives in the trusted driver.
    codes.append(code(binding(report + b"\n", left, right), 5, 3, 1))
    require(len(set(codes)) == len(codes) == 47, "Code collision or missing point")
    return ("\n".join(codes) + "\n").encode("ascii")


def endpoint(folder, driver, role, source, wire=b""):
    kit, members = source
    folder.mkdir()
    materialize(folder, {k: v for k, v in kit.items() if k.startswith(RANGE + "/")})
    materialize(folder, {k: v for k, v in members.items() if k.startswith("extension/dist/")})
    # No extension development tree, shared module cache, shared documents or host clipboard.
    with (folder / "stderr.log").open("xb") as errors, (folder / "stdout.log").open("xb") as logs:
        subprocess.run(["node", driver, role],
                       input=wire, cwd=folder, stdout=logs, stderr=errors, check=True, timeout=240)
    log = json.loads((folder / "stdout.log").read_bytes())
    require(log["role"] == role and log["counts"] == [[6, 26], [8, 24], [32, 0]], f"{role} coverage")
    require(log["external"] and log["root"] == str(folder), f"{role} isolation")
    return log


def rehearse(out, packages):
    # Freeze one copy of the trusted driver for all four processes. Reproduction
    # must not silently mix revisions if the checkout changes during the run.
    driver = out / "p22_endpoint.cjs"
    materialize(out, {driver.name: Path(__file__).with_name(driver.name).read_bytes()})
    wire = expected_wire(packages["accepted"][0])
    runs = []
    for first, second in (("accepted", "github"), ("github", "accepted")):
        direction = out / f"{first}-to-{second}"
        direction.mkdir()
        sender = direction / "send # A"
        receiver = direction / "receive # B"
        left = endpoint(sender, driver, "send", packages[first])
        actual = (sender / "codes.txt").read_bytes()
        require(actual == wire, "Unexpected wire bytes, coordinates, order or tag")
        right = endpoint(receiver, driver, "receive", packages[second], actual)
        require(left["root"] != right["root"] and left["points"] == right["points"], "Endpoint mismatch")
        require(len(left["points"]) == 46 and left["external"] == right["external"], "Missing or inconsistent evidence")
        runs.append(dict(sender=first, receiver=second, counts=right["counts"], codesSha256=digest(wire),
                         senderPid=left["pid"], receiverPid=right["pid"], node=right["node"],
                         senderControls=left["controls"], receiverControls=right["controls"],
                         observations=right["observations"]))
        print(f"PASS {first} -> {second}: 46 verified, 50 unknown refused, 1 external", flush=True)
    return runs


def arguments(parser):
    parser.add_argument("--accepted", type=Path, default=ROOT / "_build/p21-e1e2c6d/accepted")
    parser.add_argument("--checkpoint", type=Path, default=ROOT.parent / "Moon-Fwcheck/_build/r6-checkpoint-20270101")


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    arguments(parser)
    args = parser.parse_args()
    OUTPUT.mkdir(exist_ok=True, parents=True)
    out = Path(tempfile.mkdtemp(prefix="pair-", dir=OUTPUT)).resolve()
    print(out, flush=True)
    try:
        packages = originals(args.accepted, args.checkpoint)
        print("PASS both P21 archives, directories, manifests and VSIX identities", flush=True)
        runs = rehearse(out, packages)
        require(packages == originals(args.accepted, args.checkpoint), "Originals changed during rehearsal")
        summary = dict(mode="local simulation", pins=PINS, runs=runs,
                       driverSha256=digest((out / "p22_endpoint.cjs").read_bytes()))
        (out / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except (ValueError, OSError, KeyError, zipfile.BadZipFile, subprocess.SubprocessError) as error:
        (out / "failure.txt").write_text(str(error), encoding="utf-8")
        raise SystemExit(f"FAIL {error}. See logs in {out}") from error


if __name__ == "__main__":
    main()
