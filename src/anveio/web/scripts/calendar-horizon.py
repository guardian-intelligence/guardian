"""Emit synthetic booking windows using Python's Gregorian calendar and IANA data."""
import datetime as dt
import json
from pathlib import Path
import runpy
from zoneinfo import ZoneInfo

ZONES = runpy.run_path(str(Path(__file__).with_name("calendar-zones.py")))["ZONES"]
DAY = dt.timedelta(days=1)
MINUTE = dt.timedelta(minutes=1)
STARTS = [
    dt.datetime(2027, 3, 7, 22, 15, tzinfo=dt.timezone.utc),
    dt.datetime(2027, 10, 25, 3, 20, tzinfo=dt.timezone.utc),
    dt.datetime(2028, 2, 26, 8, 35, tzinfo=dt.timezone.utc),
    dt.datetime(2028, 12, 23, 11, 55, tzinfo=dt.timezone.utc),
]


def minute(value):
    return int(value.timestamp()) // 60


def case(home, zone, seed):
    # Work on two to four separate weekdays at civil morning times. Examples
    # include weekends, sparse weeks, completely full days and partial blocks.
    now = STARTS[seed % 4]
    current = now.astimezone(zone).date()
    active = sorted({(seed + i * 3) % 7 for i in range(2 + seed % 3)})
    notice = seed * 83 % 4000
    only_weekdays = seed % 5 in (1, 3)
    rolling = seed % 7 not in (1, 4)
    count = 1 + seed * 3 % (8 if rolling else 26)
    mode = "businessDays" if only_weekdays else "calendarDays"
    end = current + 60 * DAY
    occupied = []
    free = {}
    for i in range(-2, 64):
        when = current + i * DAY
        if when.weekday() not in active:
            continue
        first = dt.datetime.combine(when, dt.time(9), home)
        block = (seed * 7 + i) % 11
        if block < 5:
            a = first + (30 if block == 4 else 0) * MINUTE
            b = a + (90 if block < 3 else 30) * MINUTE
            occupied.append([minute(a), minute(b)])
        for step in [0, 30, 60]:
            start = first + step * MINUTE
            if start <= now + notice * MINUTE:
                continue
            day = start.astimezone(zone).date()
            if not current <= day <= end:
                continue
            stamp = minute(start)
            if any(a < stamp + 30 and b > stamp for a, b in occupied):
                continue
            free.setdefault(day, []).append(stamp)
    # Construct an ordered list of counted days, then clip by rank.
    ordered = [current + i * DAY for i in range(61)]
    counted = [d for d in ordered if (not only_weekdays or d.weekday() < 5)
               and (not rolling or d in free)]
    last = counted[count - 1] if len(counted) >= count else end
    picks = sorted(t for d in ordered if d <= last for t in free.get(d, ()))
    denied = sorted(t for d in ordered if d > last for t in free.get(d, ()))
    return [str(home), str(zone), minute(now), current.isoformat(),
            [(i + 1) % 7 for i in active], notice, mode, rolling, count,
            occupied, picks, denied[:1]]


if __name__ == "__main__":
    for i, home in enumerate(ZONES):
        for j, link in enumerate(ZONES):
            print(json.dumps(case(ZoneInfo(home), ZoneInfo(link), i * len(ZONES) + j),
                             separators=(",", ":")))
