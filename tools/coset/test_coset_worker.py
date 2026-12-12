"""Exercise the sync protocol on a temporary filesystem without SSH."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

if __package__:
    from . import coset_worker as worker
    from .coset_snapshot import pack
else:
    import coset_worker as worker
    from coset_snapshot import pack


class SyncTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.local = self.base / "local"
        self.local.mkdir()
        (self.local / "Makefile").touch()
        self.file = self.local / "Input.lean"
        self.file.write_text("v1")

    def send(self, owner="a", fresh=False):
        slot, lock = worker.acquire(self.base, 0)
        self.addCleanup(lock.close)
        output = io.StringIO()
        test = self

        class Stream(io.BytesIO):
            def readline(self):
                keep, data = [], io.BytesIO()
                cache = json.loads(output.getvalue())
                pack(test.local, data, [], cached=cache, keep=keep)
                test.reused = set(keep)
                self.write(data.getvalue())
                self.seek(0)
                return json.dumps(keep).encode()

        with lock, contextlib.redirect_stdout(output), patch.object(worker.sys, "stdin") as stdin:
            stdin.buffer = Stream()
            return worker.sync(slot, owner, fresh)

    def test_warm_edit_delete_and_fresh(self):
        root = self.send()
        self.assertFalse(self.reused)
        (root / "build").mkdir()
        (root / "build/stamp").touch()
        (root / "extra.lean").touch()
        self.send()
        self.assertEqual(self.reused, {"Input.lean", "Makefile"})
        self.assertFalse((root / "extra.lean").exists())
        self.file.write_text("v2")
        self.send()
        self.assertEqual(self.reused, {"Makefile"})
        self.assertEqual((root / "Input.lean").read_text(), "v2")
        self.assertTrue((root / "build/stamp").is_file())
        self.file.unlink()
        self.send()
        self.assertFalse((root / "build").exists())
        self.assertFalse((root / "Input.lean").exists())
        (root / ".lake").mkdir()
        self.send(fresh=True)
        self.assertFalse(self.reused)
        self.assertFalse((root / ".lake").exists())

    def test_mutation_and_different_owner(self):
        root = self.send()
        (root / "Input.lean").write_text("changed by remote job")
        self.send()
        self.assertEqual((root / "Input.lean").read_text(), "v1")
        (root / "build").mkdir()
        self.send(owner="b")
        self.assertFalse(self.reused)
        self.assertFalse((root / "build").exists())

    def test_simultaneous_jobs(self):
        a, lock = worker.acquire(self.base, 0)
        with lock:
            b, second = worker.acquire(self.base, 0)
            second.close()
            self.assertNotEqual(a, b)


if __name__ == "__main__":
    unittest.main()
