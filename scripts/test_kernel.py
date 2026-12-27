"""Counter-evidence mutations only. No network, privileges or MoonBit needed."""

import copy
import json
import unittest

if __package__:
    from . import check_kernel as kernel
else:
    import check_kernel as kernel


DATA = json.loads(kernel.EVIDENCE.read_bytes(), object_pairs_hook=kernel.check_cases.unique)
ROWS = {row["id"]: row for row in DATA["records"]}
PLAN = {item["id"]: item for item in kernel.plan()}


class KernelTest(unittest.TestCase):
    def test_coverage_and_defaults(self):
        batch = kernel.verify(DATA)
        labels = {case["id"]: case["expect"][0] for case in batch}
        self.assertEqual(len(labels), 33)
        self.assertFalse(labels.keys() & kernel.SKIP.keys())
        self.assertEqual(labels["openstack-neutron/after.v4#2"], "default:ACCEPT@3")
        self.assertEqual(labels["moby/internal.v4#5+br-off"], "DROP@10")
        self.assertEqual(labels["go-iptables/counter.v4#1"], "ACCEPT@5")
        self.assertEqual([case["expect"][0] for case in batch[-4:]],
                         ["default:DROP@2", "default:DROP@2", "REJECT@3", "ACCEPT@4"])

    def test_order_and_provenance(self):
        for records in (DATA["records"][1:], DATA["records"][::-1], DATA["records"] * 2):
            with self.assertRaises(ValueError):
                kernel.verify(dict(DATA, records=records))
        with self.assertRaises(ValueError):
            kernel.verify(dict(DATA, environment=dict(DATA["environment"], collectorSha256LF="")))

    def test_namespace_and_exit_status(self):
        name = "flannel/forward6.v6#1"
        for path, value in [(("namespaces",), [10, 11, 11]), (("uid",), 0),
                            (("sender", "links"), ["lo", "wan"]), (("router", "routes6"), "default"),
                            (("packet", "sport"), 42000.0), (("preRules",), "# failed"),
                            (("after",), None), (("rulesSha256LF",), "0" * 64),
                            *[(("exits", key), False) for key in ROWS[name]["exits"]]]:
            record = copy.deepcopy(ROWS[name])
            obj = record
            for key in path[:-1]:
                obj = obj[key]
            obj[path[-1]] = value
            with self.subTest(path=path), self.assertRaises(ValueError):
                kernel.result(PLAN[name], record)

    def corrupt(self, name, old, new, key="after"):
        record = ROWS[name].copy()
        self.assertIn(old, record[key])
        record[key] = record[key].replace(old, new)
        with self.subTest(name=name, field=old), self.assertRaises(ValueError):
            kernel.result(PLAN[name], record)

    def test_required_jumps_even_without_child_hits(self):
        self.corrupt("moby/internal.v4#1", "[1:60] -A BRIDGE -j ISOLATE", "[0:0] -A BRIDGE -j ISOLATE")
        self.corrupt("flannel/forward4.v4#4", "[1:35] -A FORWARD -j OVERLAY", "[0:0] -A FORWARD -j OVERLAY")

    def test_unique_verdict_and_single_packet(self):
        name = "openstack-neutron/before.v4#1"
        for old, new in [("[1:60] -A INPUT -j ACCEPT", "[0:0] -A INPUT -j ACCEPT"),
                         (":INPUT ACCEPT [0:0]", ":INPUT ACCEPT [1:60]"),
                         ("[0:0] -A INPUT -p tcp", "[1:60] -A INPUT -p tcp"),
                         ("[1:60]", "[1:41]"), ("[1:60]", "[2:120]"),
                         ("[1:40] -A OUTPUT", "[0:777] -A OUTPUT")]:
            self.corrupt(name, old, new)
        self.corrupt("access/before.v4#2", ":INPUT DROP [1:60]", ":INPUT DROP [0:0]")

    def test_exact_tables_and_observer(self):
        for key in ("before", "after"):
            for old, new in [("-i br-on", "! -i br-on"), ("-o br-on", "-o br-off"),
                             ("--sport 42000", "--sport 42001"), ("/32", "/24"),
                             ("-A OUTPUT -j DROP", "-A OUTPUT -j ACCEPT"),
                             ("-A ISOLATE", "-A BRIDGE"), ("COMMIT", "")]:
                self.corrupt("moby/internal.v4#1", old, new, key)
        self.corrupt("access/after.v4#1", "icmp-port-unreachable", "tcp-reset", "before")


if __name__ == "__main__":
    unittest.main()
