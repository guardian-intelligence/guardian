import { describe, it, expect } from "vitest";
export default function findCases({ ok, call, post, makeInvite, setNow, first, booking, person }) {
  const root = "!invites/suggestions?";
  const defaults = { from: "2027-01-04", lengthInMinutes: 30, timeZone: "UTC" };
  const at = (time, date = 4) =>
    "2027-01-" + String(date).padStart(2, "0") + "T" + time + ":00.000Z";
  const path = (args = {}, picks = []) => {
    const q = new URLSearchParams({ ...defaults, ...args });
    for (const pick of picks) q.append("selected", pick);
    return root + q;
  };
  const lookup = (args, picks) => ok(path(args, picks));
  describe("organizer time finder", () => {
    const week = (params = {}) =>
      "!invites/week?" + new URLSearchParams({ ...defaults, ...params });
    it("checks a whole week without exposing private content or creating holds", async () => {
      expect((await call(week().slice(1))).status).toBe(401);
      const busy = await post("!busy", {
        title: "Private lunch",
        start: at("09:45"),
        end: at("11:00"),
      });
      const held = await makeInvite({ title: "Confidential meeting", options: [at("11:00")] });
      const options = await ok(week({ afterEventBuffer: 30 }));
      expect(options).toHaveLength(336);
      const option = (t) => options.find((o) => o.start === at(t));
      expect(option("08:00")).toMatchObject({ withinHours: false, available: true });
      expect(option("09:00")).toMatchObject({
        withinHours: true,
        available: false,
        restrictions: ["BUSY"],
      });
      expect(option("11:00").restrictions).toContain("PROPOSAL");
      const text = JSON.stringify(options);
      for (const str of [busy.id, "Private lunch", held.id, "Confidential meeting"])
        expect(text).not.toContain(str);
      const editing = await ok(week({ eventTypeId: held.id }));
      expect(editing.find((o) => o.start === at("11:00")).available).toBe(true);
      expect(await ok("!invites")).toHaveLength(1);
      await makeInvite({ options: [at("08:00")] });
      for (const q of [
        { from: "2026-12-24" },
        { from: "2030-01-01" },
        { from: "2027-02-29" },
        { interval: 10 },
        { interval: 0 },
        { timeZone: "Unknown" },
      ]) {
        expect((await call(week(q))).status).toBe(422);
      }
      expect((await call(week() + "&from=2027-01-04")).status).toBe(422);
    });
    it("uses real instants when a displayed week spans a skipped or repeated local hour", async () => {
      const ny = { timeZone: "America/New_York", interval: 15 };
      const gap = await ok(week({ ...ny, from: "2027-03-14" }));
      const fold = await ok(week({ ...ny, from: "2027-11-07" }));
      expect(gap).toHaveLength(668);
      expect(fold).toHaveLength(676);
      expect(fold.map((o) => o.start)).toEqual(
        [...new Set(fold.map((o) => o.start))].sort((a, b) => a.localeCompare(b)),
      );
      for (const hour of ["05", "06"])
        expect(
          fold.some((o) => o.start === "2027-11-07T" + hour + ":30:00.000Z" && o.available),
        ).toBe(true);
      const lord = await ok(week({ timeZone: "Australia/Lord_Howe", from: "2027-04-04" }));
      expect(lord).toHaveLength(337);
    });
    it("keeps the search private, fills available spots on different days and commits nothing", async () => {
      expect((await call(path().slice(1))).status).toBe(401);
      const list = await lookup({ days: 7 });
      expect(list.starts).toHaveLength(80);
      expect(list.incomplete).toBe(false);
      expect(list.recommended).toEqual([at("09:00"), at("13:00", 5), at("16:30", 6)]);
      const follow = await lookup({ days: 3, lengthInMinutes: 70 }, [at("09:30")]);
      expect(follow.recommended).toHaveLength(2);
      expect(follow.recommended.map((t) => t.slice(8, 10))).toEqual(["05", "06"]);
      expect(follow.starts).not.toContain(at("10:30"));
      expect(follow.starts).toContain(at("11:00"));
      expect(await ok("!invites")).toHaveLength(0);
      const initial = await makeInvite({ options: list.recommended });
      const again = await lookup({ days: 7 });
      expect(again.starts).not.toContain(at("09:00"));
      expect(await lookup({ days: 7, eventTypeId: initial.id })).toEqual(list);
      await post("bookings", booking(initial.id, list.recommended[0]));
      expect((await call(path({ eventTypeId: initial.id }))).status).toBe(409);
      expect(await lookup({ days: 1 })).toMatchObject({ starts: list.starts.slice(1, 16) });
    });
    it("accounts for odd offsets, whole meetings, weekdays, notice and busy buffers", async () => {
      const comparison = { guestTimeZone: "Asia/Kathmandu", days: 1, interval: 15 };
      const result = await lookup(comparison);
      expect(result.starts.at(-1)).toBe(at("10:45"));
      expect(result.starts).toHaveLength(8);
      const manual = await lookup(comparison, [at("09:00"), at("10:10")]);
      expect(manual.recommended).toEqual([at("10:45")]);
      await post("!busy", { start: at("09:45"), end: at("10:05"), title: "Private lesson" });
      const limited = await lookup({ ...comparison, beforeEventBuffer: 10, afterEventBuffer: 5 });
      expect(limited.starts).toEqual(["09:00", "10:15", "10:30", "10:45"].map((t) => at(t)));
      expect(JSON.stringify(limited)).not.toContain("Private lesson");
      setNow(at("09:59"));
      expect((await lookup({ ...comparison, minimumBookingNotice: 31 })).starts).toEqual([
        at("10:45"),
      ]);
      const late = {
        from: "2027-01-11",
        days: 1,
        guestTimeZone: "Pacific/Honolulu",
        guestStart: "22:00",
        guestEnd: "24:00",
      };
      setNow("2027-01-01T00:00:00Z");
      expect((await lookup(late)).starts).toEqual([]);
      expect((await lookup({ ...late, guestWeekdays: false })).starts).toEqual([
        at("09:00", 11),
        at("09:30", 11),
      ]);
    });
    it("preserves repeated times and skips missing ones without rounding dates", async () => {
      await post("!schedules", {
        name: "Weekend calls",
        timeZone: "America/Los_Angeles",
        isDefault: true,
        availability: [{ days: ["Sunday"], startTime: "00:00", endTime: "05:00" }],
      });
      const spec = {
        timeZone: "America/Los_Angeles",
        guestTimeZone: "America/New_York",
        guestStart: "00:00",
        guestEnd: "10:00",
        guestWeekdays: false,
        days: 1,
      };
      expect((await lookup({ ...spec, from: "2027-03-14" })).starts).toHaveLength(8);
      const fall = await lookup({ ...spec, from: "2027-11-07" });
      expect(fall.starts).toHaveLength(12);
      expect(fall.starts).toContain("2027-11-07T08:30:00.000Z");
      expect(fall.starts).toContain("2027-11-07T09:30:00.000Z");
    });
    it("keeps provisional suggestions safe from intervening bookings and data gaps", async () => {
      const snapshot = {
        considered: 1,
        ignored: 0,
        through: "2027-01-04",
        intervals: [{ start: at("13:00"), end: at("15:00") }],
      };
      await post("!calendars/ics-feed/save", {
        name: "Work",
        timeZone: "UTC",
        snapshot,
        selected: true,
      });
      const list = await lookup({ days: 7 });
      expect(list.incomplete).toBe(true);
      expect(list.starts.every((t) => t.slice(0, 10) === "2027-01-04")).toBe(true);
      expect(list.starts).not.toContain(at("13:30"));
      const e = await makeInvite({ options: [list.recommended[0]], holdOptions: false });
      await post("bookings", { ...booking(e.id, list.recommended[0]), attendee: person });
      expect(
        (
          await call("!invites", "POST", {
            title: "Another meeting",
            options: list.recommended,
            lengthInMinutes: 30,
          })
        ).status,
      ).toBe(409);
      expect((await lookup({ days: 1 })).starts).not.toContain(list.recommended[0]);
    });
    it("rejects out-of-range dates, hours, time zones, number of choices and step sizes", async () => {
      for (const args of [
        { days: 0 },
        { days: 29 },
        { interval: 7 },
        { from: "2026-12-01" },
        { from: "2033-01-01" },
        { timeZone: "bad" },
        { guestStart: "09:00" },
        { guestTimeZone: "bad" },
        { guestTimeZone: "UTC", guestStart: "16:00", guestEnd: "09:00" },
        { guestTimeZone: "UTC", guestWeekdays: "yes" },
      ])
        expect((await call(path(args))).status).toBe(422);
      for (const picks of [
        [first, first],
        [first, at("11:00"), at("11:30")],
        [at("13:00").replace("00.000", "01.000")],
      ])
        expect((await call(path({}, picks))).status).toBe(422);
    });
  });
}
