"""Independent minute-set model of competing one-off offers. JSONL on stdout.

Uses no app code, time libraries, identifiers, files, clocks or network.
Each trace starts with two links and records the expected public choices,
private states and outcome of each attempted operation. Reproducible per seed.
"""
import json
import random
from collections import Counter
from dataclasses import dataclass


@dataclass
class Link:
    times: list[int]
    length: int
    before: int
    after: int
    notice: int
    deadline: int
    protect: bool
    review: bool
    enabled: bool = True
    picked: int = 0
    decision: str = ""

    def busy(self, minute):
        return set(range(minute - self.before, minute + self.length + self.after))

    def until(self, minute):
        return min(minute - self.notice, self.deadline)

    def state(self, now):
        if self.decision:
            return self.decision
        if self.until(max(self.times)) <= now:
            return "expired"
        return "open" if self.enabled else "paused"


def scenario(seed, counts):
    rng = random.Random(16441 + seed)
    first = rng.choice([18, 44, 86])
    grid = [first + m for m in (0, 15, 30, 45, 60, 95, 135)]
    links = [
        Link(sorted(rng.sample(grid, rng.randint(1, 3))), rng.choice([15, 25, 30, 45]),
             rng.choice([0, 5]), rng.choice([0, 10]), rng.choice([0, 10]),
             rng.choice([11, 53, 120, 240]), bool(i and seed % 3), bool((seed >> i) & 1))
        for i in range(2)
    ]
    init = [vars(link).copy() for link in links]
    now = 0
    held = {}  # visitor number -> (link, minute, expiry)
    steps = []

    def free(index, skip=-1):
        link, other = links[index], links[1-index]
        occupied = set()
        if other.decision in ("pending", "accepted"):
            occupied.update(other.busy(other.picked))
        if other.protect and other.state(now) == "open":
            for start in other.times:
                if other.until(start) > now:
                    occupied.update(other.busy(start))
        for visitor, (owner, start, expiry) in held.items():
            if visitor != skip and now < expiry:
                occupied.update(links[owner].busy(start))
        return [start for start in grid
                if link.until(start) > now and not occupied.intersection(link.busy(start))]

    def offered(index):
        link = links[index]
        if link.state(now) != "open":
            return []
        eligible = free(index)
        return [minute for minute in link.times if minute in eligible]

    def snapshot():
        return [[link.state(now), offered(i)] for i, link in enumerate(links)]

    initial = snapshot()
    for n in range(32):
        i = rng.randrange(2)
        link = links[i]
        candidates = ["tick", "book"]
        if not link.decision and link.state(now) != "expired":
            candidates += ["edit", "stale"]
            if link.enabled:
                candidates += ["pause", "hold", "hold", "hold", "book"]
                if link.protect:
                    candidates += ["unprotect"]
            else:
                candidates += ["resume"] * 5
        if link.decision == "pending" and link.picked > now:
            candidates += ["confirm", "decline"]
        if link.decision in ("pending", "accepted") and link.picked > now:
            candidates += ["cancel"] * 2
        if held:
            candidates += ["move", "move", "release", "accept", "outdated"]
        action = rng.choice(candidates)
        success, value, visitor = True, None, n
        if action in ("move", "release", "outdated", "accept"):
            visitor = rng.choice(list(held))
            i, start, expiry = held[visitor]
            link = links[i]
            success = now < expiry
            if action == "outdated":
                success = False
            if action == "accept":
                value = start
            if action == "release" and success:
                del held[visitor]
        if action in ("hold", "move", "book"):
            value = rng.choice(link.times)
            success = success and link.state(now) == "open" and value in free(i, visitor)
            if success and action != "book":
                held[visitor] = (i, value, min(now + 5, link.until(value)))
        if action in ("book", "accept") and success:
            link.picked = value
            link.decision = "pending" if link.review else "accepted"
            held = {v:h for v,h in held.items() if h[0] != i}
        if action in ("confirm", "decline", "cancel"):
            link.decision = {"confirm":"accepted", "decline":"rejected", "cancel":"cancelled"}[action]
        if action == "unprotect":
            link.protect = False
        if action == "stale":
            success = False
        if action in ("pause", "resume", "edit"):
            times = sorted(rng.sample(grid, rng.randint(1, 3))) if action == "edit" else link.times
            enabled = action == "resume" or (link.enabled and action != "pause")
            success = (all(t in free(i) for t in times) if enabled else
                       all(t in link.times or link.until(t) > now for t in times))
            value = times
            if success:
                link.enabled, link.times = enabled, times
                held = {v:h for v,h in held.items() if h[0] != i}
        if action == "tick":
            now += rng.choice([1, 2, 4, 5, 6, 10, 45])
        counts[(action, success)] += 1
        steps.append([action, i, visitor, value, now, success, snapshot()])
    return [seed, init, initial, steps]


if __name__ == "__main__":
    counts = Counter()
    for seed in range(256):
        print(json.dumps(scenario(seed, counts), separators=(",", ":")))
    assert sum(counts.values()) == 8192 and len(counts) >= 20
