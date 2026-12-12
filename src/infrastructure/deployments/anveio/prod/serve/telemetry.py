"""Single event-loop sampler. Host CPU counters and local completion counts have different scopes."""
from collections import deque
from pathlib import Path
from time import monotonic, time_ns


def _read(path):
    return path.read_text(encoding="ascii").strip()


def _energy(root):
    """One RAPL interface only. Ignore child zones and duplicate MMIO counters."""
    values = {}
    try:
        for zone in (root / "powercap").glob("intel-rapl:[0-9]*"):
            if zone.name.count(":") != 1:
                continue
            name = _read(zone / "name")
            if not name.startswith("package-"):
                continue
            value = int(_read(zone / "energy_uj"))
            limit = int(_read(zone / "max_energy_range_uj"))
            if not 0 <= value <= limit or limit <= 0 or name in values:
                return {}, "invalid"
            values[name] = (value, limit)
    except OSError:
        return {}, "unavailable"
    except ValueError:
        return {}, "invalid"
    return (values, "ok") if values else ({}, "unavailable")


def _temperature(root):
    # Tctl can be a nonphysical fan-control signal. Only use physical CPU sensors.
    hottest = None
    try:
        for chip in (root / "hwmon").glob("hwmon*"):
            driver = _read(chip / "name")
            if driver not in ("coretemp", "k10temp"):
                continue
            for label in chip.glob("temp*_label"):
                name = _read(label)
                if not (name.startswith("Package id ") or name == "Tdie" or name.startswith("Tccd")):
                    continue
                stem = label.name.removesuffix("_label")
                value = int(_read(chip / (stem + "_input")))
                if not -40_000 <= value <= 150_000:
                    return None, "invalid"
                hottest = value if hottest is None else max(hottest, value)
    except OSError:
        return None, "unavailable"
    except ValueError:
        return None, "invalid"
    return (hottest / 1000, "ok") if hottest is not None else (None, "unavailable")


def _delta(before, after, dt):
    if not before:
        return None, "baseline"
    if dt > 15:
        return None, "gap"
    if before.keys() != after.keys() or any(before[k][1] != v[1] for k, v in after.items()):
        return None, "changed"
    changes = [v[0] - before[k][0] for k, v in after.items()]
    # A reset and a modulus crossing can produce exactly the same two observations.
    if min(changes) < 0:
        return None, "reset_or_wrap"
    if min(changes) == 0:
        return None, "stalled"
    return sum(changes) / 1_000_000, "ok"


class Telemetry:
    """Call sample once at startup and every five seconds. Only closed intervals are published."""

    def __init__(self, root=Path("/sys/class"), clock=monotonic, wall_ns=time_ns):
        self.root, self.clock = root, clock
        self.wall_ns, self.last_ms = wall_ns, None
        self.rows = deque(maxlen=180)
        self.previous, self.last = {}, None
        self.energy_status = self.temperature_status = "unsampled"
        self.temperature = None
        self.count = self.prompt = self.generated = 0

    def completed(self, prompt: int, generated: int):
        self.count += 1
        self.prompt += prompt
        self.generated += generated

    def _trim(self, now):
        while self.rows and self.rows[0][0] < now - 900:
            self.rows.popleft()

    def sample(self):
        now = self.clock()
        if self.last is not None and now <= self.last:
            return
        self._trim(now)
        wall_ms = self.wall_ns() // 1_000_000
        values, status = _energy(self.root)
        self.temperature, self.temperature_status = _temperature(self.root)
        dt = now - self.last if self.last is not None else 0
        joules, self.energy_status = _delta(self.previous, values, dt) if values else (None, status)
        if 0 < dt <= 900:
            self.rows.append((self.last, dict(
                start_ms=self.last_ms, end_ms=wall_ms,
                seconds=round(dt, 6), completions=self.count, prompt_tokens=self.prompt,
                generated_tokens=self.generated, tokens=self.prompt + self.generated,
                joules=joules, energy_status=self.energy_status,
                temperature_c=self.temperature, temperature_status=self.temperature_status,
            )))
        self.count = self.prompt = self.generated = 0
        self.last, self.last_ms, self.previous = now, wall_ms, values

    def snapshot(self):
        now = self.clock()
        self._trim(now)
        samples = [r.copy() for _, r in self.rows]
        states = {s["energy_status"] for s in samples}
        status = next(iter(states), self.energy_status) if len(states) <= 1 else "incomplete"
        stale = self.last is not None and now - self.last > 15
        if stale:
            status = "stale"
        totals = {k: sum(s[k] for s in samples) for k in (
            "completions", "prompt_tokens", "generated_tokens", "tokens")}
        return dict(
            captured_ms=self.wall_ns() // 1_000_000,
            scope="Shared visible host CPU packages and sensors. Counts are local completed responses.",
            seconds=round(sum(s["seconds"] for s in samples), 6), **totals,
            energy_status=status,
            joules=round(sum(s["joules"] for s in samples), 6) if samples and status == "ok" else None,
            temperature_c=None if stale else self.temperature,
            temperature_status="stale" if stale else self.temperature_status,
            peak_temperature_c=max((s["temperature_c"] for s in samples
                                    if s["temperature_c"] is not None), default=None),
            samples=samples,
        )
