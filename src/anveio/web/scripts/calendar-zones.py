"""Independent wall-clock reference for calendar-clock.mjs. Requires zoneinfo data."""

import datetime as dt
import json
from zoneinfo import ZoneInfo

ZONES = (
    "UTC",
    "Africa/Cairo",
    "Africa/Casablanca",
    "Africa/Johannesburg",
    "America/Adak",
    "America/Chicago",
    "America/Denver",
    "America/Havana",
    "America/Los_Angeles",
    "America/Mexico_City",
    "America/New_York",
    "America/Phoenix",
    "America/Santiago",
    "America/Sao_Paulo",
    "America/St_Johns",
    "Antarctica/Troll",
    "Asia/Kathmandu",
    "Asia/Kolkata",
    "Asia/Tokyo",
    "Australia/Adelaide",
    "Australia/Eucla",
    "Australia/Lord_Howe",
    "Australia/Sydney",
    "Europe/Berlin",
    "Europe/Dublin",
    "Europe/London",
    "Europe/Paris",
    "Pacific/Apia",
    "Pacific/Auckland",
    "Pacific/Chatham",
    "Pacific/Honolulu",
    "Pacific/Kiritimati",
)
MINUTE = dt.timedelta(minutes=1)
DAY = dt.timedelta(days=1)


def offsets(local, zone):
    # Round-tripping rejects non-existent wall times and preserves both folds.
    matches = set()
    for fold in (0, 1):
        utc = local.replace(tzinfo=zone, fold=fold).astimezone(dt.UTC)
        if utc.astimezone(zone).replace(tzinfo=None) == local:
            matches.add((local - utc.replace(tzinfo=None)) // MINUTE)
    return sorted(matches, reverse=True)


def dates(zone):
    # Cover midnight changes as well as intra-day transitions. Include ordinary
    # dates even when a zone has never observed daylight saving time.
    for year in [2011, 2012, 2018, 2019, *range(2023, 2033)]:
        day = dt.datetime(year, 1, 1)
        while day.year == year:
            withdrawn = zone.key == "America/Havana" and day.date() in {
                dt.date(2026, 11, 1), dt.date(2027, 3, 14)
            }
            if withdrawn or (day.month, day.day) in [(1, 1), (7, 1)] or len({
                t.replace(tzinfo=zone).utcoffset()
                for t in (day - MINUTE, day, day + DAY / 2, day + DAY - MINUTE, day + DAY)
            }) > 1:
                yield day
            day += DAY


def segments(day, zone):
    # Encode runs of wall minutes with the same possible offsets. This keeps
    # the generated fixture small without sampling within transition days.
    runs = []
    for i in range(1440):
        values = offsets(day + i * MINUTE, zone)
        if not runs or runs[-1][1] != values:
            runs.append([i, values])
    return runs


if __name__ == "__main__":
    for name in ZONES:
        z = ZoneInfo(name)
        for d in dates(z):
            print(json.dumps([name, d.date().isoformat(), segments(d, z)], separators=(",", ":")))
