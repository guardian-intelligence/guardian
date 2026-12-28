"""Synthetic calendar scenarios using an independent algorithm. Only the standard library and tzdata are needed.

Generate synthetic fixtures for calendar-scenarios.cases.mjs. The enumerator
walks the UTC timeline minute by minute and checks every real minute of the
meeting. It never reconstructs the possible instants of a wall-clock label.
"""

import datetime as dt
import json
import random
from functools import lru_cache
from zoneinfo import ZoneInfo

CASES = (
    ("America/Los_Angeles", "2027-03-14"),
    ("America/Los_Angeles", "2027-11-07"),
    ("America/New_York", "2027-03-14"),
    ("America/New_York", "2027-11-07"),
    ("America/Chicago", "2028-11-05"),
    ("America/Havana", "2026-11-01"),
    ("America/Havana", "2027-03-14"),
    ("America/Havana", "2027-11-07"),
    ("America/St_Johns", "2027-11-07"),
    ("Europe/London", "2027-03-28"),
    ("Europe/London", "2027-10-31"),
    ("Europe/Berlin", "2027-10-31"),
    ("Australia/Lord_Howe", "2027-04-04"),
    ("Australia/Lord_Howe", "2027-10-03"),
    ("Australia/Adelaide", "2027-10-03"),
    ("Africa/Cairo", "2027-04-30"),
    ("Africa/Casablanca", "2027-02-07"),
    ("America/Santiago", "2027-09-05"),
    ("Antarctica/Troll", "2027-10-31"),
    ("Asia/Kathmandu", "2028-02-29"),
    ("Asia/Kolkata", "2027-03-01"),
    ("Pacific/Chatham", "2027-04-04"),
    ("Pacific/Honolulu", "2027-05-01"),
    ("Pacific/Kiritimati", "2027-01-01"),
    ("Pacific/Apia", "2011-12-30"),
    ("UTC", "2028-02-29"),
)
OTHERS = ("Pacific/Kiritimati", "Pacific/Honolulu", "America/Adak", "UTC", "Asia/Kathmandu")
DAY = 1440
MINUTE = dt.timedelta(minutes=1)
NOW = -DAY * 3


@lru_cache(maxsize=10)
def timeline(day, name):
    tz = ZoneInfo(name)
    base = dt.datetime.fromisoformat(day).replace(tzinfo=dt.UTC)
    rows = {}
    for minute in range(-DAY, 3 * DAY + 1):
        value = (base + minute * MINUTE).astimezone(tz)
        rows[minute] = value.date().isoformat(), value.hour * 60 + value.minute
    return rows


def hours(rng, index):
    if index % 6 == 0:
        return [(0, DAY)]
    if index % 6 == 1:
        return [(0, 90), (100, 195), (450, 635)]
    if index % 6 == 2:
        return [(rng.randrange(35, 95), rng.randrange(120, 295)), (1195, DAY)]
    if index % 6 == 3:
        return [(0, 195), (203, 571), (680, 950)]
    if index % 6 == 4:
        return [(0, 600), (700, DAY)]
    return [(0, 0)]


def fixture(name, day, index, rng):
    schedule = timeline(day, name)
    link = name if index < 15 else rng.choice(OTHERS)
    visitor = rng.choice(OTHERS)
    displayed = timeline(day, visitor)
    target = timeline(day, link)
    ordinary = [(0, DAY)] if index % 3 else [(460, 700), (728, 1390)]
    override = hours(rng, index)
    length = rng.choice((1, 15, 17, 30, 45, 60, 90, 129, 240, 720, DAY))
    step = rng.choice((4, 5, 15, 27, 30, 60, 90))
    offset = 0 if index % 2 == 0 else rng.randrange(73)
    before, after = rng.choice((0, 7, 15, 60)), rng.choice((0, 10, 23, 45))
    first = index % 7 == 3
    cutoff = rng.randint(-500, 1080) if index % 4 == 2 else NOW
    other = [rng.randint(-370, 1910), rng.randint(1, 200), rng.randint(0, 60), rng.randint(0, 60)]
    reserved, size, left, right = other
    busy = []
    for _ in range(index % 4):
        start = rng.randint(-540, 2010)
        busy.append((start, start + rng.randint(1, 360)))
    blocks = [*busy, (reserved - left, reserved + size + right)]

    def free(t):
        return t > cutoff and all(
            t + length + after <= a or t - before >= b for a, b in blocks
        )

    def window(t):
        date, clock = schedule[t]
        for a, b in override if date == day else ordinary:
            if a <= clock < b:
                return (date, a, b)
        return None

    # Precompute maximal contiguous runs of real minutes in one wall window.
    # Moving the clock back can split a single opening into multiple runs.
    run = {}
    previous, until = None, 0
    for t in reversed(schedule):
        current = window(t)
        if current != previous:
            previous, until = current, t + 1
        run[t] = until - t if current else 0

    choices = []
    for t in target:
        if target[t][0] != day or not free(t) or run[t] < length:
            continue
        elapsed = schedule[t][1] - window(t)[1] - offset
        if elapsed >= 0 and elapsed % step == 0:
            choices.append(t)
    results = choices[:1] if first else choices
    if results:
        chosen = results[0]
        blocks.append((chosen - before, chosen + length + after))
        remaining = [t for t in choices if free(t)]
        blocks.pop()
    else:
        remaining = []

    # Independently enumerate an extra one-off search with guest-local
    # hours. A match must fit every real minute in the same local day.
    compare = name if index % 4 == 0 else visitor
    their = timeline(day, compare)
    start_hour, end_hour = ((0, DAY), (515, 1060), (90, 760), (870, DAY))[index % 4]
    week = index % 3 == 1
    grid = (15, 30, 60)[index % 3]
    prior = ([], [202], [30, 804])[index % 3]
    matches = []
    for t, (date, minute) in target.items():
        if date != day or minute % grid or not free(t) or run[t] < length:
            continue
        if any(abs(t - taken) < length for taken in prior):
            continue
        their_day = their[t][0]
        if week and dt.date.fromisoformat(their_day).weekday() >= 5:
            continue
        if all(
            their[m][0] == their_day and start_hour <= their[m][1] < end_hour
            for m in range(t, t + length)
        ):
            matches.append(t)
    # Equal duration intervals. Earliest finish gives the maximum number
    # of disjoint choices, regardless of the app's ordering preferences.
    available, end = 0, -DAY
    for t in matches:
        if t >= end:
            available += 1
            end = t + length
    expected_count = min(available, 3 - len(prior))

    # Probe both sides of exact buffer boundaries in the one-off editor.
    probes = {rng.randint(-500, 1800) for _ in range(9)}
    for start, end in blocks:
        for edge in [start - length - after, end + before]:
            probes.update((edge - 1, edge, edge + 1))
    if cutoff != NOW:
        probes.update((cutoff - 1, cutoff, cutoff + 1))
    checks = [[t, free(t), run[t] >= length] for t in sorted(probes) if -DAY <= t < 2 * DAY]
    return dict(
        name=name, day=day, index=index, link=link, visitor=visitor,
        ordinary=ordinary, override=override, length=length, step=step, offset=offset,
        before=before, after=after, first=first, now=NOW, notice=cutoff - NOW,
        other=other, busy=busy, picks=results, afterBooking=remaining[:1] if first else remaining,
        groups=list(dict.fromkeys(displayed[t][0] for t in results)), checks=checks,
        guest=[compare, start_hour, end_hour, week, grid, prior],
        matches=matches, count=expected_count,
    )


WEEK = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


def limits_fixture(name, date, index, rng):
    """A second reference model. Count each period directly for each candidate."""
    base = dt.datetime.fromisoformat(date).replace(tzinfo=dt.UTC)
    owner_week = rng.choice(("Sunday", "Monday"))
    link_week = rng.choice(("Sunday", "Monday"))
    if index >= 16:
        left, right = divmod(index - 16, 7)
        owner_week, link_week = WEEK[left], WEEK[right]
    host_zone, link_zone = name, rng.choice(OTHERS)
    if index % 2:
        host_zone, link_zone = link_zone, host_zone
    length = rng.choice((15, 30, 45, 60))
    periods = ("day", "week", "month", "year")
    period = periods[index % 4]
    past = []
    for t in sorted(rng.sample(range(-25 * DAY, 8 * DAY, 180), 35)):
        size = rng.choice((15, 30, 60, 90, 120))
        status = rng.choice(("accepted", "accepted", "pending", "rejected", "cancelled"))
        past.append([t, size, status, rng.choice((True, True, False))])

    def bucket(t, zone, week, key):
        local = (base + t * MINUTE).astimezone(ZoneInfo(zone)).date()
        if key == "week":
            # Use Python's ISO week to distinguish weeks across a year
            # boundary. Move each chosen start day to the ISO Monday.
            shift = (-WEEK.index(week)) % 7
            return (local + dt.timedelta(days=shift)).isocalendar()[:2]
        return {"month": (local.year, local.month), "year": local.year, "day": local}[key]

    def limit(key, multiple=1):
        typical = dict(day=2, week=4, month=10, year=14)[key]
        return {key: rng.randint(max(1, typical // 4), typical) * multiple}

    owner = limit(period) if index < 4 or index >= 12 else {}
    counts = limit(period) if 4 <= index < 8 else {}
    minutes = limit(period, 45) if 8 <= index < 12 else {}
    if index >= 12:
        counts = limit(periods[(index + 1) % 4])
        minutes = limit(periods[(index + 2) % 4], 45)
    if index >= 16:
        owner = limit("week")
        counts = limit("week")
        minutes = limit("week", 45)
    active = [r for r in past if r[2] in ("accepted", "pending")]

    def permitted(t, all_links):
        if any(at < t + length and at + size > t for at, size, _, _ in active):
            return False
        policies = [(owner, host_zone, owner_week, False, False)]
        if not all_links:
            policies += [(counts, link_zone, link_week, True, False),
                         (minutes, link_zone, link_week, True, True)]
        for limits, zone, week, own, duration in policies:
            for key, cap in limits.items():
                current = bucket(t, zone, week, key)
                used = sum(size if duration else 1 for at, size, _, same in active
                           if (same or not own) and bucket(at, zone, week, key) == current)
                if used + (length if duration else 1) > cap:
                    return False
        return True

    offered = range(-4 * DAY, 5 * DAY, 60)
    manual = [[t, permitted(t, True)] for t in offered if t % 360 == 0]
    return dict(day=date, index=index, owner=host_zone, link=link_zone, length=length,
                ownerWeek=owner_week, linkWeek=link_week, counts=counts, ownerLimits=owner,
                minutes=minutes, past=past, manual=manual,
                starts=[t for t in offered if permitted(t, False)])


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limits", action="store_true", help="Count personal and link limits")
    limits = parser.parse_args().limits
    seed = random.Random(490277)
    for pair in CASES:
        for index in range(16 if limits else 24):
            generator = limits_fixture if limits else fixture
            print(json.dumps(generator(*pair, index, seed), separators=(",", ":")))
    if limits:
        for pair in CASES:
            for index in range(16, 16 + len(WEEK) ** 2):
                print(json.dumps(limits_fixture(*pair, index, seed), separators=(",", ":")))
