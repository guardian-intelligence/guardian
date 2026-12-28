"""Compute recurring schedules independently with the Python standard library.

Also supply calendar-zones.py in this folder. The output contains generated
times only, with UTC instants represented as epoch minutes to keep it compact.
"""
import calendar
import datetime as dt
import json
import runpy
from pathlib import Path
from zoneinfo import ZoneInfo


clocks = runpy.run_path(str(Path(__file__).with_name("calendar-zones.py")))
ZONES, offsets = clocks["ZONES"], clocks["offsets"]
DAY, MINUTE = clocks["DAY"], clocks["MINUTE"]
EPOCH = dt.datetime(1970, 1, 1)


def anchors(zone):
    # Sweep all configured intervals. Dates are relative to the first anchor
    # instead of advancing an already shortened February date into March.
    for n in range(1, 21):
        yield dt.datetime(2027, 1, 31, 23, 59), "monthly", n, 15
        yield dt.datetime(2028, 2, 29, 9, 47), "yearly", n, min(14, 71 // n + 1)
        yield dt.datetime(2027, 1, 3, 0, 1), "weekly", n, 52 if n <= 2 else 7
    yield dt.datetime(2027, 8, 30, 13, 17), "monthly", 1, 52
    # Deliberately target a skipped minute or the later occurrence at a
    # fold. The next valid repeat must not drift after either clock change.
    for day in clocks["dates"](zone):
        if not 2027 <= day.year <= 2029:
            continue
        for minute in range(3, 1440, 15):
            local = day + minute * MINUTE
            n = len(offsets(local, zone))
            if n == 1:
                continue
            yield local - 7 * DAY, "weekly", 1, 4
            if n == 2:
                yield local, "weekly", 1, 4
            break


def nth(start, freq, step):
    if freq == "weekly":
        return start + dt.timedelta(weeks=step)
    months = step if freq == "monthly" else step * 12
    year_delta, m = divmod(start.month - 1 + months, 12)
    year = start.year + year_delta
    end = calendar.monthrange(year, m + 1)[1]
    return start.replace(year=year, month=m + 1, day=min(start.day, end))


def sequence(zone, start, freq, interval, count):
    rows = []
    for i in range(count):
        local = nth(start, freq, interval * i)
        possible = offsets(local, zone)
        value = (local - EPOCH) // MINUTE - possible[0 if i else -1] if possible else None
        rows.append([local.date().isoformat(), value, len(possible)])
    return [zone.key, start.strftime("%H:%M"), freq, interval, rows]


if __name__ == "__main__":
    for name in ZONES:
        z = ZoneInfo(name)
        for args in anchors(z):
            print(json.dumps(sequence(z, *args), separators=(",", ":")))
