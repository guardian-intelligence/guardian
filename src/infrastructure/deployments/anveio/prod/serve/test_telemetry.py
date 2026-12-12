"""No host sensors, network or extra packages required."""
import json
from pathlib import Path
import tempfile
import unittest

from telemetry import Telemetry


class Readings(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.now = 0
        self.t = Telemetry(self.root, lambda: self.now, lambda: self.now * 10**9)

    def write(self, path, data):
        p = self.root / path
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(str(data), encoding="ascii")

    def package(self, n, value, limit=100_000_000):
        zone = f"powercap/intel-rapl:{n}/"
        self.write(zone + "name", f"package-{n}")
        self.write(zone + "energy_uj", value)
        self.write(zone + "max_energy_range_uj", limit)

    def advance(self, seconds=5):
        self.now += seconds
        self.t.sample()
        return self.t.snapshot()

    def test_missing(self):
        self.t.sample()
        self.t.completed(17, 3)
        s = self.advance()
        self.assertEqual((s["tokens"], s["completions"]), (20, 1))
        for key in ("energy_status", "temperature_status"):
            self.assertEqual(s[key], "unavailable")
        self.assertIsNone(s["joules"])
        self.assertIsNone(s["temperature_c"])

    def test_sum_packages_ignore_subdomains_and_fan_control(self):
        self.package(0, 5_000_000)
        self.package(1, 7_000_000)
        self.package("1:0", 9_000_000)
        self.write("hwmon/hwmon0/name", "k10temp")
        self.write("hwmon/hwmon0/temp1_label", "Tctl")
        self.write("hwmon/hwmon0/temp1_input", 88_000)
        self.write("hwmon/hwmon0/temp2_label", "Tdie")
        self.write("hwmon/hwmon0/temp2_input", 44_500)
        self.t.sample()
        self.assertIsNone(self.t.snapshot()["joules"])
        self.t.completed(25, 7)
        self.package(0, 7_000_000)
        self.package(1, 8_500_000)
        s = self.advance()
        self.assertEqual((s["seconds"], s["joules"], s["temperature_c"]), (5, 3.5, 44.5))
        self.t.completed(17, 3)
        self.package(0, 9_000_000)
        self.package(1, 10_000_000)
        self.write("hwmon/hwmon0/temp2_input", 39_300)
        s = self.advance()
        self.assertEqual((s["seconds"], s["joules"], s["tokens"], s["completions"]), (10, 7, 52, 2))
        self.assertEqual((s["peak_temperature_c"], s["temperature_c"]), (44.5, 39.3))
        self.assertNotIn("package-0", json.dumps(s, allow_nan=False))

    def test_wrap_or_reset_is_ambiguous(self):
        for start, end in [(99_999_999, 2), (40_000_000, 0)]:
            self.package(0, start)
            self.t.sample()
            self.package(0, end)
            s = self.advance()
            self.assertEqual(s["samples"][-1]["energy_status"], "reset_or_wrap")
            self.assertIsNone(s["joules"])
            self.package(0, end + 500_000)
            s = self.advance()
            self.assertEqual(s["samples"][-1]["joules"], 0.5)
            self.assertIsNone(s["joules"])
            self.assertEqual(s["energy_status"], "incomplete")
            self.t = Telemetry(self.root, lambda: self.now, lambda: self.now * 10**9)

    def test_invalid_gap_and_restore(self):
        self.package(0, 4_000)
        self.t.sample()
        self.package(0, "unknown")
        self.assertEqual(self.advance()["energy_status"], "invalid")
        self.package(0, 6_000)
        self.assertEqual(self.advance()["samples"][-1]["energy_status"], "baseline")
        self.package(1, 100)
        self.assertEqual(self.advance()["samples"][-1]["energy_status"], "changed")
        self.assertEqual(self.advance()["samples"][-1]["energy_status"], "stalled")
        self.assertEqual(self.advance(17)["samples"][-1]["energy_status"], "gap")

    def test_window(self):
        self.t.sample()
        for _ in range(190):
            self.t.completed(1, 2)
            self.now += 5
            self.t.sample()
        s = self.t.snapshot()
        self.assertEqual((len(s["samples"]),s["seconds"],s["tokens"]), (180,900,540))
        self.assertEqual((s["samples"][0]["start_ms"], s["samples"][-1]["end_ms"],
                          s["captured_ms"]), (50_000, 950_000, 950_000))
        self.assertTrue(all(a["end_ms"] == b["start_ms"]
                            for a,b in zip(s["samples"], s["samples"][1:])))
        self.now += 901
        s = self.t.snapshot()
        self.assertEqual(s["samples"], [])
        self.assertEqual(s["energy_status"], "stale")
        self.assertIsNone(s["joules"])


if __name__ == "__main__":
    unittest.main()
