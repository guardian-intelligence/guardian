import { describe, it, expect } from "vitest";
export default function sequenceCases({ call, ok, post, event, person, first }) {
  const question = {
    type: "textarea",
    slug: "topic",
    label: "What should we cover?",
    required: true,
  };
  const portfolio = { type: "textarea", slug: "portfolio", label: "Portfolio", required: true };
  const time = (stamp) => "2027-01-04T" + stamp + ":00.000Z";
  const key = { "idempotency-key": "visit-once" };
  const data = {
    start: time("09:00"),
    attendee: person,
    bookingFieldsResponses: { topic: "Design", portfolio: "Proof" },
  };
  async function setup() {
    const scheduleId = (await ok("!schedules/default")).id;
    const host = (name) => post("!hosts", { name, scheduleId });
    const a = await host("Tara"),
      b = await host("Greta"),
      c = await host("Alec");
    const team = await post("!organizations/local/teams", {
      name: "Interviews",
      hostIds: [a.id, b.id, c.id],
    });
    const root = "!organizations/local/teams/" + team.id + "/event-type-sequences";
    const links = "!teams/" + team.id + "/event-types";
    const x = await post(links, {
      ...event,
      title: "Screening",
      slug: "screening",
      schedulingType: "roundRobin",
      hosts: [{ userId: a.id }, { userId: b.id }],
      afterEventBuffer: 10,
      bookingFields: [question],
    });
    const y = await post(links, {
      ...event,
      title: "Panel",
      slug: "panel",
      schedulingType: "collective",
      hosts: [{ userId: a.id }, { userId: c.id }],
      confirmationPolicy: { type: "always" },
      bookingFields: [question, portfolio],
    });
    const input = {
      title: "Studio interview",
      slug: "studio-interview",
      description: "Two conversations",
      segments: [{ eventTypeId: x.id }, { eventTypeId: y.id }],
    };
    const seq = await post(root, input);
    const base = "event-type-sequences/" + seq.uid;
    const slots = base + "/slots?start=2027-01-04&end=2027-01-04";
    const path = root + "/" + seq.uid;
    const book = base + "/bookings";
    return { a, b, c, x, y, team, root, links, seq, input, base, book, path, slots };
  }
  describe("back-to-back sequences", () => {
    it("collects phone and email once and sends each segment only what its form requests", async () => {
      const { links, x, book, base } = await setup();
      await ok(links + "/" + x.id, "PATCH", {
        systemFields: [
          { field: "email", hidden: true, required: false },
          { field: "attendeePhoneNumber", hidden: false, required: true },
          { field: "notes", hidden: true },
        ],
      });
      const page = await ok(base);
      expect(page.systemFields.filter((f) => f.required).map((f) => f.slug)).toEqual(
        expect.arrayContaining(["attendeePhoneNumber", "email"]),
      );
      expect((await call(book, "POST", data)).status).toBe(422);
      await post(book, {
        ...data,
        notes: "Only panel",
        attendee: { ...person, phoneNumber: "+12025550104" },
      });
      const records = (await ok("!workspace")).bookings;
      expect(records).toHaveLength(2);
      const screening = records.find((b) => b.eventTypeId === x.id),
        panel = records.find((b) => b !== screening);
      expect(screening.attendee).toMatchObject({ email: "", phoneNumber: "+12025550104" });
      expect(screening.notes).toBe("");
      expect(panel.attendee.email).toBe(person.email.toLowerCase());
      expect(panel.attendee.phoneNumber).toBeUndefined();
      expect(panel.notes).toBe("Only panel");
    });
    it("refreshes the sequence catalog as team links change, checks fixed hosts and hides invalid public pages", async () => {
      const { seq, input, root, team, links, base, path, x, y, slots } = await setup();
      expect(seq.bookingUrl).toBe("http://127.0.0.1:4268/calendar/p/interviews/studio-interview");
      expect(seq.totalLengthMinutes).toBe(60);
      expect(seq.segments[1].fixedHosts.map((h) => h.name)).toEqual(["Tara", "Alec"]);
      const page = await ok(base);
      expect(page.bookingFields.map((f) => f.slug)).toEqual(["topic", "portfolio"]);
      expect(page.segments[0].fixedHosts).toEqual([]);
      expect(page.segments[1].requiresConfirmation).toBe(true);
      expect(page.segments[1]).not.toHaveProperty("eventTypeId");
      expect(await ok("public/interviews/studio-interview")).toEqual(page);
      expect((await ok("public/interviews")).sequences).toHaveLength(1);
      expect((await call(root.slice(1))).status).toBe(401);
      expect((await call(root, "POST", { ...input, slug: "panel" })).status).toBe(409);
      expect((await call(links + "/" + x.id, "PATCH", { slug: seq.slug })).status).toBe(409);
      expect(
        (await call(path, "PATCH", { segments: [{ eventTypeId: y.id }, { eventTypeId: y.id }] }))
          .status,
      ).toBe(422);
      expect((await call(path, "PATCH", { segments: [{ eventTypeId: x.id }] })).status).toBe(422);
      const repeat = await post(root, {
        ...input,
        slug: "repeat",
        segments: [{ eventTypeId: x.id }, { eventTypeId: x.id }],
      });
      const firstPage = await ok(root + "?take=1");
      expect(firstPage.sequences).toHaveLength(1);
      expect((await ok(root + "?take=1&cursor=" + firstPage.nextCursor)).sequences[0].uid).not.toBe(
        firstPage.sequences[0].uid,
      );
      await ok(root + "/" + repeat.uid, "DELETE");
      const before = await ok(path, "PATCH", { title: "Product interview" });
      expect(before.version).toBe(2);
      expect((await call(path, "PATCH", { title: "Old" }, { "if-match": "1" })).status).toBe(412);
      await ok(links + "/" + y.id, "PATCH", {
        bookingFields: [{ ...question, label: "New question" }],
      });
      expect((await ok(path)).segments[1].invalidReason).toBe("question_conflict");
      expect((await call(base)).status).toBe(404);
      expect(await ok(slots)).toEqual({});
      expect((await ok("public/interviews")).sequences).toHaveLength(0);
      await ok(links + "/" + y.id, "PATCH", { hidden: true, bookingFields: [question] });
      expect((await ok(base)).title).toBe("Product interview");
      expect((await ok("public/interviews")).sequences).toHaveLength(0);
      await ok(links + "/" + x.id, "DELETE");
      expect((await ok(path)).segments[0].invalidReason).toBe("not_found");
      expect((await call("!teams/" + team.id, "DELETE")).status).toBe(409);
      await ok(path, "DELETE");
    });
    it("backtracks over a buffer, projects whole-block slots across zones and excludes an over-limit segment", async () => {
      const { seq, path, slots, book, a, b, team } = await setup();
      const day = (await ok(slots + "&format=range"))["2027-01-04"];
      expect(day).toHaveLength(15);
      expect(day[0]).toEqual({ start: time("09:00"), end: time("10:00") });
      expect(day.at(-1).start).toBe(first);
      const late = await ok(slots + "&timeZone=Asia/Tokyo&format=days");
      expect(late).toEqual(["2027-01-04", "2027-01-05"]);
      const busy = await post("!teams/" + team.id + "/users/" + b.id + "/ooo", {
        start: time("09:00"),
        end: time("09:30"),
      });
      expect((await ok(slots))["2027-01-04"][0].start).toBe(time("09:30"));
      const err = await call(book, "POST", data);
      expect(err.status).toBe(409);
      const error = (await err.json()).error;
      expect(error.details.position).toBe(1);
      expect(JSON.stringify(error)).not.toContain(a.name);
      await ok("!teams/" + team.id + "/users/" + b.id + "/ooo/" + busy.id, "DELETE");
      await ok("!teams/" + team.id, "PATCH", { bookingLimits: { day: 1 } });
      expect(await ok(slots)).toEqual({});
      expect((await call(book, "POST", data)).status).toBe(409);
      expect((await ok(path)).uid).toBe(seq.uid);
      expect(await ok("!bookings")).toHaveLength(0);
    });
    it("rolls back a later refusal, separates answers, reports partial approval and replays current state without disclosing the private management link", async () => {
      const { book, path, base, x } = await setup();
      await post("!webhooks", {
        subscriberUrl: "https://preview.example.test/hook",
        active: true,
        triggers: ["BOOKING_CREATED", "BOOKING_REQUESTED", "SEQUENCE_BOOKING_CREATED"],
      });
      const stale = (await ok(base)).revision;
      await ok("!event-types/" + x.id, "PATCH", { description: "Updated" });
      expect((await call(book, "POST", data, { "if-match": stale })).status).toBe(412);
      const refused = await call(
        book,
        "POST",
        { ...data, bookingFieldsResponses: { topic: "X" } },
        key,
      );
      expect(refused.status).toBe(422);
      expect((await refused.json()).error.details.position).toBe(1);
      expect(await ok("!bookings")).toHaveLength(0);
      expect(await ok("!outbox")).toHaveLength(0);
      const accepted = await call(book, "POST", data, key);
      expect(accepted.status).toBe(201);
      const { data: loop } = await accepted.json();
      expect(loop.segments.map((x) => x.status)).toEqual(["accepted", "pending"]);
      expect(loop.segments[0].hosts[0].name).toBe("Greta");
      const meetings = await ok("!bookings");
      expect(meetings).toHaveLength(2);
      expect(meetings.find((b) => b.eventTypeId === x.id).bookingFieldsResponses).toEqual({
        topic: "Design",
      });
      const rows = await ok("!outbox");
      expect(rows).toHaveLength(3);
      const payload = JSON.parse(
        rows.find((h) => h.trigger === "SEQUENCE_BOOKING_CREATED").content,
      ).payload;
      expect(payload.segments).toHaveLength(2);
      expect(payload.uid).toBe(loop.uid);
      expect(JSON.stringify(rows)).not.toContain("receiptId");
      expect(JSON.stringify(rows)).not.toContain(loop.receiptId);
      expect(
        JSON.parse(rows.find((h) => h.trigger === "BOOKING_REQUESTED").content).payload
          .sequenceBooking.position,
      ).toBe(1);
      await post("!bookings/" + loop.segments[1].bookingUid + "/confirm", {});
      const replay = await post(
        book,
        {
          ...data,
          attendee: { ...person, email: "guest@example.test" },
          bookingFieldsResponses: { portfolio: " Proof ", topic: "Design" },
        },
        key,
      );
      expect(replay.uid).toBe(loop.uid);
      expect(replay.segments[1].status).toBe("accepted");
      expect(await ok("!bookings")).toHaveLength(2);
      expect((await call(book, "POST", { ...data, start: first }, key)).status).toBe(422);
      await ok(path, "DELETE");
      expect((await call(book, "POST", data, key)).status).toBe(404);
      const receipt = await ok("sequence-booking", "GET", undefined, {
        "x-anveio-sequence": loop.receiptId,
      });
      expect(receipt.canMove).toBe(false);
      expect(receipt.canCancel).toBe(true);
    });

    it("keeps the group receipt separate from segment data, moves across the previous block, then cancels atomically", async () => {
      const { book, slots, links, y } = await setup();
      const loop = await post(book, data);
      const headers = { "x-anveio-sequence": loop.receiptId };
      const self = slots + "&sequenceBookingUidToReschedule=" + loop.uid;
      expect((await call(self)).status).toBe(404);
      expect(
        (await call("sequence-booking", "GET", undefined, { "x-anveio-sequence": loop.uid }))
          .status,
      ).toBe(404);
      const options = await ok(self, "GET", undefined, headers);
      expect(options["2027-01-04"][0].start).toBe(data.start);
      const moved = await post(
        "sequence-booking/reschedule",
        { start: time("09:30") },
        { ...headers, "if-match": loop.revision },
      );
      expect(moved.segments[1].start).toBe(time("10:00"));
      expect(moved.segments[0].receiptId).toBe(loop.segments[0].receiptId);
      expect(
        (
          await call(
            "sequence-booking/cancel",
            "POST",
            {},
            { ...headers, "if-match": loop.revision },
          )
        ).status,
      ).toBe(412);
      await ok(links + "/" + y.id, "PATCH", { disableCancelling: true });
      expect((await call("sequence-booking/cancel", "POST", {}, headers)).status).toBe(409);
      expect((await ok("!bookings")).every((b) => b.status !== "cancelled")).toBe(true);
      await ok(links + "/" + y.id, "PATCH", { disableCancelling: false });
      const closed = await post(
        "sequence-booking/cancel",
        { cancellationReason: "All done" },
        headers,
      );
      expect(closed.segments.every((b) => b.status === "cancelled")).toBe(true);
      expect(closed.canMove).toBe(false);
    });
  });
}
