"""Replay pinned public filter examples with the published MoonBit library."""

import argparse
import hashlib
import json
import re
import subprocess
import sys
from urllib.request import urlopen

if __package__:
    from . import check_consumer
else:
    import check_consumer


MODULE = check_consumer.BRIDGES / "minimal-consumer"
CASES = MODULE / "cases"
FIXTURES = CASES / "fixtures"
FIELDS = {"src", "dst", "sport", "dport", "proto", "chain"}


def unique(items):
    obj = dict(items)
    if len(items) != len(obj):
        raise ValueError("duplicate JSON key")
    return obj


def checked_input(path, expected):
    data = path.read_bytes().replace(b"\r\n", b"\n")
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"LF digest mismatch for {path.name}")
    return data.decode("utf-8")


def register(sources, base, path, digest, last=1):
    if not re.fullmatch("[0-9a-f]{64}", digest):
        raise ValueError(f"invalid digest for {path}")
    key = base + "/" + path
    previous, lines = sources.get(key, (digest, 0))
    if previous != digest:
        raise ValueError(f"inconsistent source hashes for {path}")
    sources[key] = (digest, max(last, lines))


def load_cases():
    catalog = json.loads((CASES / "catalog.json").read_bytes(), object_pairs_hook=unique)
    sources, batch, files = {}, [], set()
    for family, project in catalog.items():
        if not (re.fullmatch("[a-z0-9-]+", family)
                and re.fullmatch(r"[\w-]+/[\w-]+", project["repo"])
                and re.fullmatch("[0-9a-f]{40}", project["commit"])
                and project["license"] == "Apache-2.0"):
            raise ValueError(f"invalid source pin for {family}")
        base = f"https://raw.githubusercontent.com/{project['repo']}/{project['commit']}"
        register(sources, base, "LICENSE", project["licenseSha256"])
        for name, case in project["cases"].items():
            label = family + "/" + name
            ref = re.fullmatch(r"([\w/-]+\.\w+)#L([1-9]\d*)-L([1-9]\d*)", case["source"])
            if (not re.fullmatch(r"[a-z0-9-]+\.v[46]", name)
                    or not ref or int(ref[2]) > int(ref[3])):
                raise ValueError(f"invalid file or source lines for {label}")
            register(sources, base, ref[1], case["sourceSha256"], int(ref[3]))
            path = FIXTURES / label
            query = path.with_suffix(".json")
            if query in files:
                raise ValueError(f"shared query file for {label}")
            files.update((path, query))
            rules = checked_input(path, case["rulesSha256LF"])
            raw = checked_input(query, case["queriesSha256LF"])
            probes = json.loads(raw, object_pairs_hook=unique)
            if not isinstance(probes, list) or not isinstance(case["expect"], list):
                raise ValueError(f"expected ordered arrays for {label}")
            for q in probes:
                if (not isinstance(q, dict) or not FIELDS <= q.keys() <= FIELDS | {"inIface", "outIface"}
                        or any(type(q[k]) is not int for k in ("sport", "dport"))
                        or any(not isinstance(q[k], str) or not q[k] for k in q.keys() - {"sport", "dport"})):
                    raise ValueError(f"invalid query fields for {label}")
            batch.append(dict(id=label, ipv6=name.endswith(".v6"), rules=rules,
                              probes=probes, expect=case["expect"]))
    actual = {p for p in FIXTURES.rglob("*") if p.is_file() and p.name not in {".DS_Store", "Thumbs.db"}}
    if files != actual:
        raise ValueError("catalog does not cover the fixture directory")
    if len(catalog) != 5 or len(batch) != 10 or sum(len(f["probes"]) for f in batch) != 36:
        raise ValueError("expected 5 projects, 10 snapshots and 36 queries")
    return batch, sources


def check_kubernetes_actions(text, batch):
    """Compare only actions in three adapted scenarios, never entry paths or spans."""
    lines = text.splitlines()
    cases = {f["id"]: f for f in batch}
    # The pinned TestTracePacket runs selected filter subchains manually.
    # Source IPs and destination IPs were replaced in the public fixtures.
    for start, name, index, chain in (
        (1520, "endpoints", 2, "EXTERNAL"),
        (1527, "health", 0, "INPUT"),
        (1534, "endpoints", 1, "SERVICE"),
    ):
        block = "\n".join(lines[start - 1:start + 6])
        output = re.search(r'output:\s+"(ACCEPT|DROP|REJECT)"', block)
        port = re.search(r"destPort:\s+(\d+)", block)
        case = cases[f"kubernetes/{name}.v4"]
        query = case["probes"][index]
        if (not output or not port or query["proto"] != "tcp" or
                query["dport"] != int(port[1]) or query["chain"] != chain or
                case["expect"][index].split("@")[0] != output[1]):
            raise ValueError(f"Kubernetes simulation mismatch at upstream line {start}")
    print("PASS three adapted Kubernetes actions vs upstream simulated assertions")


def verify_sources(sources, batch):
    # Read only public text at pinned revisions, never run third-party code.
    for url, (digest, last) in sources.items():
        with urlopen(url, timeout=30) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != digest or len(data.splitlines()) < last:
            raise ValueError(f"source or line range mismatch for {url}")
        if url.endswith("/pkg/proxy/iptables/proxier_test.go"):
            check_kubernetes_actions(data.decode("utf-8"), batch)
    print(f"PASS {len(sources)} pinned upstream files including licenses")


def replay(batch, target):
    payload = json.dumps(batch, separators=(",", ":"))
    result = subprocess.run(
        ["moon", "run", "cases", "--target", target, "--release", "--frozen",
         "--deny-warn", "--", payload], cwd=MODULE, stdout=subprocess.PIPE, timeout=120,
    )
    if result.returncode:
        raise ValueError(f"{target} replay failed")
    return result.stdout.decode("utf-8").splitlines()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", nargs="?", help="exact case name, e.g. openstack-neutron/before.v4")
    parser.add_argument("--verify-sources", action="store_true", help="also fetch pinned public texts")
    args = parser.parse_args()
    batch, sources = load_cases()
    if args.verify_sources:
        verify_sources(sources, batch)
    if args.case is not None:
        batch = [f for f in batch if f["id"] == args.case]
        if not batch:
            parser.error("unknown case, see bridges/minimal-consumer/cases/catalog.json")
    check_consumer.check_dependencies(MODULE, check_consumer.EXPERIMENTS[MODULE.name])
    expected = [f["id"] + " " + " ".join(f["expect"]) for f in batch]
    for target in ("wasm", "js"):
        if replay(batch, target) != expected:
            raise ValueError(f"{target} returned incomplete or reordered results")
    print(*expected, sep="\n")
    labels = [token for f in batch for token in f["expect"]]
    unknown = sum(token.startswith("unknown:") for token in labels)
    print(f"PASS Wasm + JS: {len(batch)} cases, {len(labels)} queries, "
          f"{len(labels) - unknown} decided, {unknown} undecided")


if __name__ == "__main__":
    try:
        main()
    except (KeyError, ValueError, TypeError, OSError, subprocess.SubprocessError) as error:
        sys.exit(f"Public case check failed: {error}")
