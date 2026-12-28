"""Create synthetic iCalendar busy periods with Python zoneinfo and calendar.

Only the standard library and tzdata are needed. No personal exports or
network access. Compare with calendar-ical.cases.mjs on the same tzdata.
"""

import calendar
import datetime as dt
import json
from zoneinfo import ZoneInfo

UTC = dt.timezone.utc
YEAR = 2027
ZONES = (
    "Africa/Cairo",
    "Africa/Casablanca",
    "America/Havana",
    "America/Los_Angeles",
    "America/New_York",
    "America/Santiago",
    "America/St_Johns",
    "Antarctica/Troll",
    "Asia/Kathmandu",
    "Australia/Adelaide",
    "Australia/Lord_Howe",
    "Europe/Berlin",
    "Europe/London",
    "Pacific/Chatham",
    "Pacific/Honolulu",
    "Pacific/Kiritimati",
    "UTC",
)


def iso(stamp):
    return stamp.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def emit(zone, name, starts, ending, *fields):
    dates = [(iso(t), iso(ending(t))) for t in starts]
    start = starts[0]
    if start.tzinfo == UTC:
        first = "DTSTART:" + start.strftime("%Y%m%dT%H%M%SZ")
    else:
        first = f"DTSTART;TZID={zone}:" + start.strftime("%Y%m%dT%H%M%S")
    print(json.dumps([str(zone), name, [first, *fields], dates], separators=(",", ":")))


def changes(zone):
    base = dt.date(YEAR, 1, 1)
    days = []
    for i in range(365):
        date = base + dt.timedelta(days=i)
        before = dt.datetime.combine(date, dt.time(12), zone) - dt.timedelta(days=1)
        if before.utcoffset() != (before + dt.timedelta(days=1)).utcoffset():
            days.append(date)
        elif (before + dt.timedelta(days=1)).utcoffset() != (before + dt.timedelta(days=2)).utcoffset():
            days.append(date)
    return days or [dt.date(YEAR, 2, 14), dt.date(YEAR, 10, 31)]


def times(zone):
    for pivot in changes(zone):
        for minutes in (0, 30, 90, 135, 165, 195, 735, 1423):
            wall = dt.datetime.combine(pivot, dt.time(0, 0, 17), zone) + dt.timedelta(minutes=minutes)
            # A literal zoned start uses the offset before a gap. Python's
            # fold=0 does the same. Durations start at the resulting instant.
            start = wall.astimezone(UTC).astimezone(zone)
            for days, seconds, text in (
                (0, 86400, "PT24H"),
                (1, 0, "P1D"),
                (1, 1819, "P1DT30M19S"),
                (7, 0, "P1W"),
            ):
                end = (start + dt.timedelta(days=days)).astimezone(UTC)
                end += dt.timedelta(seconds=seconds)
                emit(zone, f"{wall.date()}-{minutes}-{text}", [wall], lambda _: end, "DURATION:" + text)
            # Daily instances must skip a missing local clock time, without
            # consuming the count. A repeated time uses the first occurrence.
            cursor = wall - dt.timedelta(days=2)
            starts = []
            while len(starts) < 6:
                back = cursor.astimezone(UTC).astimezone(zone)
                if cursor.replace(tzinfo=None) == back.replace(tzinfo=None):
                    starts.append(cursor)
                cursor += dt.timedelta(days=1)
            emit(
                zone,
                f"{wall.date()}-{minutes}-daily",
                starts,
                lambda t: t.astimezone(UTC) + dt.timedelta(minutes=10),
                "DURATION:PT10M",
                "RRULE:FREQ=DAILY;COUNT=6",
            )


def workdays(zone):
    week = ("MO", "TU", "WE", "TH", "FR", "SA", "SU")
    for indices in ((0, 1, 2, 3, 4), (0, 2), (5, 6), (4,)):
        labels = ",".join(week[i] for i in indices)
        for positions in ((-1,), (1, -1), (-2,), (1, 3)):
            places = ",".join(map(str, positions))
            starts = []
            for month in range(1, 13):
                dates = [
                    dt.datetime(YEAR, month, day, 10, 30, tzinfo=zone)
                    for day in range(1, calendar.monthrange(YEAR, month)[1] + 1)
                    if calendar.weekday(YEAR, month, day) in indices
                ]
                starts.extend(sorted({dates[n - 1 if n > 0 else n] for n in positions}))
            recurrence = f"RRULE:FREQ=MONTHLY;BYDAY={labels};BYSETPOS={places};COUNT={len(starts)}"
            emit(zone, recurrence, starts, lambda t: t + dt.timedelta(minutes=45), "DURATION:PT45M", recurrence)


if __name__ == "__main__":
    for region in ZONES:
        times(ZoneInfo(region))
        workdays(ZoneInfo(region))
