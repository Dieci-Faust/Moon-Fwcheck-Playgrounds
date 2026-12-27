"""Open the downloaded demos with the VSIX pinned by the producer job."""

import argparse
import hashlib
import io
import json
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from package_playgrounds import DEMOS, check_files, kit_files


ROOT = Path(__file__).resolve().parents[1]


def unpack(vsix, expected, work):
    # Authenticate the exact bytes used below before opening or executing them.
    # The expected digest must travel separately from the downloaded files.
    raw = vsix.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected:
        raise ValueError("VSIX SHA-256 differs from the producer job")
    package = json.loads((ROOT / "vscode-extension/package.json").read_bytes())
    names = ["[Content_Types].xml", "extension.vsixmanifest", "extension/package.json",
             "extension/readme.md", *("extension/" + name for name in package["files"])]
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        if sorted(archive.namelist()) != sorted(names):
            raise ValueError("Unexpected VSIX file set")
        files = {name: archive.read(name) for name in names}
    if not all(files.values()) or json.loads(files["extension/package.json"]) != package:
        raise ValueError("Empty VSIX entry or package.json differs from the checkout")
    identity = ET.fromstring(files["extension.vsixmanifest"]).find("{*}Metadata/{*}Identity")
    if identity is None or any(identity.get(key) != package[field] for key, field in (
        ("Id", "name"), ("Publisher", "publisher"), ("Version", "version"),
    )):
        raise ValueError("VSIX identity differs from the checkout")
    for name in package["files"]:
        (work / Path(name).name).write_bytes(files["extension/" + name])
    print("PASS VSIX", package["version"], expected, flush=True)


# Use only the worker and its dependencies from the unpacked VSIX. Check
# both opening the report and the fingerprint recheck performed before a jump.
WORKER = r"""
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Worker } from "node:worker_threads";

const [dir, extra] = process.argv.slice(2);
async function open(name, folder = join(dir, "moon-fwcheck-" + name)) {
  const manifest = join(folder, name + ".json");
  async function run(fingerprint) {
    const worker = new Worker(resolve("worker.mjs"), { workerData: { manifest, fingerprint }, execArgv: [] });
    const [value] = await once(worker, "message");
    assert.equal(value.error, undefined, name + ": " + value.error);
    return value;
  }
  const result = await run();
  assert.match(result.fingerprint, /^[0-9a-f]{64}$/);
  assert.deepEqual(await run(result.fingerprint), { verified: true });
  return result;
}

// Both explanations belong only to the editor. Removing them must recover
// the entire saved P7 projection, including the original regression sets.
async function checkOrigins(folder, expected, extended = true) {
  const projection = JSON.parse(await readFile(join(folder, "projection.json"), "utf8"));
  const plain = await open("policy", folder);
  assert.equal(plain.policy.checks.length, expected.length);
  const checks = plain.policy.checks.map(({ origins, access, ...check }, index) => {
    assert.equal(check.index, index);
    const { access: changes, ...parts } = expected[index];
    assert.deepEqual(origins, { index, existing: [], regressed: [], previouslyUnknown: [], ...parts });
    assert.deepEqual(access, {
      index, granted: [], revoked: [], changedDenial: [], beforeImplicit: [], afterImplicit: [], ...changes,
    });
    assert.deepEqual(check.regressed, origins.regressed);
    return check;
  });
  assert.deepEqual({ ...plain.policy, checks }, projection);
  if (!extended) return plain;

  const report = await open("regressions", folder);
  const { regressions, ...policy } = report.policy;
  assert.deepEqual(policy, plain.policy);
  assert.deepEqual(report.packets, plain.packets);
  const selected = checks.filter(check => check.regressed.length);
  assert.deepEqual(regressions.map(r => [r.index, r.localIndex, r.left.packet.sourceIp]),
    selected.map((r, i) => [r.index, i, r.regressed[0].split("/")[0]]));
  return report;
}

const fourAddresses = [{
  existing: ["192.0.2.0/31"], regressed: ["192.0.2.2/31"], access: { revoked: ["192.0.2.2/31"] },
}];
"""


CHECK = WORKER + r"""
function stops(report, pair) {
  const source = report.sources[pair.batch ?? 0];
  return [pair.left, pair.right].map((trace, i) => {
    const { line, start, end } = trace.stopRange;
    const text = (i ? source.after : source.before).split(/\r?\n/)[line];
    return [trace.outcome.verdict, line + 1, text.slice(start, end)];
  });
}

const replay = await open("replay");
assert.deepEqual(replay.summary, { verdictChanged: 2, pathChanged: 1, same: 1, undecided: 0 });
const ssh = [["ACCEPT", 6, "-A"], ["ACCEPT", 8, "-A"]];
assert.equal(replay.packets[3].classification, "pathChanged");
assert.deepEqual(stops(replay, replay.packets[3]), ssh);
console.log("PASS downloaded replay: four packets, #4 ACCEPT L6 -> ACCEPT L8");

const policy = await checkOrigins(join(dir, "moon-fwcheck-policy"), [
  { regressed: ["192.0.2.128/25"], access: { revoked: ["192.0.2.128/25"] } }, {}, {},
], false);
assert.deepEqual(policy.policy.summary, { proven: 2, violated: 1, unknown: 0 });
assert.equal(policy.packets[0].left.packet.sourceIp, "192.0.2.128");
assert.deepEqual(stops(policy, policy.packets[0]), [["ACCEPT", 8, "-A"], ["DROP", 3, ":INPUT"]]);
console.log("PASS downloaded policy: three requirements, #1 ACCEPT L8 -> DROP L3");

// Compare only the three selected files. The preview must also work with
// rules from one demo and queries from another, without a replay manifest.
const packets = await readFile(join(dir, "moon-fwcheck-replay", "packets.json"), "utf8");
async function preview(source, queries = packets) {
  const workerData = { ...source, preview: true, packets: queries };
  const worker = new Worker(resolve("worker.mjs"), { workerData, execArgv: [] });
  const [value] = await once(worker, "message");
  assert.equal(value.error, undefined);
  return value;
}
const four = await preview(replay.sources[0]);
assert.deepEqual(four.summary, replay.summary);
assert.deepEqual(four.packets[3], replay.packets[3]);
const sample = await preview(policy.sources[0]);
assert.deepEqual(sample.summary, { verdictChanged: 0, pathChanged: 0, same: 4, undecided: 0 });
const five = JSON.parse(packets);
five.push({ ...five[3], src: "192.0.2.128" });
const witness = await preview(policy.sources[0], JSON.stringify(five));
assert.deepEqual(witness.packets.slice(0, 4), sample.packets);
assert.equal(witness.packets[4].access, "lost");
assert.deepEqual(stops(policy, witness.packets[4]), stops(policy, policy.packets[0]));
console.log("PASS downloaded preview: four unchanged samples, SSH loss only on #5");

const capture = await open("capture");
assert.deepEqual(capture.summary, { verdictChanged: 33, pathChanged: 17, same: 16, undecided: 0 });
assert.deepEqual(capture.sources.map(s => s.family), ["ipv4", "ipv4", "ipv6"]);
const second = capture.packets[1], last = capture.packets[65];
assert.deepEqual([second.batch, second.localIndex, second.left.packet.protocol], [2, 0, "udp"]);
assert.deepEqual([last.batch, last.localIndex, last.left.packet.protocol], [1, 0, "tcp"]);
assert.deepEqual(stops(capture, second), [["ACCEPT", 3, "-A"], ["DROP", 3, "-A"]]);
assert.deepEqual(stops(capture, last), ssh);
console.log("PASS downloaded capture: 66 records, #2 IPv6/UDP and #66 IPv4/TCP");

if (extra) {
  const report = await checkOrigins(extra, fourAddresses);
  assert.deepEqual(report.policy.summary, { proven: 0, violated: 1, unknown: 0 });
  assert.equal(report.policy.regressions.length, 1);
  const first = report.packets[0], regression = report.policy.regressions[0];
  assert.deepEqual([first.index, first.left.packet.sourceIp], [0, "192.0.2.0"]);
  assert.deepEqual([regression.index, regression.left.packet.sourceIp], [0, "192.0.2.2"]);
  const drop = ["DROP", 2, ":INPUT"];
  assert.deepEqual(stops(report, first), [drop, drop]);
  assert.deepEqual(stops(report, regression), [["ACCEPT", 3, "-A"], drop]);
  console.log("PASS four-address review: existing DROP L2 and regression ACCEPT L3 -> DROP L2");
}
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="parent of the four downloaded artifact directories")
    parser.add_argument("--vsix-sha256", required=True, help="trusted VSIX digest from the build job")
    parser.add_argument("--regressions", type=Path, help="also check a four-address P9 report directory")
    args = parser.parse_args()
    directory = args.directory.resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="fwcheck-artifacts-") as temp:
        kit = directory / "moon-fwcheck-vsix"
        vsix = kit / "moon-fwcheck.vsix"
        unpack(vsix, args.vsix_sha256, Path(temp))
        expected = kit_files(vsix, {name: directory / ("moon-fwcheck-" + name) for name in DEMOS})
        check_files(kit, expected)
        for name, data in expected.items():
            if (kit / name).read_bytes() != data:
                raise ValueError(f"Playgrounds kit differs from standalone artifacts or checkout: {name}")
        print("PASS Playgrounds kit, licenses, checksums and standalone demos", flush=True)
        command = ["node", "--input-type=module", "-", str(kit)]
        if args.regressions:
            command.append(str(args.regressions.resolve(strict=True)))
        subprocess.run(command, input=CHECK.encode(), cwd=temp, check=True, timeout=180)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, ET.ParseError, zipfile.BadZipFile, subprocess.SubprocessError) as error:
        raise SystemExit(f"Artifact verification failed: {error}") from error
