import { describe, it, expect } from "vitest";
export default function eventCases({
  ok,
  post,
  call,
  person,
  first,
  next,
  makeInvite,
  booking,
  advance,
  setNow,
}) {
  const config = {
    title: "Design studio",
    timeZone: "America/Los_Angeles",
    startTime: first,
    endTime: "2027-01-04T18:00:00Z",
    capacity: 1,
    waitlistEnabled: true,
  };
  const eventPath = "e/design-studio";
  const register = eventPath + "/register";
  const entry = (number, more = {}) => ({
    attendee: { ...person, name: "Person " + number, email: number + "@example.test" },
    ...more,
  });
  const receipt = (t) => ({ "x-anveio-registration": t.registration.receiptId });
  const read = (t) => ok("rsvp", "GET", undefined, receipt(t));
  async function launch(input = {}) {
    const event = await post("!events", { ...config, ...input });
    const path = "!events/" + event.id;
    await post(path + "/publish", {});
    return path;
  }
  describe("fixed events", () => {
    it("admits the right registration once with a separate door code and no management data in the response", async () => {
      const path = await launch({ kind: "series", repeat: { frequency: "weekly", count: 2 } });
      const [a, b] = (await ok(path)).sessions;
      const t = await post(register, entry(1, { sessionId: a.id }));
      const { checkInToken, receiptId, id } = t.registration;
      const scan = path + "/check-ins",
        data = { checkInToken, sessionId: a.id };
      expect(new Set([checkInToken, receiptId, id]).size).toBe(3);
      expect(JSON.stringify(await ok(eventPath))).not.toContain(checkInToken);
      expect((await call(scan.slice(1), "POST", data)).status).toBe(401);
      expect(
        (await call("rsvp", "GET", undefined, { "x-anveio-registration": checkInToken })).status,
      ).toBe(404);
      expect((await call(scan, "POST", { checkInToken: receiptId })).status).toBe(404);
      expect((await call(scan, "POST", { ...data, sessionId: b.id })).status).toBe(404);
      expect((await call(scan + "?checkInToken=" + checkInToken, "POST", {})).status).toBe(422);
      expect((await read(t)).registration.checkedInAt).toBeNull();
      const saved = await post(scan, data);
      expect(saved).toMatchObject({
        kind: "checked_in",
        status: "CONFIRMED",
        registration: { id, name: "Person 1" },
      });
      for (const hidden of [checkInToken, receiptId, t.registration.attendee.email])
        expect(JSON.stringify(saved)).not.toContain(hidden);
      advance(2);
      expect(await post(scan, data)).toMatchObject({
        kind: "already_checked_in",
        checkedInAt: saved.checkedInAt,
      });
      const manual = path + "/registrations/" + id + "/check-in";
      expect((await post(manual, {})).checkedInAt).toEqual(saved.checkedInAt);
      expect((await call("rsvp/cancel", "POST", {}, receipt(t))).status).toBe(410);
      const undo = await ok(manual, "DELETE");
      expect((await ok(manual, "DELETE")).version).toEqual(undo.version);
      await post("rsvp/cancel", {}, receipt(t));
      expect((await read(t)).registration).not.toHaveProperty("checkInToken");
      expect((await post(scan, data)).kind).toBe("not_confirmed");
    });
    it("does not give a pending or waitlisted guest a pass before approval", async () => {
      const path = await launch({ requiresApproval: true });
      const t = await post(register, entry(1));
      expect(t.registration.checkInToken).toBeUndefined();
      await post(path + "/registrations/" + t.registration.id + "/approve", {});
      const result = await read(t);
      expect(result.registration.checkInToken).toBeTruthy();
      const second = await post(register, entry(2));
      expect(second.registration.checkInToken).toBeUndefined();
      await post(path + "/cancel", {});
      expect(
        (await post(path + "/check-ins", { checkInToken: result.registration.checkInToken })).kind,
      ).toBe("not_confirmed");
    });
    it("checks reserved one-off choices on publish and releases them on pause", async () => {
      const invite = await makeInvite();
      const draft = await post("!events", config);
      const path = "!events/" + draft.id + "/publish";
      expect((await call(path, "POST", {})).status).toBe(409);
      await ok("!invites/" + invite.id, "PATCH", { enabled: false });
      await post(path, {});
    });
    it("keeps drafts private, checks both directions of conflicts, cancellation restores availability", async () => {
      const e = await post("!events", config);
      expect((await call(eventPath)).status).toBe(404);
      const path = "!events/" + e.id;
      expect(await ok("!events")).toHaveLength(1);
      const link = await makeInvite({ holdOptions: false });
      const hold = await post("slots/reservations", { eventTypeId: link.id, slotStart: first });
      expect((await call(path + "/publish", "POST", {})).status).toBe(409);
      expect((await ok(path)).state).toBe("draft");
      await ok("slots/reservations/" + hold.uid, "DELETE");
      await post(path + "/publish", {});
      expect((await ok("i/" + link.id)).options).toHaveLength(1);
      expect((await call("bookings", "POST", booking(link.id))).status).toBe(409);
      expect(await ok("upcoming/anveio")).toHaveLength(1);
      await post(register, entry(0));
      await post(path + "/cancel", { reason: "Weather" });
      expect((await ok(path + "/bookings"))[0].state).toBe("cancelled");
      expect(await ok("upcoming/anveio")).toHaveLength(0);
      expect((await call(register, "POST", entry(1))).status).toBe(410);
      await post("bookings", booking(link.id));
      const draft = await post("!events", { ...config, slug: "another" });
      expect((await call("!events/" + draft.id + "/publish", "POST", {})).status).toBe(409);
      await ok("!events/" + draft.id, "DELETE");
    });
    it("keeps active registrations, queue position and online details private", async () => {
      const path = await launch({
        guestList: "names",
        visibility: "UNLISTED",
        locations: [
          { type: "link", label: "Workshop", link: "https://conference.example.test/room" },
        ],
      });
      expect(await ok("upcoming/anveio")).toHaveLength(0);
      const a = await post(register, entry(1));
      const b = await post(register, entry(2));
      const c = await post(register, entry(3, { shareName: true }));
      expect(a.location).toContain("/room");
      expect(b.location).not.toContain("/room");
      expect(b.position).toBe(1);
      expect(c.position).toBe(2);
      const view = JSON.stringify(await ok(eventPath));
      for (const secret of [
        "@example.test",
        "Person 1",
        "/room",
        b.registration.id,
        b.registration.receiptId,
      ])
        expect(view).not.toContain(secret);
      expect(
        (await call("rsvp", "GET", undefined, { "x-anveio-registration": a.registration.id }))
          .status,
      ).toBe(404);
      expect((await call(register, "POST", entry(1))).status).toBe(409);
      await post("rsvp/cancel", {}, receipt(a));
      expect((await read(b)).registration.state).toBe("offered");
      const d = await post(register, entry(4));
      expect(d.position).toBe(2);
      advance(11);
      expect((await read(b)).registration.state).toBe("expired");
      expect((await read(c)).registration.offerUntil).toBe("2027-01-01T00:20:00.000Z");
      expect((await call("rsvp/confirm", "POST", {}, receipt(b))).status).toBe(410);
      expect((await post("rsvp/confirm", {}, receipt(c))).registration.state).toBe("confirmed");
      expect((await ok(eventPath)).sessions[0].names).toEqual(["Person 3"]);
      expect((await ok(path + "/registrations/counts")).confirmed).toBe(1);
      expect((await read(d)).position).toBe(1);
    });
    it("handles elapsed holds across a closed registration window without a background worker", async () => {
      const path = await launch({ registrationClosesAt: "2027-01-01T00:05:00Z" });
      const saved = [];
      for (let n = 0; n < 6; n++) saved.push(await post(register, entry(n)));
      advance(6);
      expect((await call(register, "POST", entry(6))).status).toBe(410);
      await post("rsvp/cancel", {}, receipt(saved[0]));
      advance(31);
      expect((await read(saved[4])).registration.offerUntil).toBe("2027-01-01T00:46:00.000Z");
      const counts = await ok(path + "/registrations/counts");
      expect(counts).toMatchObject({ cancelled: 1, offered: 1, expired: 3, waitlisted: 1 });
      await post("rsvp/cancel", {}, receipt(saved[4]));
      expect((await read(saved[5])).registration.state).toBe("offered");
      setNow(first);
      expect((await read(saved[5])).registration.state).toBe("expired");
    });
    it("supports a session series, keeps local time through DST and rejects overlaps", async () => {
      const path = await launch({
        kind: "series",
        startTime: "2027-03-07T17:00:00Z",
        endTime: "2027-03-07T18:00:00Z",
        repeat: { frequency: "weekly", count: 3 },
      });
      const rows = await ok(path + "/sessions");
      expect(rows[1].startTime).toBe("2027-03-14T16:00:00.000Z");
      const added = await post(path + "/sessions", { startTime: first, endTime: config.endTime });
      const single = path + "/sessions/" + added[0].id;
      expect((await ok(single)).startTime).toBe(first);
      expect(
        (await call(single, "PATCH", { startTime: rows[1].startTime, endTime: rows[1].endTime }))
          .status,
      ).toBe(422);
      await ok(single, "PATCH", { startTime: next, endTime: "2027-01-05T17:00:00Z" });
      await ok(single, "DELETE");
      expect((await call(register, "POST", entry(1))).status).toBe(404);
      const a = await post(register, entry(1, { sessionId: rows[0].id }));
      const b = await post(register, entry(1, { sessionId: rows[1].id }));
      await post(path + "/sessions/" + rows[1].id + "/cancel", { reason: "Closed" });
      expect((await read(a)).registration.state).toBe("confirmed");
      expect((await read(b)).registration.state).toBe("cancelled");
      expect((await ok(path + "/history")).at(-1).action).toBe("session_cancelled");
    });
    it("uses location queues, caps and registration questions", async () => {
      const path = await launch({
        capacity: 3,
        registrationFields: [{ type: "text", slug: "interest", label: "Interest", required: true }],
      });
      const locations = path + "/locations";
      const place = async (address) => post(locations, { type: "address", capacity: 1, address });
      const a = await place("A"),
        b = await place("B"),
        c = await place("C");
      await ok(locations + "/" + c.id, "DELETE");
      expect(await ok(locations)).toHaveLength(2);
      await ok(path + "/coordinates", "PATCH", { latitude: 47, longitude: -122 });
      expect((await ok(path + "/coordinates")).longitude).toBe(-122);
      expect((await call(register, "POST", entry(1, { locationId: a.id }))).status).toBe(422);
      const guest = (n, location) =>
        post(register, entry(n, { locationId: location.id, answers: { interest: "Design" } }));
      await guest(1, a);
      const second = await guest(2, b);
      const third = await guest(3, a);
      const fourth = await guest(4, b);
      await post("rsvp/cancel", {}, receipt(second));
      expect((await read(third)).registration.state).toBe("waitlisted");
      expect((await read(fourth)).registration.state).toBe("offered");
      await ok(locations + "/" + a.id, "PATCH", { capacity: 2 });
      expect((await read(third)).registration.state).toBe("offered");
      expect((await call(path, "PATCH", { capacity: 1 })).status).toBe(409);
      expect((await call(locations + "/" + b.id, "DELETE")).status).toBe(409);
    });
    it("enforces approval, bulk approval limits and check-in state", async () => {
      const path = await launch({ requiresApproval: true });
      const a = await post(register, entry(0));
      const b = await post(register, entry(1));
      const c = await post(register, entry(2));
      const route = (r) => path + "/registrations/" + r.registration.id;
      expect((await call(route(a) + "/check-in", "POST", {})).status).toBe(409);
      await post(route(a) + "/approve", {});
      expect((await post(path + "/registrations/approve-all", {})).approved).toBe(0);
      expect((await post(route(a) + "/check-in", {})).checkedInAt).toBeTruthy();
      await ok(route(a) + "/check-in", "DELETE");
      await post(route(b) + "/decline", {});
      await ok(path, "PATCH", { capacity: 2 });
      expect((await post(path + "/registrations/approve-all", {})).approved).toBe(1);
      expect((await read(c)).registration.state).toBe("confirmed");
      expect((await call(path.slice(1) + "/bookings")).status).toBe(401);
    });
  });
}
