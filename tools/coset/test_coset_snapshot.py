import io
from pathlib import Path
import tarfile
import tempfile
import unittest

if __package__:
    from .coset_snapshot import pack
else:
    from coset_snapshot import pack


class SnapshotTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "repo"
        self.root.mkdir()

    def put(self, name):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"abc")
        return path

    def snapshot(self, *includes):
        buf = io.BytesIO()
        counts = pack(self.root, buf, list(includes))
        buf.seek(0)
        with tarfile.open(fileobj=buf, mode="r:gz") as tar:
            names = tar.getnames()
            self.assertEqual(counts, (len(names), 3 * len(names)))
            self.assertEqual(names, sorted(set(names)))
            for item in tar:
                self.assertTrue(item.isfile())
                self.assertEqual(tar.extractfile(item).read(), b"abc")
            return {item.name: item.mode for item in tar}

    def test_default_proofs_and_inputs(self):
        keep = ["lean-toolchain", "lakefile.toml", "lake-manifest.json", "A/B.lean",
                "work/Fresh/Makefile", "work/Fresh/reference/SHA256SUMS",
                "work/Fresh/evidence/tables.json", "work/Sibling/model.json",
                "docs/math/examples/Frobenius.lean", "work/Fresh/verify.py"]
        for path in keep + [
            "docs/math/index.tsv", "docs/math/data/proof.lean", "IONIQ5/Source/car.py",
            ".git/private.json", "A/.lake/Bad.lean", "build/generated.lean", "copy.zip",
            "work/todo-release-xxx/project.lean", "A/Private.olean", "A/.env",
            ".modal.toml", "secrets.json", "client_credentials.json", "keys.pem",
            "A/__pycache__/cached.py", "tools/asset-work-context/context.json",
        ]:
            self.put(path)
        (self.root / keep[-1]).chmod(0o755)
        result = self.snapshot()
        self.assertEqual(set(result), set(keep))
        self.assertEqual(result[keep[-1]], 0o755)

    def test_opt_in_files_and_directories(self):
        for name in ["A.lean", "docs/data/in.bin", "docs/data/.private", "docs/data/secret.json"]:
            self.put(name)
        self.assertEqual(set(self.snapshot("./A.lean", "docs/data", "docs/data/in.bin")),
                         {"A.lean", "docs/data/in.bin"})

    def test_unsafe_or_missing_inputs(self):
        external = self.put("../outside/test.lean")
        (self.root / "alias").symlink_to(external.parent, target_is_directory=True)
        (self.root / "link.lean").symlink_to(external)
        self.put("token.json")
        self.assertEqual(self.snapshot(), {})
        for name in ["", ".", "../outside", str(external), "alias", "alias/test.lean",
                     "link.lean", "token.json", "missing.txt", "dir/../file"]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.snapshot(name)


if __name__ == "__main__":
    unittest.main()
