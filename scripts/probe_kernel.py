"""Opt-in Linux/WSL2 measurement of the fixed public cases. Requires Python 3.12+."""

import argparse
import errno
import json
import multiprocessing
import os
import platform
import socket
import subprocess
import sys
import time
from pathlib import Path

from kernel_cases import devices, digest, plan


def run(*cmd, data=None):
    return subprocess.run(cmd, input=data, capture_output=True, text=True, check=True,
                          timeout=5).stdout


def namespace():
    return os.stat("/proc/self/ns/net").st_ino


def fresh():
    links = [dev["ifname"] for dev in json.loads(run("ip", "-j", "link"))]
    routes4 = run("ip", "-4", "route", "show", "table", "all")
    routes6 = run("ip", "-6", "route", "show", "table", "all")
    if links != ["lo"] or routes4 or routes6:
        raise ValueError("expected only loopback and no routes")
    return namespace(), dict(links=links, routes4=routes4, routes6=routes6)


def up(dev):
    run("ip", "link", "set", "dev", dev, "addrgenmode", "none")
    run("ip", "link", "set", "dev", dev, "up")


def sender(pipe, q, af):
    os.unshare(os.CLONE_NEWNET)
    pipe.send(fresh())
    if not pipe.poll(10) or pipe.recv() != "ready":
        raise ValueError("router setup failed")
    up("tx0")
    run("ip", af, "addr", "add", q["src"], "dev", "tx0", "nodad")
    run("ip", af, "route", "add", q["dst"], "dev", "tx0")
    run("ip", af, "neigh", "add", q["dst"], "lladdr", "02:00:00:00:00:01", "dev", "tx0")
    tcp = q["proto"] == "tcp"
    with socket.socket(socket.AF_INET6 if af == "-6" else socket.AF_INET,
                       socket.SOCK_STREAM if tcp else socket.SOCK_DGRAM) as sock:
        sock.bind((q["src"], q["sport"]))
        sock.setblocking(False)
        dst = (q["dst"], q["dport"])
        if tcp:
            if sock.connect_ex(dst) != errno.EINPROGRESS:
                raise ValueError("TCP SYN failed")
        elif sock.sendto(b"fwcheck", dst) != 7:
            raise ValueError("UDP send failed")
        pipe.send("sent")
        # Hold the socket open until the second counter read.
        if not pipe.poll(5) or pipe.recv() != "done":
            raise ValueError("counter read failed")


def worker(item):
    # Even a direct invocation needs a single unprivileged user mapping.
    # Create a new network namespace ourselves before any network operation.
    mapping = Path("/proc/self/uid_map").read_text().split()
    if len(mapping) != 3 or mapping[0] != "0" or int(mapping[1]) <= 0 or mapping[2] != "1":
        raise ValueError("expected unshare -Urn from an unprivileged user")
    outer = namespace()
    os.unshare(os.CLONE_NEWNET)
    router, router_state = fresh()
    q = item["packet"]
    entry, proto = q["chain"], q["proto"]
    incoming, outgoing = devices(q)
    af, ipt = ("-6", "ip6tables") if ":" in q["src"] else ("-4", "iptables")
    exits = {}

    def record(key, *cmd, data=None):
        proc = subprocess.run(cmd, input=data, capture_output=True, text=True, check=True, timeout=5)
        exits[key] = proc.returncode
        return proc.stdout

    pre = record("preRules", ipt + "-save", "-c")
    if pre:
        raise ValueError("non-empty initial namespace")

    ctx = multiprocessing.get_context("fork")
    pipe, peer = ctx.Pipe()
    child = ctx.Process(target=sender, args=(peer, q, af))
    child.start()
    peer.close()
    try:
        source, sender_state = pipe.recv()
        if len({source, router, outer}) != 3:
            raise ValueError("expected three different namespaces")
        run("ip", "link", "add", incoming, "address", "02:00:00:00:00:01",
            "type", "veth", "peer", "name", "tx0", "netns", str(child.pid))
        up(incoming)
        run("ip", af, "route", "add", q["src"], "dev", incoming)
        if outgoing:
            knob = "ipv4/ip_forward" if af == "-4" else "ipv6/conf/all/forwarding"
            (Path("/proc/sys/net") / knob).write_text("1\n")
            if outgoing != incoming:
                run("ip", "link", "add", outgoing, "type", "dummy")
                up(outgoing)
            run("ip", af, "route", "add", q["dst"], "dev", outgoing)
        else:
            run("ip", af, "addr", "add", q["dst"], "dev", incoming, "nodad")

        record("restoreTest", ipt + "-restore", "--test", data=item["rules"])
        record("restore", ipt + "-restore", data=item["rules"])
        # Count exactly this tuple at the real hook without a jump target.
        interfaces = ["-i", incoming] + (["-o", outgoing] if outgoing else [])
        run(ipt, "-I", entry, "1", *interfaces, "-s", q["src"], "-d", q["dst"],
            "-p", proto, "-m", proto, "--sport", str(q["sport"]), "--dport", str(q["dport"]))
        run(ipt, "-A", "OUTPUT", "-j", "DROP")
        before = record("before", ipt + "-save", "-c")
        pipe.send("ready")
        if pipe.recv() != "sent":
            raise ValueError("no send confirmation")
        time.sleep(0.05)
        after = record("after", ipt + "-save", "-c")
        pipe.send("done")
        child.join(5)
        if child.exitcode != 0:
            raise ValueError("sender failed")
    finally:
        if child.is_alive():
            child.terminate()
            child.join()
    return dict(id=item["id"], packet=q, rulesSha256LF=digest(item["rules"]),
                namespaces=[outer, router, source], uid=int(mapping[1]),
                router=router_state, sender=sender_state, exits=exits,
                preRules=pre, before=before, after=after)


def main():
    if sys.platform != "linux" or sys.version_info < (3, 12):
        raise SystemExit("requires Linux and Python 3.12+")
    os.environ["PATH"] = "/usr/sbin:/usr/bin:/sbin:/bin"
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--out", type=Path, help="new JSON file (never replaces existing evidence)")
    mode.add_argument("--worker", type=int, help=argparse.SUPPRESS)
    args = parser.parse_args()
    cases = plan()
    if args.worker is not None:
        print(json.dumps(worker(cases[args.worker])))
        return
    if os.getuid() == 0 or os.geteuid() == 0 or args.out.exists():
        raise SystemExit("use an unprivileged account and a new output path")
    environment = dict(kernel=platform.release(), python=platform.python_version(),
                       iptables=run("iptables", "--version").strip(),
                       ip6tables=run("ip6tables", "--version").strip(),
                       collectorSha256LF=digest(Path(__file__).read_text(encoding="utf-8")))
    records = []
    for i, case in enumerate(cases):
        proc = subprocess.run(["unshare", "-Urn", "--", sys.executable, __file__, "--worker", str(i)],
                              stdout=subprocess.PIPE, check=True, timeout=30)
        records.append(json.loads(proc.stdout))
        print("measured", case["id"], flush=True)
    evidence = dict(environment=environment, records=records)
    from check_kernel import verify
    verify(evidence)
    with args.out.open("x", encoding="utf-8", newline="\n") as out:
        json.dump(evidence, out, indent=2)
        out.write("\n")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.exit(f"{error}: {error.stderr or ''}")
