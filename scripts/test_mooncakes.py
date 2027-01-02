"""Check the public ZIP inventories without a Git index, registry or build cache."""

import io
import shutil
import tempfile
import unittest
import warnings
import zipfile
from pathlib import Path

from check_consumer import BRIDGES, EXPERIMENTS, LIBRARY
from check_mooncakes import MODULES, VERSION, check_archive


def check_members(module, files):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as archive:
        for name, content in files:
            archive.writestr(name, content)
    with zipfile.ZipFile(data) as archive:
        check_archive(module, archive)


class PackageTest(unittest.TestCase):
    def test_install_commands_match_public_modules(self):
        overview = (BRIDGES.parent / "README.md").read_text(encoding="utf-8")
        for folder, (name, package) in MODULES.items():
            with self.subTest(module=folder):
                module = BRIDGES / folder
                manifest = (module / "moon.mod").read_text(encoding="utf-8").splitlines()
                guide = (module / "MOONCAKES.md").read_text(encoding="utf-8")
                self.assertIn(f'name = "Dieci-Faust/{name}"', manifest)
                self.assertIn(f'version = "{VERSION}"', manifest)
                self.assertIn('readme = "MOONCAKES.md"', manifest)
                upstream = f"{LIBRARY}@{EXPERIMENTS[folder][LIBRARY]}"
                self.assertIn(f'"{upstream}",', map(str.strip, manifest))
                self.assertIn(upstream, guide)
                command = f"moon add Dieci-Faust/{name}@{VERSION}"
                self.assertEqual([s for s in guide.splitlines() if s.startswith("moon add ")], [command])
                self.assertIn(f"`{command}`", overview)
                self.assertIn(f'"Dieci-Faust/{name}/{package}"', guide)

    def test_complete_sources_and_each_omission(self):
        with tempfile.TemporaryDirectory() as temp:
            for name, count in (("minimal-consumer", 39), ("policy", 29), ("vscode", 37)):
                module = Path(temp) / name
                shutil.copytree(BRIDGES / name, module, ignore=shutil.ignore_patterns(
                    ".*", "_build", "target", "*.generated.mbt", "pkg.generated.mbti", "*.sarif"))
                # Stand in for moon info, independently of the verifier's inventory.
                for package in module.rglob("moon.pkg"):
                    package.with_name("pkg.generated.mbti").write_bytes(b"generated interface")
                files = {p.relative_to(module).as_posix(): p.read_bytes()
                         for p in module.rglob("*") if p.is_file()}
                self.assertEqual(len(files), count)
                check_members(module, files.items())
                for omitted in files:
                    with self.subTest(module=name, omitted=omitted), self.assertRaisesRegex(SystemExit, "missing"):
                        check_members(module, ((n, b) for n, b in files.items() if n != omitted))
                # Even a matching additional file on disk cannot extend the release.
                (module / "extra.mbt").write_bytes(b"extra")
                with self.assertRaisesRegex(SystemExit, "extra.mbt"):
                    check_members(module, [*files.items(), ("extra.mbt", b"extra")])
                with warnings.catch_warnings(), self.assertRaisesRegex(SystemExit, "Duplicate"):
                    warnings.filterwarnings("ignore", message="Duplicate name:")
                    check_members(module, [*files.items(), ("moon.mod", files["moon.mod"])])
                with self.assertRaisesRegex(SystemExit, "Changed"):
                    check_members(module, {**files, "moon.mod": files["moon.mod"] + b"\n"}.items())


if __name__ == "__main__":
    unittest.main()
