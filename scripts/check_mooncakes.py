"""Package one public module and run its packaged instructions as a new caller."""

import argparse
import hashlib
import json
import re
import tempfile
import zipfile
from pathlib import Path

from check_consumer import BRIDGES, EXPERIMENTS, LIBRARY, check_dependencies, check_minimal, run


MODULES = {
    "policy": ("fwcheck_policy", "engine"),
    "vscode": ("fwcheck_vscode", "engine"),
    "minimal-consumer": ("fwcheck_consumer", "example"),
}
VERSION = "0.2.0"

# Keep the release inventory independent of both the ZIP and the checkout.
# Source-only copies have no Git index, and moon info supplies the interfaces.
COMMON = {
    "LICENSE", "MOONCAKES.md", "README.md", "main.mbt", "moon.mod", "moon.pkg", "pkg.generated.mbti",
}
CONTENTS = {
    "minimal-consumer": {
        "fixtures/https.v4", "example/moon.pkg", "example/pkg.generated.mbti",
        "example/consumer_test.mbt", "example/report.mbt", "cases/NOTICE", "cases/README.md",
        "cases/catalog.json", "cases/main.mbt", "cases/main_wbtest.mbt", "cases/moon.pkg",
        "cases/pkg.generated.mbti",
        *(f"cases/fixtures/{case}.{ext}"
          for case in ("flannel/forward4", "flannel/forward6", "go-iptables/counter", "go-iptables/pairs",
                       "kubernetes/endpoints", "kubernetes/health", "moby/internal", "moby/published",
                       "openstack-neutron/after", "openstack-neutron/before")
          for ext in ("json", "v6" if case in ("flannel/forward6", "go-iptables/pairs") else "v4")),
    },
    "policy": {
        "engine/moon.pkg", "engine/pkg.generated.mbti", "fixtures/LICENSE", "fixtures/four/before-unknown.v4",
        *(f"fixtures/{folder}{file}" for folder in ("", "access/", "four/")
          for file in ("before.v4", "after.v4", "requirements.json")),
        *(f"engine/{stem}.mbt" for stem in (
            "access", "access_wbtest", "evidence", "origins_wbtest", "project", "project_wbtest",
            "requirements", "review", "review_wbtest")),
    },
    "vscode": {
        "coordinates/coordinates.mbt", "coordinates/coordinates_wbtest.mbt", "coordinates/moon.pkg",
        "coordinates/pkg.generated.mbti", "engine/moon.pkg", "engine/pkg.generated.mbti",
        "fixtures/https.v4", "fixtures/unicode.v6",
        *(f"engine/{stem}.mbt" for stem in (
            "batch", "batch_wbtest", "evidence", "evidence_wbtest", "preview", "preview_wbtest",
            "range", "range_compact", "range_compact_wbtest", "range_matrix_wbtest", "range_point_wbtest",
            "range_replay", "range_replay_wbtest", "range_state_wbtest", "range_trace", "range_wbtest",
            "replay", "replay_wbtest", "review", "review_wbtest", "search", "search_wbtest")),
    },
}


def check_archive(module, archive):
    expected = COMMON | CONTENTS[module.name]
    entries = archive.infolist()
    names = {item.orig_filename for item in entries}
    if len(names) != len(entries):
        raise SystemExit("Duplicate package member")
    if names != expected:
        raise SystemExit(f"Wrong package members: missing {sorted(expected - names)}, extra {sorted(names - expected)}")
    for item in entries:
        if archive.read(item) != (module / item.filename).read_bytes():
            raise SystemExit(f"Changed package member: {item.filename}")


def verify(module, work, *, local_fw=None):
    """Use an empty work directory. CI always uses the registry for upstream."""
    name, package = MODULES[module.name]
    run("moon", "info", "--target", "wasm", "--target", "js", "--frozen", cwd=module)
    run("moon", "fmt", "--check", cwd=module)
    run("moon", "package", "--frozen", "--target-dir", str(work), cwd=module)
    archive = work / "publish" / f"Dieci-Faust-{name}-{VERSION}.zip"
    source = work / "library"
    with zipfile.ZipFile(archive) as z:
        check_archive(module, z)
        count = len(z.infolist())
        z.extractall(source)
    print(archive.name, count, "files", hashlib.sha256(archive.read_bytes()).hexdigest())
    readme = (source / "MOONCAKES.md").read_text(encoding="utf-8")
    imports, main = re.findall(r"^```moonbit\n(.*?)^```", readme, re.M | re.S)
    dep = f"Dieci-Faust/{name}@{VERSION}"
    if f"moon add {dep}" not in readme or f'"Dieci-Faust/{name}/{package}"' not in imports:
        raise SystemExit("Wrong installation example")
    caller = work / "caller"
    caller.mkdir()
    (caller / "moon.mod").write_text(
        f'name = "local/caller"\nversion = "0.1.0"\nimport {{ "{dep}", }}\n', encoding="utf-8")
    (caller / "moon.pkg").write_text(imports + '\npkgtype(kind: "executable")\n', encoding="utf-8")
    (caller / "main.mbt").write_text(main, encoding="utf-8")
    paths = ["library", "caller"]
    if local_fw:
        paths.append(str(local_fw))
    run("moon", "work", "init", *paths, cwd=work)
    tree = json.loads(run("moon", "tree", "--json", cwd=caller))
    expected = EXPERIMENTS[module.name].copy()
    expected.update({"local/caller": "0.1.0", "Dieci-Faust/" + name: VERSION})
    if (len(tree["modules"]) != len(expected) or
            {m["name"]: m["version"] for m in tree["modules"]} != expected):
        raise SystemExit("Unexpected package versions")
    for item in tree["modules"]:
        origin = item["source"]
        local = {"local/caller": caller, "Dieci-Faust/" + name: source, LIBRARY: local_fw}.get(item["name"])
        if local:
            if origin["kind"] != "local" or Path(origin["path"]).resolve() != local.resolve():
                raise SystemExit("Unexpected workspace source")
        elif origin["kind"] != "registry":
            raise SystemExit("Unexpected non-registry dependency")
    outputs = [run("moon", "run", ".", "--target", target, "--release", "--deny-warn", cwd=caller)
               for target in ("wasm", "js")]
    if outputs[0] != outputs[1]:
        raise SystemExit("Different Wasm and JS example output")
    result = json.loads(outputs[0])
    if module.name == "policy":
        if result != {"regressed": ["192.0.2.2/31"]}:
            raise SystemExit("Wrong regression")
    elif module.name == "vscode":
        trace, = result["traces"]
        if (trace["outcome"]["kind"] != "defaultPolicy" or
                trace["outcome"]["verdict"] != "DROP" or trace["stopSpan"]["line"] != 2):
            raise SystemExit("Wrong default policy")
    else:
        check_minimal(result)
        issue, trace = result["runs"][0]["results"]
        if (issue["locations"][0]["physicalLocation"]["region"]["startLine"] != 5 or
                trace["properties"]["stopSpan"]["line"] != 4 or
                trace["properties"]["outcome"]["verdict"] != "ACCEPT"):
            raise SystemExit("Wrong diagnostic or trace")
    print("PASS", dep, "packaged example on Wasm and JS")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("module", choices=MODULES)
    module = BRIDGES / parser.parse_args().module
    check_dependencies(module, EXPERIMENTS[module.name])
    with tempfile.TemporaryDirectory(prefix="moon-package-") as tmp:
        verify(module, Path(tmp))
