import { describe, it, expect } from "vitest";

export default function routingCases({
  ok,
  post,
  call,
  first,
  next,
  event,
  booking,
  advance,
  makeInvite,
}) {
  const fields = [
    { slug: "size", label: "Employees", type: "number", required: true },
    { slug: "work-email", label: "Work email", type: "email" },
  ];
  const answers = { size: "103", "work-email": "work@example.test" };
  const rule = (action) => ({
    name: "Large business",
    conditions: [{ field: "size", operator: "greater", values: ["100"] }],
    action,
  });
  const setup = (eventTypeId, hostIds = []) => ({
    name: "Talk to the team",
    slug: "talk-to-us",
    fields,
    enabled: true,
    routes: [rule({ type: "eventTypeRedirectUrl", eventTypeId, hostIds })],
    fallback: { type: "customPageMessage", value: "Contact support." },
  });
  const range = "?start=2027-01-04&end=2027-01-04&format=range";
  const path = "r/talk-to-us";
  const submit = (data = answers) => post(path, { version: 1, answers: data });
  const report = (what, q = {}) =>
    post("!insights/routings/" + what, {
      scope: "user",
      startDate: "2027-01-01",
      endDate: "2027-01-31",
      ...q,
    });
  describe("Routing forms, assignment and reports", () => {
    it("does not persist calculations, evaluates rules in order and keeps rules, other destinations and answers private", async () => {
      const e = await post("!event-types", event);
      const form = setup(e.id);
      form.routes.push({
        ...rule({ type: "externalRedirectUrl", value: "https://example.test/help" }),
        name: "Second rule",
      });
      const preview = await post("!routing-forms/preview" + range, { form, answers });
      expect(preview.matched).toBe("Large business");
      expect(preview.checks).toHaveLength(1);
      expect(await ok("!routing-forms")).toEqual([]);
      const f = await post("!routing-forms", form);
      const ref = "!routing-forms/" + f.id;
      expect((await call(ref.slice(1))).status).toBe(401);
      const pub = await ok(path);
      expect(pub.fields).toHaveLength(2);
      expect(pub).not.toHaveProperty("routes");
      expect(JSON.stringify(pub)).not.toContain(e.id);
      expect((await call(path, "POST", { version: 1, answers: {} })).status).toBe(422);
      const calc = await post(ref + "/calculate-slots" + range, answers);
      expect(calc.slots["2027-01-04"]).toContainEqual({
        start: first,
        end: "2027-01-04T16:30:00.000Z",
      });
      expect(await ok(ref + "/responses")).toEqual([]);
      const result = await submit();
      expect(result.info.id).toBe(e.id);
      expect(JSON.stringify(result)).not.toMatch(
        /work@example|Large business|example.test\/help|support/,
      );
      expect((await ok(ref + "/responses"))[0].answers.size).toBe(103);
      expect((await call(ref, "DELETE")).status).toBe(409);
      expect((await call("!event-types/" + e.id, "DELETE")).status).toBe(409);
      await ok(ref, "PATCH", { enabled: false }, { "if-match": "1" });
      expect((await call(path)).status).toBe(404);
      expect((await call(ref, "PATCH", { name: "old" }, { "if-match": "1" })).status).toBe(412);
      expect(await ok(ref + "/history")).toHaveLength(2);
    });
    it("pins host eligibility in slots, reservations, confirmation, duplicate requests and rescheduling", async () => {
      const scheduleId = (await ok("!schedules/default")).id;
      const a = await post("!hosts", { name: "Host A", scheduleId });
      const b = await post("!hosts", { name: "Host B", scheduleId });
      const e = await post("!event-types", { ...event, mode: "roundRobin", hostIds: [a.id, b.id] });
      const other = await post("!event-types", { ...event, slug: "other" });
      const form = await post("!routing-forms", setup(e.id, [b.id]));
      const endpoint = "!routing-forms/" + form.id + "/calculate-slots/with-host/";
      expect((await call(endpoint + a.id + range, "POST", answers)).status).toBe(422);
      expect((await post(endpoint + b.id + range, answers)).slots["2027-01-04"]).toHaveLength(16);
      const choice = "slots/with-host/" + a.id + range + "&eventTypeId=" + e.id;
      expect((await call(choice)).status).toBe(401);
      expect((await ok("!" + choice)).slots["2027-01-04"]).toHaveLength(16);
      expect((await ok("!slots/host-override-options/" + e.id)).hosts.map((x) => x.id)).toEqual([
        a.id,
        b.id,
      ]);
      const {
        routing: { responseId },
      } = await submit();
      const headers = { "x-anveio-routing": responseId };
      expect((await call("!" + choice, "GET", undefined, headers)).status).toBe(422);
      expect(
        (
          await call("bookings", "POST", {
            ...booking(other.id),
            routingFormResponseId: responseId,
          })
        ).status,
      ).toBe(409);
      const hold = await post("slots/reservations", {
        eventTypeId: e.id,
        slotStart: first,
        routingFormResponseId: responseId,
      });
      const payload = { ...booking(e.id), reservationUid: hold.uid };
      expect((await call("bookings", "POST", payload)).status).toBe(409);
      const key = { "idempotency-key": crypto.randomUUID() };
      const body = { ...payload, routingFormResponseId: responseId };
      const saved = await post("bookings", body, key);
      expect((await post("bookings", body, key)).uid).toBe(saved.uid);
      expect(saved.hostNames).toEqual(["Host B"]);
      expect(JSON.stringify(saved)).not.toContain(responseId);
      expect(
        (
          await call("bookings", "POST", {
            ...booking(e.id, next),
            routingFormResponseId: responseId,
          })
        ).status,
      ).toBe(409);
      expect(
        (await post("guest/reschedule", { start: next }, { "x-anveio-booking": saved.receiptId }))
          .hostNames,
      ).toEqual(["Host B"]);
      const tracePath = "bookings/" + saved.uid + "/routing-trace";
      expect((await call(tracePath)).status).toBe(401);
      const trace = await ok("!" + tracePath);
      expect(trace.formSubmission.responses[0].displayValue).toBe("103");
      expect(trace.groups).toHaveLength(2);
      expect(
        (await report("routed-to-per-period", { period: "perWeek", limit: 10 })).users.data[0],
      ).toMatchObject({ name: "Host B", totalBookings: 1 });
      expect((await report("form-responses", { limit: 10, offset: 0 })).data[0].bookingUid).toBe(
        saved.uid,
      );
    });
    it("counts failed conversions and fallback previews, validates external destinations and rejects a stale handoff", async () => {
      const e = await post("!event-types", event);
      const form = setup(e.id);
      const dest = (value) => ({ type: "externalRedirectUrl", value });
      expect(
        (await call("!routing-forms", "POST", { ...form, fallback: dest("javascript:alert(1)") }))
          .status,
      ).toBe(422);
      expect((await call("!routing-forms", "POST", setup((await makeInvite()).id))).status).toBe(
        422,
      );
      const f = await post("!routing-forms", form);
      await post("!webhooks", {
        subscriberUrl: "https://example.test/hook",
        active: true,
        triggers: ["FORM_SUBMITTED", "FORM_SUBMITTED_NO_EVENT", "ROUTING_FORM_FALLBACK_HIT"],
      });
      expect(await submit({ size: 12 })).toEqual({ routingCustomMessage: "Contact support." });
      expect(await ok("!outbox")).toHaveLength(3);
      const routed = await submit();
      advance(1441);
      expect(
        (
          await call("bookings", "POST", {
            ...booking(e.id),
            routingFormResponseId: routed.routing.responseId,
          })
        ).status,
      ).toBe(409);
      expect(await report("forms-by-status")).toMatchObject({
        total: 2,
        totalWithoutBooking: 2,
        totalFallback: 1,
      });
      for (const action of ["form-field-options", "form-response-headers"]) {
        expect(
          (await post("!insights/routings/" + action, { scope: "user", routingFormId: f.id }))[0]
            .id,
        ).toBe("size");
      }
      expect((await report("failed-bookings-by-field")).size).toEqual({ 12: 1, 103: 1 });
      await ok("!routing-forms/" + f.id, "PATCH", {
        fallback: dest("https://example.test/contact"),
      });
      expect((await call(path, "POST", { version: 1, answers })).status).toBe(412);
      expect(await post(path, { version: 2, answers: { size: 5 } })).toEqual({
        routingExternalRedirectUrl: "https://example.test/contact",
      });
    });
  });
}
