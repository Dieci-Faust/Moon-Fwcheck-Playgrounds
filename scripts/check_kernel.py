"""Offline: recover verdicts and source lines from counted tables, then run MoonBit."""

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

if __package__:
    from . import check_cases, check_consumer
    from .kernel_cases import EVIDENCE, SKIP, devices, digest, plan
else:
    import check_cases
    import check_consumer
    from kernel_cases import EVIDENCE, SKIP, devices, digest, plan


def require(ok, message):
    if not ok:
        raise ValueError(message)


def layout(item):
    """Expected chain order *within* each chain, including non-verdict instrumentation."""
    q = item["packet"]
    base = {"INPUT": "ACCEPT", "FORWARD": "ACCEPT", "OUTPUT": "ACCEPT"}
    policy = {chain: (action, None) for chain, action in base.items()}
    rules = {chain: [] for chain in base}
    for n, line in enumerate(item["rules"].splitlines(), 1):
        if line in {"*filter", "COMMIT"}:
            continue
        if line.startswith(":"):
            chain, action, _ = line[1:].split()
            policy[chain] = action, n
            rules[chain] = []
            continue
        line = re.sub(r"^\[\d+:\d+\] ", "", line)
        op, chain, body = line.split(" ", 2)
        require(op == "-A" and chain != "OUTPUT", "unsupported rule")
        # Only the two spellings inserted by iptables-save for the /31 case.
        body = body.replace("-p tcp --dport", "-p tcp -m tcp --dport")
        if body.endswith(" -j REJECT"):
            body += " --reject-with icmp-port-unreachable"
        target = body.split(" -j ")[-1].removeprefix("-j ").split()[0]
        rules[chain].append((body, n, target))

    incoming, outgoing = devices(q)
    plen = 128 if ":" in q["src"] else 32
    monitor = f"-s {q['src']}/{plen} -d {q['dst']}/{plen} -i {incoming}"
    if outgoing:
        monitor += f" -o {outgoing}"
    monitor += f" -p {q['proto']} -m {q['proto']} --sport {q['sport']} --dport {q['dport']}"
    rules[q["chain"]].insert(0, (monitor, None, None))
    rules["OUTPUT"].append(("-j DROP", None, None))
    return policy, rules


def counted(text):
    require(isinstance(text, str), "expected table text")
    lines = [s for s in text.splitlines() if not s.startswith("#")]
    require(lines and lines[0] == "*filter" and lines[-1] == "COMMIT", "incomplete table")
    policies, chains = {}, {}
    started = False
    for line in lines[1:-1]:
        decl = re.fullmatch(r":(\S+) (ACCEPT|DROP|-) \[(\d+):(\d+)\]", line)
        if decl:
            require(not started and decl[1] not in policies, "unexpected declaration")
            policies[decl[1]] = decl[2], int(decl[3]), int(decl[4])
            chains[decl[1]] = []
            continue
        started = True
        rule = re.fullmatch(r"\[(\d+):(\d+)\] -A (\S+) (.+)", line)
        require(rule and rule[3] in chains, "missing count or chain")
        chains[rule[3]].append((rule[4], int(rule[1]), int(rule[2])))
    return policies, chains


def result(item, record):
    """Count hits, never infer DROP from a missing response or a skipped case."""
    q = item["packet"]
    require(record["id"] == item["id"] and record["packet"] == q and
            all(type(record["packet"][k]) is int for k in ("sport", "dport")) and
            record["rulesSha256LF"] == digest(item["rules"]), "input mismatch")
    spaces = record["namespaces"]
    require(type(record["uid"]) is int and record["uid"] > 0 and isinstance(spaces, list)
            and len(spaces) == len(set(spaces)) == 3 and all(type(n) is int and n > 0 for n in spaces),
            "invalid isolation metadata")
    clean = {"links": ["lo"], "routes4": "", "routes6": ""}
    require(record["router"] == record["sender"] == clean, "unexpected initial network")
    require(record["preRules"] == "", "pre-existing rules")
    for key in ("preRules", "restoreTest", "restore", "before", "after"):
        require(type(record["exits"][key]) is int and record["exits"][key] == 0, f"{key} failed")
    policies, rules = layout(item)
    pre, before = counted(record["before"])
    post, after = counted(record["after"])
    require(pre == {c: (action, 0, 0) for c, (action, _) in policies.items()}, "initial policies")
    require(before == {c: [(body, 0, 0) for body, _, _ in rows] for c, rows in rules.items()},
            "initial rules, counters or observer")
    require(pre.keys() == post.keys(), "chain set changed")
    entry = q["chain"]
    require(after[entry], "missing observer")
    _, packets, size = after[entry][0]
    transport = size - (40 if ":" in q["src"] else 20)
    valid = transport == 15 if q["proto"] == "udp" else 20 <= transport <= 60 and transport % 4 == 0
    require(packets == 1 and valid, "expected one observed packet")
    terminal = []
    required_jumps = set()
    # All jumps in this frozen plan are unconditional and first in their
    # chains. Account for them even when the destination has no hits.
    reached = {entry}
    chain = entry
    while True:
        first = next((r for r in rules[chain] if r[1] is not None), None)
        if not first or first[2] not in rules:
            break
        body, n, target = first
        require(body == f"-j {target}" and target not in reached, "unsupported jump")
        reached.add(target)
        required_jumps.add(n)
        chain = target
    matched = set()
    for chain, rows in rules.items():
        action, line = policies[chain]
        require(post[chain][0] == action, "policy changed")
        if post[chain][1:] != (0, 0):
            require(chain == entry and line and post[chain][1:] == (1, size), "policy counter")
            terminal.append(f"default:{action}@{line}")
        for (body, n, target), (loaded, hits, length) in zip(rows, after[chain], strict=True):
            require(body == loaded, "loaded rule changed")
            if chain == "OUTPUT":
                # Local replies and ICMP control packets are dropped here.
                require((hits == 0) == (length == 0) and length >= hits * 20, "OUTPUT counter")
                continue
            require((hits, length) in {(0, 0), (1, size)}, "rule counter")
            if not hits or not n:
                continue
            require(chain in reached, "unreachable chain hit")
            matched.add(n)
            if target in {"ACCEPT", "DROP", "REJECT"}:
                terminal.append(f"{target}@{n}")
            else:
                require(n in required_jumps, "unexpected jump")
    require(required_jumps <= matched, "missing unconditional jump")
    require(len(terminal) == 1, "expected exactly one terminating rule or declared policy")
    return terminal[0]


def verify(evidence):
    env = evidence["environment"]
    collector = Path(__file__).with_name("probe_kernel.py").read_text(encoding="utf-8")
    require(env["collectorSha256LF"] == digest(collector), "collector differs from evidence")
    require(all(isinstance(env[k], str) and env[k] for k in
                ("kernel", "python", "iptables", "ip6tables")), "missing tool version")
    batch = []
    for item, record in zip(plan(), evidence["records"], strict=True):
        try:
            label = result(item, record)
        except (KeyError, TypeError, IndexError, ValueError) as error:
            raise ValueError(f"{item['id']}: {error}") from error
        batch.append(dict(id=item["id"], rules=item["rules"], ipv6=":" in item["packet"]["src"],
                          probes=[item["packet"]], expect=[label]))
    return batch


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path, nargs="?", default=EVIDENCE)
    args = parser.parse_args()
    raw = args.file.read_text(encoding="utf-8")
    if args.file.resolve() == EVIDENCE.resolve():
        require(digest(raw) == "f54c27412cbd113bf454bfca74afb5e7408e5c5939c2cf79c07f67cb9a10a83e",
                "archived kernel evidence changed")
    batch = verify(json.loads(raw, object_pairs_hook=check_cases.unique))
    module = check_cases.MODULE
    check_consumer.check_dependencies(module, check_consumer.EXPERIMENTS[module.name])
    expected = [f["id"] + " " + f["expect"][0] for f in batch]
    # Keep the Windows argument string below the process command-line limit.
    for target in ("wasm", "js"):
        for i in range(0, len(batch), 12):
            require(check_cases.replay(batch[i:i+12], target) == expected[i:i+12],
                    f"{target} observations incomplete or reordered")
    print(*expected, sep="\n")
    for name, reason in SKIP.items():
        print("EXCLUDED", name, reason)
    print("PASS kernel counters vs Wasm + JS: 28/36 public queries compared, "
          "8 excluded, 1 interface control and 4 access probes checked separately")


if __name__ == "__main__":
    try:
        main()
    except (KeyError, TypeError, ValueError, OSError, subprocess.SubprocessError) as error:
        sys.exit(f"Kernel comparison failed: {error}")
