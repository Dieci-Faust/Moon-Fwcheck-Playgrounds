"""Independent oracle for synthetic files. Run via scripts/p23.py --check."""

from collections import Counter
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile


FIX = Path(__file__).resolve().parent / "fixtures"
OLD = (FIX / "before.v4").read_bytes()
NEW = (FIX / "after.nft").read_bytes()
ALLOW = "ACCEPT"
DENY = "DROP"
DEFAULT = "ACCEPT policy L3:44"
FULL = (256, 50000, 10000)
MIXED = (0, 22, 23, 8001, 8002)
NFT_ONLY = (0, 8001, 8002)


def ip(*rules):
    body = "".join(f"-A INPUT {r}\n" for r in rules)
    return f"*filter\n:INPUT ACCEPT [0:0]\n{body}COMMIT\n".encode()


def nft(*rules):
    body = "".join(f"        {r}\n" for r in rules)
    return ("table ip filter {\n    chain input {\n"
            "        type filter hook input priority 0; policy accept;\n"
            + body + "    }\n}\n").encode()


def mixed(p):
    return DENY if p == 22 else ALLOW, "DROP rule L4:9" if p == 8001 else DEFAULT


def verify(name, raw, code, point, budget, queries, steps, starts):
    lines = raw.decode("ascii").splitlines()
    assert lines[0] == ("P23 IPv4 TCP 203.0.113.9:42000 -> 198.51.100.20:0-65535"
                        " | iptables filter/INPUT -> nft input hook")
    r, t, s = budget
    assert 0 <= steps <= t
    assert lines[1] == (f"maxRegions={r} maxTotalSteps={t} maxSteps={s} "
                        f"stepsUsed={steps} nftQueries={queries}"), (name, lines[1])
    counts, first, cursor = Counter(), {}, 0
    # Keep all joint cuts, even when adjacent intervals have identical actions.
    for segment, expected_lo in zip(lines[2:-2], starts, strict=True):
        span, evidence = segment.split(" ", 1)
        lo, hi = map(int, span[1:-1].split(","))
        assert span == f"[{lo},{hi}]" and expected_lo == cursor == lo <= hi < 65536, (name, span, cursor)
        for p in range(lo, hi + 1):
            old, new = point(p)
            if old.startswith("UNKNOWN"):
                kind = "unknown"
            elif old == new.split()[0]:
                kind = "same"
            else:
                kind = "lost" if old == ALLOW else "gained"
            assert evidence == f"{old} -> {new} {kind}", (name, p, segment, old, new)
            counts[kind] += 1
            first.setdefault(kind, p)
        cursor = hi + 1
    assert cursor == 65536
    assert lines[-2] == "ports=65536" + "".join(
        f" {k}={counts[k]}" for k in ("gained", "lost", "same", "unknown"))
    changed = bool(counts["gained"] + counts["lost"])
    complete = counts["unknown"] == 0
    assert lines[-1] == (f"provedChange={str(changed).lower()} complete={str(complete).lower()}"
                         f" firstProvedGain={first.get('gained', '-')}"
                         f" firstProvedLoss={first.get('lost', '-')}")
    assert code == (0 if complete else 3), (name, code)
    print(f"PASS {name} {len(lines)-4} intervals {lines[-2]} exit={code} "
          f"sha256={hashlib.sha256(raw).hexdigest()}", flush=True)


def check(work, wasm, js):
    # Exercise the wrapper before pathlib can discard a directory suffix.
    entry = FIX.parents[2] / "scripts" / "p23.py"
    for side in (0, 1):
        for suffix in ("/", "/."):
            files = [str(FIX / "before.v4"), str(FIX / "after.nft")]
            files[side] += suffix
            p = subprocess.run([sys.executable, "-IB", entry, *files],
                               capture_output=True, timeout=45)
            assert p.returncode == 2 and not p.stdout and b"expected a file name" in p.stderr
    print("PASS wrapper: directory suffixes rejected on both inputs", flush=True)

    # A failed candidate request must never succeed via the default archive.
    for extra in ([], ["--fw", FIX]):
        p = subprocess.run([sys.executable, "-IB", entry, "--fw-candidate", work / "absent",
                            *extra, FIX / "before.v4", FIX / "after.nft"],
                           capture_output=True, timeout=45)
        assert p.returncode == 2 and not p.stdout and b"--fw-candidate" in p.stderr, p.stderr
        assert (b"invalid --fw-candidate directory" in p.stderr) == (not extra), p.stderr
    print("PASS wrapper: missing candidate and conflicting sources rejected", flush=True)

    runners = (["moonrun", wasm, "--"], ["node", js])
    before, after = work / "旧 规则.v4", work / "新 规则.nft"
    passed = rejected = 0

    def case(name, old, new, point, queries, budget=FULL, *, steps=10, starts=MIXED):
        nonlocal passed
        before.write_bytes(old)
        after.write_bytes(new)
        outputs = []
        for run in runners:
            p = subprocess.run([*run, before, after, *map(str, budget)],
                               capture_output=True, timeout=45)
            assert not p.stderr and p.returncode in (0, 3), (name, p.returncode, p.stderr)
            outputs.append((p.stdout, p.returncode))
        assert outputs[0] == outputs[1], name
        verify(name, *outputs[0], point, budget, queries, steps, starts)
        passed += 1

    def reject(name, old, new, error, budget=FULL):
        nonlocal rejected
        for path, data in ((before, old), (after, new)):
            if isinstance(data, bytes):
                path.write_bytes(data)
        for run in runners:
            p = subprocess.run([*run, old if isinstance(old, Path) else before,
                                new if isinstance(new, Path) else after, *map(str, budget)],
                               capture_output=True, timeout=45)
            assert p.returncode == 2 and not p.stdout and error in p.stderr, (
                name, p.returncode, p.stderr, len(p.stdout))
        rejected += 1

    scenarios(work, case, reject)
    assert (passed, rejected) == (20, 22), (passed, rejected)
    print(f"PASS per backend: {passed} reports, {passed * 65536} ports, "
          f"{rejected} failures with empty stdout")


def scenarios(work, case, reject):
    """Let the public inventory test collect the same inputs without running a CLI."""
    case("mixed", OLD, NEW, mixed, 3)
    for reason, limit, budget in [
        ("regionLimit", -1, (0, 50000, 10000)),
        ("regionLimit", 21, (1, 50000, 10000)),
        ("regionLimit", 22, (2, 50000, 10000)),
        ("stepBudget", -1, (256, 0, 10000)),
        ("stepBudget", 21, (256, 5, 10000)),
        ("stepBudget", 22, (256, 6, 10000)),
    ]:
        # Old-side paired costs are 4, 2, 4. Unallocated cells coalesce
        # into one suffix, whereas fuel exhaustion keeps all three cells.
        slots, fuel, _ = budget
        starts = {0: NFT_ONLY, 1: (0, 22, 8001, 8002)}.get(slots, MIXED)
        case(f"{reason}-decided-{limit + 1}", OLD, NEW, lambda p: (
            mixed(p)[0] if p <= limit else f"UNKNOWN({reason})", mixed(p)[1]), 3, budget,
             steps=min(fuel, sum((4, 2, 4)[:slots])), starts=starts)
    case("step-limit", OLD, NEW, lambda p: (
        DENY if p == 22 else "UNKNOWN(stepLimit)", mixed(p)[1]), 3, (256, 50000, 1), steps=4)
    case("unsupported", ip("-i eth0 -j ACCEPT"), NEW, lambda p: (
        "UNKNOWN(unsupported=interface@L3:1)", mixed(p)[1]), 3, steps=0, starts=NFT_ONLY)
    case("only-ip", OLD, nft(), lambda p: (mixed(p)[0], DEFAULT), 1, starts=(0, 22, 23))
    case("only-nft", ip(), NEW, lambda p: (ALLOW, mixed(p)[1]), 3, steps=2, starts=NFT_ONLY)
    case("both-proved-incomplete", ip("-p tcp --dport 22 -j DROP", "-p tcp --dport 8002 -j DROP"),
         NEW, lambda p: mixed(p) if p < 8002 else ("UNKNOWN(regionLimit)", DEFAULT),
         3, (3, 50000, 10000), steps=14)
    case("default-drop", ip("-p tcp --dport 11:14 -j ACCEPT").replace(b":INPUT ACCEPT", b":INPUT DROP"),
         nft("tcp dport 13-17 accept").replace(b"policy accept", b"policy drop"),
         lambda p: (ALLOW if 11 <= p <= 14 else DENY,
                    "ACCEPT rule L4:9" if 13 <= p <= 17 else "DROP policy L3:44"), 3,
         starts=(0, 11, 13, 15, 18))
    case("endpoints", ip("-p tcp --dport 65535 -j DROP"), nft("tcp dport 0 drop"),
         lambda p: (DENY if p == 65535 else ALLOW, "DROP rule L4:9" if p == 0 else DEFAULT), 2,
         steps=6, starts=(0, 1, 65535))
    case("equivalent-shadow", ip("-p tcp --dport 8000:8002 -j DROP"),
         nft("tcp dport 8000-8002 drop", "tcp dport 8001 accept"),
         lambda p: (DENY, "DROP rule L4:9") if 8000 <= p <= 8002 else (ALLOW, DEFAULT), 5,
         starts=(0, 8000, 8001, 8002, 8003))
    case("set-and-flow", ip("-s 203.0.113.9 -d 198.51.100.20 -p tcp --sport 42000 "
                             "--dport 8000:8002 -j DROP"),
         nft("ip saddr 203.0.113.9/32 tcp dport 8001 accept", "tcp dport { 22, 8000-8002 } drop"),
         lambda p: (DENY if 8000 <= p <= 8002 else ALLOW,
                    "ACCEPT rule L4:9" if p == 8001 else
                    "DROP rule L5:9" if p in (22, 8000, 8002) else DEFAULT), 7,
         starts=(0, 22, 23, 8000, 8001, 8002, 8003))
    case("bom-crlf", *(b"\xef\xbb\xbf" + b.replace(b"\n", b"\r\n") for b in (OLD, NEW)),
         mixed, 3, (256, 50000, 100000))
    # Pad with short blank lines to avoid hitting the old parser's line limits.
    def padded(data):
        size = 262144 - len(data)
        return data + (b" " * 63 + b"\n") * (size // 64) + b" " * (size % 64)

    case("byte-limit", padded(OLD), padded(NEW), mixed, 3)
    reject("ip-too-large", padded(OLD) + b"\n", NEW, b"262144")
    reject("nft-too-large", OLD, padded(NEW) + b"\n", b"262144")
    reject("missing", work / "missing.v4", NEW, b"iptables")
    reject("directory", OLD, work, b"nft")
    for bad in (b"", b"\xff", ip("-p tcp --dport 65536 -j DROP"), b"-A INPUT -j DROP\n",
                ip("-j ACCEPT", "-p tcp --dport 65536 -j DROP")):
        reject("invalid-ip", bad, NEW, b"iptables", (0, 0, 1))
    for bad in (b"", b"\xff", nft("accept", "tcp dport 65536 drop"), NEW.replace(b"hook input", b"hook forward"),
                nft("counter drop"), nft() + nft().replace(b"filter {", b"other {")):
        reject("invalid-nft", OLD, bad, b"nft", (0, 0, 1))
    for b in ((257, 0, 1), (1, 50001, 1), (1, 1, 0), (1, 1, 100001), (-1, 1, 1)):
        reject("bad-budget", OLD, NEW, b"budget", b)

    evens = [f"tcp dport {p} drop" for p in range(0, 8192, 2)]
    case("8192-nft-plus-ip-cuts", ip("-p tcp --dport 9000 -j DROP"), nft(*evens),
         lambda p: (DENY if p == 9000 else ALLOW,
                    f"DROP rule L{4+p//2}:9" if p < 8192 and p % 2 == 0 else DEFAULT), 8192,
         starts=(*range(8192), 9000, 9001))
    reject("8193", ip(), nft("accept", *evens, "tcp dport 8191 drop"), b"8192")
    # Shadowed cuts still count. Exactly 1024 candidates per query, then one extra.
    misses = ["ip saddr 192.0.2.1/32 drop"] * 1023
    case("8388608-checks", ip(), nft(*misses, "accept", *evens),
         lambda p: (ALLOW, "ACCEPT rule L1027:9"), 8192, steps=2, starts=range(8192))
    reject("8388609-checks", ip(), nft(*misses, "ip saddr 192.0.2.1/32 tcp dport 0 drop",
                                      "accept", *evens), b"8388608")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("run with Python assertions enabled")
    with tempfile.TemporaryDirectory(dir=Path.cwd()) as tmp:
        check(Path(tmp), *sys.argv[1:])
