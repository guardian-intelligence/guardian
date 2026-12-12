"""Checks for the retry path without downloading any model."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import install


class Bootstrap(unittest.TestCase):
    def test_cache_recovery(self):
        with TemporaryDirectory() as tmp:
            model, weights = Path(tmp)/"model", Path(tmp)/"weights"
            weights.write_bytes(b"current")
            self.assertFalse(install.verified_cache(model, weights))
            model.write_bytes(b"truncated")
            self.assertFalse(install.verified_cache(model, weights))
            with patch.object(install.image, "read", return_value=b"other"):
                self.assertFalse(install.verified_cache(model, weights))
            with patch.object(install.image, "read", return_value=b"current"):
                self.assertTrue(install.verified_cache(model, weights))

    def test_transfer_deadline_includes_retries(self):
        with patch.object(install.subprocess, "run") as run:
            install.download(install.MODEL, Path("base"), install.image.BASE_SIZE, timeout=390)
        self.assertEqual(run.call_args.kwargs["timeout"], 390)
        self.assertTrue(run.call_args.kwargs["check"])
