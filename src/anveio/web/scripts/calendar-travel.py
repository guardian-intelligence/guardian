"""Generate independent personal travel cases with standard library zoneinfo.

Send calendar-zones.py alongside this file. Walking the UTC timeline avoids
reusing the local day expansion or the day boundary code from the scheduler.
"""
import datetime as dt
import json
import runpy
from pathlib import Path
from zoneinfo import ZoneInfo

clocks = runpy.run_path(str(Path(__file__).with_name("calendar-zones.py")))
ZONES, DAY, MINUTE = clocks["ZONES"], clocks["DAY"], clocks["MINUTE"]
EPOCH = dt.datetime(1970, 1, 1, tzinfo=dt.timezone.utc)


def cases():
    # Every ordered home/destination pair, plus each distinct 2027-2029
    # offset transition. Vary which timezone anchors the link's day limits.
    for i, origin in enumerate(ZONES):
        home = ZoneInfo(origin)
        for j, target in enumerate(ZONES):
            dest = ZoneInfo(target)
            anchor = dt.date(2027, 1 if (i + j) % 2 else 7, 14)
            link = ZoneInfo("UTC") if j % 3 == 0 else home
            yield home, dest, link, anchor, (i + j) % 3, 9, 17, 60
        for day in clocks["dates"](home):
            if day.year not in (2027, 2028, 2029):
                continue
            offsets = {(day + h * 60 * MINUTE).replace(tzinfo=home).utcoffset()
                       for h in (-1, 0, 2, 5, 17, 24)}
            if len(offsets) < 2:
                continue
            opposite = ZoneInfo("Pacific/Kiritimati" if i % 2 else "America/Adak")
            for base, dest in ((home, opposite), (opposite, home)):
                yield base, dest, base, day.date(), 0, 0, 4, 15
                yield base, dest, ZoneInfo("UTC"), day.date(), 1, 20, 24, 15


def expected(home, dest, link, start, span, first_hour, end_hour, step):
    end = start + span * DAY
    lower = start - 2 * DAY
    upper = end + 2 * DAY
    initial = dt.datetime.combine(lower - DAY, dt.time(), tzinfo=dt.timezone.utc)
    count = (upper - lower).days + 3
    result = []
    # All selected zones have offsets on quarter hours over the tested years.
    for m in range(0, count * 1440, 15):
        t = initial + m * MINUTE
        if not lower <= t.astimezone(link).date() <= upper:
            continue
        visiting = start <= t.astimezone(dest).date() <= end
        zone = dest if visiting else home
        local = t.astimezone(zone)
        if not visiting and start <= local.date() <= end:
            continue
        if local.minute % step or not first_hour <= local.hour < end_hour:
            continue
        last = t + (step - 1) * MINUTE
        if visiting != (start <= last.astimezone(dest).date() <= end):
            continue
        finish = last.astimezone(zone)
        if finish.date() == local.date() and first_hour <= finish.hour < end_hour:
            result.append((t - EPOCH) // MINUTE)
    return [home.key, dest.key, link.key, start.isoformat(), end.isoformat(),
            lower.isoformat(), upper.isoformat(), first_hour, end_hour, step, result]


if __name__ == "__main__":
    for args in cases():
        print(json.dumps(expected(*args), separators=(",", ":")))
