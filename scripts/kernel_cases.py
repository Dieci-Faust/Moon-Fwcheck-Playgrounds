"""Fixed public inputs for an isolated kernel measurement. No model labels."""

import hashlib
import json
from pathlib import Path

if __package__:
    from . import check_cases
else:
    import check_cases


ROOT = Path(__file__).resolve().parents[1]
ACCESS = ROOT / "bridges/policy/fixtures/access"
EVIDENCE = ROOT / "docs/kernel/observations.json"
# Entry points and missing inputs, independent of the model's decision.
SKIP = {
    "moby/internal.v4#5": "missing input interface",
    "moby/published.v4#1": "connection state",
    "moby/published.v4#2": "connection state",
    "moby/published.v4#3": "direct user chain",
    "moby/published.v4#4": "direct user chain",
    "kubernetes/endpoints.v4#1": "connection state",
    "kubernetes/endpoints.v4#2": "direct user chain",
    "kubernetes/endpoints.v4#3": "direct user chain",
}


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def plan():
    work = []
    skipped = set()

    def add(name, rules, packet):
        work.append(dict(id=name, rules=rules, packet=packet))

    for case in check_cases.load_cases()[0]:
        for n, packet in enumerate(case["probes"], 1):
            name = f"{case['id']}#{n}"
            if name in SKIP:
                skipped.add(name)
                if name == "moby/internal.v4#5":
                    add(name + "+br-off", case["rules"], dict(packet, inIface="br-off"))
                continue
            add(name, case["rules"], packet)
    if skipped != SKIP.keys() or len(work) != 29:
        raise ValueError("review public kernel coverage")
    for side in ("before", "after"):
        rules = (ACCESS / f"{side}.v4").read_bytes().replace(b"\r\n", b"\n").decode()
        for n in (0, 1):
            add(f"access/{side}.v4#{n + 1}", rules, dict(
                chain="INPUT", src=f"192.0.2.{n}", dst="198.51.100.20",
                sport=42000, dport=22, proto="tcp"))
    # Freeze IDs, order, rules, entry chains, interfaces and tuples before
    # running any system commands. No arbitrary rules or packets are accepted.
    checksum = digest(json.dumps(work, sort_keys=True, separators=(",", ":")))
    if checksum != "4392dfc699448b7517da8e5b49035477ae6aa940f5d95a686193f5405c366970":
        raise ValueError(f"review changed kernel plan ({checksum})")
    return work


def devices(q):
    # For a same-interface FORWARD, the route deliberately points back
    # through the receiving veth. No physical bridge is involved.
    return q.get("inIface", "in0"), q.get("outIface", "out0") if q["chain"] == "FORWARD" else None
