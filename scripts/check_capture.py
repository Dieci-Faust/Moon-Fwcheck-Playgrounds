"""Independently check offline P8 decoding, batching and replay provenance."""

import argparse
import json
import subprocess
import sys
import tempfile
from ipaddress import ip_address
from pathlib import Path

from capture_samples import DEMO, DNS6, FOUR, capture, demo_capture, frame, query
from check_replay import SUMMARY, check_bundle, digest


ROOT = Path(__file__).resolve().parents[1]
BRIDGE = ROOT / "bridges/mooncap"
FIXTURES = BRIDGE / "fixtures"
DECODER = BRIDGE / "_build/wasm/release/build/cmd/queries/queries.wasm"
RULES4 = ("--before", FIXTURES / "before.v4", "--after", FIXTURES / "after.v4")
RULES6 = ("--before-v6", FIXTURES / "before.v6", "--after-v6", FIXTURES / "after.v6")


def require(ok, message):
    if not ok:
        raise SystemExit(f"Capture: {message}")


def read(folder, name):
    return json.loads((folder / name).read_bytes())


def normalized(items):
    # The pinned engine emits IPv6 in eight groups. Compare addresses by value.
    return [{**q, "src": str(ip_address(q["src"])), "dst": str(ip_address(q["dst"]))} for q in items]


def check_decoder():
    def decode(payload, expected=None, record=None, reason=None):
        proc = subprocess.run(["moonrun", DECODER, "--"], input=payload,
                              capture_output=True, timeout=30)
        if expected is not None:
            require(proc.returncode == 0 and normalized(json.loads(proc.stdout)) == expected,
                    f"unexpected decoder output for {len(expected)} packets: {proc.stderr[:160]!r}")
        else:
            require(proc.returncode == 2 and not proc.stdout and proc.stderr, "partial decode")
            if record is not None:
                require(proc.stderr.startswith(f"record {record}:".encode()),
                        f"expected error on record {record}, got {proc.stderr[:160]!r}")
            if reason:
                require(reason.encode() in proc.stderr, f"expected {reason}, got {proc.stderr[:160]!r}")

    udp4 = query("192.0.2.10", "198.51.100.20", "udp", 443)
    tcp6 = query("2001:db8::2", "2001:db8::1", "tcp", 22)
    items = [FOUR[0], DNS6, udp4, tcp6]
    for ethernet in (True, False):
        frames = [frame(item, ethernet=ethernet) for item in items]
        # Odd payload length and Ethernet minimum-frame padding are distinct.
        frames[2] = frame(udp4, ethernet=ethernet, payload=b"abc")
        for pcapng in (True, False):
            decode(capture(frames * 64, pcapng=pcapng, ethernet=ethernet), items * 64)
    frames = [frame(item) for item in items]
    decode(capture(frames * 64 + frames[:1]))
    for index, offset in [(0, 20 + 16), (1, 40 + 6), (2, 20 + 6), (3, 40 + 16), (0, 10)]:
        damaged = bytearray(frames[index])
        damaged[14 + offset] ^= 1  # Transport or IPv4 header checksum.
        layer = "ipv4" if offset == 10 else items[index]["proto"]
        decode(capture([frames[0], frames[1], damaged]), record=3, reason=layer + "_checksum")
    # Omitting a UDP checksum is permitted only in IPv4.
    decode(capture([frames[2][:40] + b"\0\0" + frames[2][42:]]), [udp4])
    decode(capture([frames[1][:-2] + b"\0\0"]), record=1, reason="ipv6_udp_checksum_missing")
    decode(capture([frames[0][:-1] + b"\x01"]), record=1)
    arp = frames[0][:12] + b"\x08\x06" + frames[0][14:]
    decode(capture([frames[0], arp]), record=2)
    for pcapng in (True, False):
        decode(capture(frames, pcapng=pcapng)[:-1])
    print("PASS PCAP and PCAPNG, RAW and Ethernet, TCP/UDP, dual stack, checksums and 256/257")


def check_batches(folder):
    manifest = read(folder, "capture.json")
    queries = read(folder, "packets.json")
    require(normalized(queries) == DEMO, "physical order, direction or duplicates changed")
    require(not any(p.suffix.lower() in {".pcap", ".pcapng", ".cap"} for p in folder.rglob("*")),
            "raw capture copied into the bundle")
    batches = [
        {"family": "ipv4", "records": [1, *range(3, 66)]},
        {"family": "ipv4", "records": [66]},
        {"family": "ipv6", "records": [2]},
    ]
    totals = dict(verdictChanged=33, pathChanged=17, same=16, undecided=0)
    hashes = {"packets.json": digest(folder / "packets.json")}
    for number, batch in enumerate(batches, 1):
        batch_dir = folder / f"batch-{number:02d}"
        family = batch["family"]
        suffix = family[-2:]
        replay = read(batch_dir, "replay.json")
        hashes[f"{batch_dir.name}/replay.json"] = digest(batch_dir / "replay.json")
        names = (f"before.{suffix}", f"after.{suffix}", "packets.json", "compare.sarif",
                 "analysis.sarif", "merged.sarif")
        for name in names[:2]:
            require(digest(batch_dir / name) == digest(FIXTURES / name), "wrong family snapshots")
        require(replay["format"] == "moon-fwcheck-replay/v2" and replay["family"] == family,
                "batch version or family")
        require(replay["sha256"] == {name: digest(batch_dir / name) for name in names}, "batch hashes")
        selected = [queries[i - 1] for i in batch["records"]]
        require(read(batch_dir, "packets.json") == selected, "batch lost original ordering")
        pair, single, merged = (read(batch_dir, name) for name in names[3:])
        require(merged == {**pair, "runs": pair["runs"] + single["runs"]}, "changed SARIF evidence")
        classes = (["verdictChanged", "same", "verdictChanged", "pathChanged"] * 16
                   if number == 1 else ["pathChanged" if number == 2 else "verdictChanged"])
        require(replay["summary"] == {key: classes.count(key) for key in totals}, "batch summary")
        for side, run in zip(("left", "right"), pair["runs"], strict=True):
            traces = [r["properties"] for r in run["results"] if r["ruleId"] == "TRACE001"]
            require([t["packetIndex"] for t in traces] == list(range(len(selected))), "packet indices")
            require([t["classification"] for t in traces] == classes, "order of classifications")
            for trace, item in zip(traces, selected, strict=True):
                packet = trace["packet"]
                require((packet["sourceIp"], packet["destinationIp"], packet["protocol"],
                         packet["sourcePort"], packet["destinationPort"]) ==
                        (item["src"], item["dst"], item["proto"], item["sport"], item["dport"]),
                        "batch trace and original query disagree")
            first = traces[0]
            if number == 2:
                require(first["firstDifference"][side]["span"]["line"] == 6 and
                        first["stopSpan"]["line"] == (6 if side == "left" else 8), "record 66 path")
            elif number == 3:
                require(first["stopSpan"]["line"] == 3 and
                        first["outcome"]["verdict"] == ("ACCEPT" if side == "left" else "DROP"),
                        "record 2 DNS verdict")
    require(manifest == {"format": "moon-fwcheck-capture/v1", "sha256": hashes,
                         "batches": batches, "summary": totals}, "capture manifest or record mapping")
    print("PASS 66 ordered records, batches 64 + 1 + 1, DNS record 2 and SSH record 66")


def check_external_writer(run, tmp):
    # Optional interoperability test. dpkt writes both containers independently
    # and reads the Ethernet/IP/transport headers from non-empty datagrams.
    import dpkt

    udp4 = query("192.0.2.10", "198.51.100.20", "udp", 443)
    tcp6 = query("2001:db8::1", "2001:db8::2", "tcp", 22)
    items = [FOUR[0], DNS6, udp4, tcp6] * 63 + FOUR[:3] + [DNS6]
    classic, ng = tmp / "writer.pcap", tmp / "writer.pcapng"
    for codec, path in [(dpkt.pcap, classic), (dpkt.pcapng, ng)]:
        with path.open("wb") as stream:
            writer = codec.Writer(stream, snaplen=65535)
            for i, item in enumerate(items):
                packet = dpkt.ethernet.Ethernet(frame(item, payload=b"fixture"))
                require(packet.data.data.dport == item["dport"] and packet.data.data.sport == item["sport"],
                        "independent transport decoding disagrees")
                writer.writepkt(bytes(packet), ts=1700000000 + i // 4)
        with path.open("rb") as stream:
            require(len(list(codec.Reader(stream))) == 256, "independent reader lost packets")
    folder = tmp / "writer"
    run("--pcap", ng, "--out", folder, *RULES4, *RULES6)
    run("--verify", folder, "--pcap", classic)
    result = read(folder, "capture.json")
    require([len(b["records"]) for b in result["batches"]] == [64, 64, 1, 64, 63],
            "expected five batches from 129 IPv4 and 127 IPv6 records")
    require(normalized(read(folder, "packets.json")) == items, "independent writer changed replay order")
    require(result["summary"] == dict(verdictChanged=129, pathChanged=63, same=64, undecided=0),
            "unexpected classifications for the 256-record example")
    print("PASS dpkt PCAPNG to PCAP verification, 256 records, five batches")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path, help="local Moon-Fwcheck v0.3.0 main.wasm")
    parser.add_argument("--demo", type=Path, default=ROOT / "_build/capture-demo")
    parser.add_argument("--dpkt", action="store_true", help="also test files written with dpkt 1.9.8")
    args = parser.parse_args()
    command = [sys.executable, ROOT / "scripts/replay.py"]
    if args.cli:
        command.extend(["--cli", args.cli.resolve(strict=True)])

    def run(*options, reject=False, reason=None):
        proc = subprocess.run([*command, *options], cwd=ROOT, capture_output=True, timeout=300)
        if (proc.returncode != 0) != reject or (reason and reason not in proc.stderr):
            sys.stderr.buffer.write(proc.stdout + proc.stderr)
            raise SystemExit(f"Capture: unexpected exit {proc.returncode} for {options[0]}")

    demo = args.demo.absolute()
    with tempfile.TemporaryDirectory(prefix="fwcheck capture ") as temp:
        tmp = Path(temp)
        fresh = tmp / "fresh" if demo.exists() else demo
        run("--demo-capture", "--out", fresh)
        command.append("--offline")
        check_decoder()
        check_batches(fresh)
        raw = tmp / "raw.pcap"
        raw.write_bytes(capture([frame(item, ethernet=False) for item in DEMO],
                                pcapng=False, ethernet=False))
        other = tmp / "classic"
        run("--out", other, *RULES4, *RULES6, "--pcap", raw)
        for path in fresh.rglob("*"):
            if path.is_file() and path.name != "LICENSE":
                name = path.relative_to(fresh)
                require(digest(path) == digest(other / name) == digest(demo / name),
                        f"{name} differs across paths or formats, existing demo left untouched")
        capture_path = tmp / "sample.pcapng"
        capture_path.write_bytes(demo_capture())
        run("--verify", demo, "--pcap", capture_path)
        run("--verify", demo / "batch-03")
        incomplete = tmp / "incomplete"
        run("--pcap", capture_path, "--out", incomplete, *RULES4, reject=True, reason=b"--before-v6")
        require(not incomplete.exists(), "missing IPv6 rules left a partial bundle")
        # Even a failure in the final family must not publish the earlier batches.
        bad_rules = tmp / "bad.v6"
        bad_rules.write_bytes(b"*filter\n:INPUT DROP [0:0]\n-A INPUT -p udp --dport BAD -j DROP\nCOMMIT\n")
        run("--pcap", capture_path, "--out", incomplete, *RULES4, *RULES6[:-1], bad_rules,
            reject=True, reason=b"batch-03")
        require(not incomplete.exists(), "invalid IPv6 rules published earlier batches")
        # Alter the index only. All file hashes are still valid.
        manifest = read(other, "capture.json")
        manifest["batches"][0]["records"][:2] = [3, 1]
        (other / "capture.json").write_bytes((json.dumps(manifest, indent=2) + "\n").encode())
        run("--verify", other, reject=True, reason=b"capture.json differs")
        raw.write_bytes(capture([frame(item, ethernet=False) for item in FOUR],
                                pcapng=False, ethernet=False))
        run("--verify", demo, "--pcap", raw, reject=True, reason=b"record 2:")
        legacy = tmp / "legacy"
        run("--out", legacy, *RULES4, "--pcap", raw)
        check_bundle(legacy, FOUR, SUMMARY)
        run("--verify", legacy, "--pcap", raw)
        require(not (legacy / "capture.json").exists(), "single IPv4 TCP batch should use v1")
        raw.write_bytes(capture([frame(DNS6)]))
        ipv6 = tmp / "v6"
        run("--out", ipv6, *RULES6, "--pcap", raw)
        require(read(ipv6, "capture.json")["batches"] == [{"family": "ipv6", "records": [1]}],
                "single-family IPv6 replay needs IPv6 snapshots only")
        print("PASS cross-format reproduction, changed mapping, mismatched capture and v1 replay")
        if args.dpkt:
            check_external_writer(run, tmp)
    print("PASS capture demo", demo)


if __name__ == "__main__":
    main()
