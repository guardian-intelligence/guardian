import { describe, it, expect } from "vitest";
export default function optimizedCases({ ok, call, post, event, booking, makeInvite }) {
  const day = "2027-01-04";
  const at = (time, date = day) => date + "T" + time + ":00.000Z";
  const hours = (startTime = "09:00", endTime = "11:30", timeZone = "UTC", weekday = "Monday") =>
    post("!schedules", {
      name: "Time",
      timeZone,
      availability: [{ days: [weekday], startTime, endTime }],
    });
  const link = (id, settings = {}) =>
    post("!event-types", {
      ...event,
      lengthInMinutes: 60,
      scheduleId: id,
      showOptimizedSlots: true,
      ...settings,
    });
  const options = async (e, start = day, end = day) =>
    Object.values(
      await ok("slots?format=range&eventTypeId=" + e.id + "&start=" + start + "&end=" + end),
    )
      .flat()
      .map((s) => s.start);
  const busy = (start, end) => post("!busy", { start: at(start), end: at(end) });
  describe("optimized starts", () => {
    it("reproduces the documented interruption example, rejects unlisted starts and lets a guest claim the added time", async () => {
      const h = await hours();
      await busy("10:00", "10:15");
      const e = await link(h.id, { showOptimizedSlots: false });
      expect(await options(e)).toEqual([at("09:00")]);
      expect((await call("bookings", "POST", booking(e.id, at("10:15")))).status).toBe(409);
      await ok("!event-types/" + e.id, "PATCH", { showOptimizedSlots: true });
      expect(await options(e)).toEqual([at("09:00"), at("10:15")]);
      expect((await call("bookings", "POST", booking(e.id, at("10:20")))).status).toBe(409);
      const reservation = await post("slots/reservations", {
        eventTypeId: e.id,
        slotStart: at("10:15"),
      });
      expect(await options(e)).toEqual([at("09:00")]);
      expect(
        (await post("bookings", { ...booking(e.id, at("10:15")), reservationUid: reservation.uid }))
          .start,
      ).toBe(at("10:15"));
      expect(await options(e)).toEqual([at("09:00")]);
    });
    it("rounds only when capacity survives, and keeps a guest hold after a non-overlapping change", async () => {
      const e = await link((await hours("09:05", "12:00")).id);
      expect(await options(e)).toEqual([at("10:00"), at("11:00")]);
      const b = await busy("11:59", "12:00");
      expect(await options(e)).toEqual([at("09:15"), at("10:15")]);
      const reservation = await post("slots/reservations", {
        eventTypeId: e.id,
        slotStart: at("09:15"),
      });
      await ok("!busy/" + b.id, "DELETE");
      await post("bookings", { ...booking(e.id, at("09:15")), reservationUid: reservation.uid });
      expect(await options(e)).toEqual([at("11:00")]);
    });
    it("uses holds and both buffers and honors first-only limits", async () => {
      const e = await link((await hours("09:00", "12:15")).id, {
        beforeEventBuffer: 5,
        afterEventBuffer: 5,
      });
      await makeInvite({ options: [at("10:05")], afterEventBuffer: 5 });
      expect(await options(e)).toEqual([at("09:00"), at("11:00")]);
      await ok("!event-types/" + e.id, "PATCH", { onlyShowFirstAvailableSlot: true });
      expect(await options(e)).toEqual([at("09:00")]);
      expect((await call("bookings", "POST", booking(e.id, at("11:00")))).status).toBe(409);
    });
    it("evaluates shared hours before choosing an interval, and offers both sides of a repeated hour", async () => {
      const a = await hours("09:00", "11:30");
      const b = await hours("15:00", "17:00", "Asia/Kathmandu");
      const hosts = await Promise.all(
        [a, b].map((schedule, i) =>
          post("!hosts", { name: "Person " + i, scheduleId: schedule.id }),
        ),
      );
      const e = await link(null, { mode: "collective", hostIds: hosts.map((h) => h.id) });
      expect(await options(e)).toEqual([at("09:15"), at("10:15")]);
      expect((await post("bookings", booking(e.id, at("10:15")))).hostNames).toHaveLength(2);
      const sunday = await hours("01:00", "02:00", "America/Los_Angeles", "Sunday");
      const autumn = await link(sunday.id, { slug: "in-fall", windowDays: 366 });
      const nov = "2027-11-07";
      expect(await options(autumn, nov, nov)).toEqual([at("08:00", nov), at("09:00", nov)]);
    });
    it("rounds in the link zone, respects absences and keeps seated appointments on the grid", async () => {
      const n = await hours("09:05", "12:00", "Asia/Kathmandu");
      const e = await link(n.id, { seats: { seatsPerTimeSlot: 2 } });
      expect(await options(e)).toEqual([at("04:15"), at("05:15")]);
      await post("bookings", booking(e.id, at("04:15")));
      expect(await options(e)).toEqual([at("04:15"), at("05:15")]);
      await post("!me/ooo", { start: day, end: day });
      expect(await options(e)).toEqual([]);
    });
  });
}
