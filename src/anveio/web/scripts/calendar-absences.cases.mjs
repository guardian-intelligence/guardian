import { describe, it, expect } from "vitest";
import { absenceImpact, awayOn } from "../src/calendar/away";
export default function absenceCases({
  call,
  ok,
  post,
  makeInvite,
  event,
  booking,
  first,
  next,
  setNow,
}) {
  const start = "2027-01-04",
    end = "2027-01-05",
    path = "!me/ooo";
  const body = {
    start,
    end,
    reason: "Away for a private reason",
    notes: "Never include private notes",
  };
  const notice = { reason: "public_holiday", note: "Office reopens Wednesday" };
  const profile = (e) => "public/anveio/" + e.slug;
  const match = (n) => ({ "if-match": String(n) });
  const link = (settings = {}) => post("!event-types", { ...event, ...settings });
  describe("out of office notices", () => {
    it("keeps the contact and calendar panels independent of booking history and private link rules", async () => {
      const invite = await makeInvite({
        location: "Private office",
        description: "One meeting only",
        calendarInvites: { host: { mode: "custom", template: "For this link only" } },
      });
      const meeting = await post("bookings", { ...booking(invite.id), notes: "Private reply" });
      await post("!bookings/" + meeting.uid + "/note", { note: "Only for me" });
      await post(path, { ...body, start: end });
      await ok("!me", "PATCH", { bio: "Profile details" });
      for (const view of ["apps", "settings", "availability", "summary"]) {
        const p = "workspace?view=" + view;
        expect((await call(p)).status).toBe(401);
        const data = await ok("!" + p);
        expect(data.profile.name).toBe("Anveio");
        expect(data).not.toHaveProperty("events");
        expect(data).not.toHaveProperty("bookings");
        if (view === "availability") expect(data.away[0].notes).toBe(body.notes);
        if (view === "settings") expect(data.profile.bio).toBe("Profile details");
        const text = JSON.stringify(data);
        for (const secret of [
          invite.id,
          meeting.uid,
          meeting.receiptId,
          "guest@example.test",
          "Private office",
          "Private reply",
          "Only for me",
          "For this link only",
        ])
          expect(text).not.toContain(secret);
        if (view !== "availability") expect(text).not.toContain(body.notes);
        if (view !== "settings") expect(text).not.toContain("Profile details");
        if (view !== "summary")
          expect((await call("!" + p + "&edit=" + invite.id)).status).toBe(422);
      }
    });
    it("previews only affected personal bookings and times still open for notice with no side effects", async () => {
      const p = "!workspace/time-off";
      const invite = await makeInvite({ options: [first] });
      const saved = await post("bookings", { ...booking(invite.id), notes: "Guest details" });
      const option = await makeInvite({ options: [next], minimumBookingNotice: 180 });
      const other = await post("!schedules", { name: "Different hours", timeZone: "UTC" });
      const version = await ok("!workspace/revision");
      const preview = await post(p, { start, end });
      expect(preview.meetings).toEqual([
        {
          uid: saved.uid,
          title: saved.title,
          start: saved.start,
          end: saved.end,
          name: saved.attendee.name,
        },
      ]);
      expect(preview.options).toMatchObject([{ id: option.id, start: next }]);
      expect(await post(p, { start, end, scheduleId: other.id })).toMatchObject({
        meetings: [],
        options: [],
      });
      expect(await ok("!workspace/revision")).toBe(version);
      expect(await ok(path)).toEqual([]);
      expect((await call(p.slice(1), "POST", { start, end })).status).toBe(401);
      for (const input of [
        { start: end, end: start },
        body,
        { start: "2027-02-29", end },
        { start, end, notes: "Private" },
      ])
        expect((await call(p, "POST", input)).status).toBe(422);
      expect((await call(p, "POST", { start, end, scheduleId: crypto.randomUUID() })).status).toBe(
        404,
      );
      setNow("2027-01-05T13:00:00Z");
      expect(await post(p, { start, end })).toMatchObject({ meetings: [], options: [] });
    });
    it("checks the reviewed list atomically on create and edit, ignoring unrelated changes", async () => {
      const review = async () => ({
        "x-anveio-time-off-review": (await post("!workspace/time-off", { start, end })).revision,
      });
      const baseline = await review();
      const invitation = await makeInvite({ options: [first] });
      const offer = await review();
      expect((await call(path, "POST", body, baseline)).status).toBe(409);
      const b = await post("bookings", booking(invitation.id));
      expect((await call(path, "POST", body, offer)).status).toBe(409);
      expect(await ok(path)).toEqual([]);
      const booked = await review();
      await post("!bookings/" + b.uid + "/note", { note: "Only I need this" });
      expect(await review()).toEqual(booked);
      const off = await post(path, body, booked);
      await post("guest/cancel", {}, { "x-anveio-booking": b.receiptId });
      expect(
        (await call(path + "/" + off.id, "PATCH", { notice }, { ...match(1), ...booked })).status,
      ).toBe(409);
      expect((await ok(path + "/" + off.id)).version).toBe(1);
      expect(await post(path, body, booked)).toEqual(off);
      const updated = await ok(
        path + "/" + off.id,
        "PATCH",
        { notice },
        { ...match(1), ...(await review()) },
      );
      expect(updated.version).toBe(2);
    });
    it("rechecks a held time before confirmation and reopens it after a private day off is removed", async () => {
      const invite = await makeInvite();
      const held = await post("slots/reservations", { eventTypeId: invite.id, slotStart: first });
      const entry = await post(path, { start, end: start });
      const claim = { ...booking(invite.id), reservationUid: held.uid };
      expect((await call("bookings", "POST", claim)).status).toBe(409);
      expect((await ok("i/" + invite.id)).options.map((t) => t.start)).toEqual([next]);
      await ok(path + "/" + entry.id, "DELETE");
      expect((await post("bookings", claim)).start).toBe(first);
    });
    it("replays identical closures once and keeps distinct notes separate", async () => {
      const entry = await post(path, { ...body, notice });
      expect(await post(path, { ...body, notice })).toEqual(entry);
      const other = await post(path, { ...body, notice: { ...notice, note: "Also Friday" } });
      expect(other.id).not.toBe(entry.id);
      expect(await ok(path)).toHaveLength(2);
    });
    it("blocks private dates without exposing the reason, then shares only the explicit copy on reusable pages", async () => {
      const a = await link(),
        other = await post("!schedules", { name: "Second", timeZone: "UTC" });
      const alternate = await link({ title: "Other schedule", scheduleId: other.id });
      const alias = await post("!event-types/" + a.id + "/private-links", {});
      const schedule = await ok("!schedules/default");
      const invited = await makeInvite({ options: [next] });
      const affected = await post("bookings", booking(a.id, first));
      const entry = await post(path, { ...body, scheduleId: schedule.id });
      const item = path + "/" + entry.id;
      expect(await ok(profile(a))).not.toHaveProperty("absences");
      expect((await ok("i/" + invited.id)).options).toEqual([]);
      expect((await call("bookings", "POST", booking(invited.id, next))).status).toBe(409);
      expect((await call(item, "PATCH", { notice })).status).toBe(412);
      const visible = await ok(item, "PATCH", { notice }, match(1));
      expect(visible.version).toBe(2);
      const info = await ok(profile(a));
      expect(info.absences).toEqual([
        { start: "2027-01-04T00:00:00.000Z", end: "2027-01-06T00:00:00.000Z", ...notice },
      ]);
      const places = [
        await ok("public/anveio"),
        await ok("i/" + invited.id),
        await ok(profile(alternate)),
        await ok("i/" + alias.id),
      ];
      for (const other of places) expect(JSON.stringify(other)).not.toContain(notice.note);
      for (const hidden of [body.reason, body.notes, entry.id])
        expect(JSON.stringify([info, ...places])).not.toContain(hidden);
      expect((await call(item, "PATCH", { notes: "Private: continue" }, match(1))).status).toBe(
        412,
      );
      expect((await call(item, "DELETE")).status).toBe(412);
      await ok(item, "PATCH", { reason: "Private change", notes: "Still hidden" }, match(2));
      expect((await ok(profile(a))).absences).toEqual(info.absences);
      await ok(item, "PATCH", { notice: null }, match(3));
      expect((await ok(profile(a))).absences).toBeUndefined();
      expect((await call("bookings", "POST", booking(a.id, next))).status).toBe(409);
      await ok(item, "DELETE", {}, match(4));
      expect((await ok("i/" + invited.id)).options[0].start).toBe(next);
      expect((await ok("!bookings/" + affected.uid)).status).toBe("accepted");
    });
    it("projects only dates inside the link horizon and labels only full local days, including missing and repeated hours", async () => {
      setNow("2027-03-01T00:00:00Z");
      const cal = await post("!schedules", { name: "East", timeZone: "America/New_York" });
      const e = await link({ scheduleId: cal.id, from: "2027-03-14", to: "2027-03-15" });
      for (const date of ["2027-03-10", "2027-04-05"])
        await post(path, { start: date, end: date, notice });
      await post(path, { start: "2027-03-11", end: "2027-03-20", notice });
      const { absences } = await ok(profile(e));
      expect(absences).toEqual([
        { ...notice, start: "2027-03-14T05:00:00.000Z", end: "2027-03-16T04:00:00.000Z" },
      ]);
      expect(awayOn(absences, "2027-03-14", cal.timeZone)).toBeTruthy();
      expect(awayOn(absences, "2027-03-14", "UTC")).toBeUndefined();
      expect(awayOn(absences, "2027-03-15", "UTC")).toBeTruthy();
      expect(awayOn(absences, "2027-03-16", cal.timeZone)).toBeUndefined();
      setNow("2027-11-02T00:00:00Z");
      const autumn = await link({ title: "Fall", scheduleId: cal.id });
      await post(path, { start: "2027-11-07", end: "2027-11-07", notice: { reason: "travel" } });
      const fall = await ok(profile(autumn));
      expect(fall.absences).toEqual([
        {
          start: "2027-11-07T04:00:00.000Z",
          end: "2027-11-08T05:00:00.000Z",
          reason: "travel",
          note: "",
        },
      ]);
    });
    it("checks overlaps for a booking that runs past midnight, pending approvals and the remaining open options", async () => {
      const late = "2027-01-03T23:45:00.000Z";
      const e = await makeInvite({ options: [late] });
      const saved = await post("bookings", booking(e.id, late));
      const pending = await makeInvite({
        options: [first],
        confirmationPolicy: { type: "always" },
      });
      const request = await post("bookings", booking(pending.id, first));
      expect(request.status).toBe("pending");
      const offer = await makeInvite({ options: [next] });
      const state = await ok("!workspace");
      const preview = absenceImpact(state, { ...body, scheduleId: null }, Date.parse("2027-01-01"));
      expect(preview.meetings.map((b) => b.uid)).toEqual([saved.uid, request.uid]);
      expect(preview.options.map((x) => x.id)).toEqual([offer.id]);
      expect(
        absenceImpact(
          state,
          { ...body, scheduleId: crypto.randomUUID() },
          Date.parse("2027-01-01"),
        ),
      ).toEqual({ meetings: [], options: [] });
      expect(absenceImpact(state, { ...body, scheduleId: null }, Date.parse("2027-01-15"))).toEqual(
        { meetings: [], options: [] },
      );
    });
    it("does not post notes implicitly or accept unrecognized public content", async () => {
      for (const invalid of [
        { reason: "medical" },
        { ...notice, note: "a".repeat(281) },
        { ...notice, reason: undefined },
        { ...notice, private: true },
      ]) {
        expect((await call(path, "POST", { ...body, notice: invalid })).status).toBe(422);
      }
      expect((await call(path.slice(1), "POST", { ...body, notice })).status).toBe(401);
      expect(await ok(path)).toEqual([]);
    });
  });
}
