import { expect, describe, it } from "vitest";
export default function lostCases({ call, ok, post, first, makeInvite, booking, advance, event }) {
  async function claim(id, useProof = true) {
    const hold = await post("slots/reservations", { eventTypeId: id, slotStart: first });
    const headers = { "idempotency-key": crypto.randomUUID(), "x-anveio-reservation": hold.uid };
    const data = { ...booking(id), reservationUid: hold.uid };
    const b = await post(
      "bookings",
      data,
      useProof ? headers : { "idempotency-key": headers["idempotency-key"] },
    );
    return { b, headers, hold, data, path: "i/" + id + "/receipt" };
  }
  describe("interrupted one-off confirmation", () => {
    it("requires both references, the actual invitation and a recent opt-in request", async () => {
      const row = await makeInvite({ confirmationPolicy: { type: "always" } });
      const { b, headers, path, hold, data } = await claim(row.id);
      const result = await call(path, "GET", undefined, headers);
      expect(result.headers.get("cache-control")).toContain("no-store");
      expect((await result.json()).data).toEqual({ receiptId: b.receiptId, status: "pending" });
      expect(JSON.stringify(await ok("!invites/" + row.id + "/status"))).not.toContain(
        headers["idempotency-key"],
      );
      for (const bad of [
        {},
        { "idempotency-key": headers["idempotency-key"] },
        { "x-anveio-reservation": hold.uid },
        { ...headers, "x-anveio-reservation": crypto.randomUUID() },
        { ...headers, "idempotency-key": crypto.randomUUID() },
        { ...headers, "x-anveio-reservation": b.uid },
      ]) {
        expect((await call(path, "GET", undefined, bad)).status).toBe(404);
      }
      expect(
        (await call("i/" + crypto.randomUUID() + "/receipt", "GET", undefined, headers)).status,
      ).toBe(404);
      expect((await call(path, "POST", {}, headers)).ok).toBe(false);
      advance(9);
      expect((await ok(path, "GET", undefined, headers)).receiptId).toBe(b.receiptId);
      expect((await post("bookings", data, headers)).uid).toBe(b.uid);
      advance(1);
      expect((await call(path, "GET", undefined, headers)).status).toBe(404);
      expect(await ok("!bookings")).toHaveLength(1);
    });
    it("does not accept an arbitrary submitted header, a non-browser request, or an active reservation", async () => {
      const { id } = await makeInvite();
      const hold = await post("slots/reservations", { eventTypeId: id, slotStart: first });
      const key = crypto.randomUUID();
      const missing = { "idempotency-key": key, "x-anveio-reservation": crypto.randomUUID() };
      const path = "i/" + id + "/receipt";
      expect(
        (await call(path, "GET", undefined, { ...missing, "x-anveio-reservation": hold.uid }))
          .status,
      ).toBe(404);
      await post("bookings", { ...booking(id), reservationUid: hold.uid }, missing);
      expect((await call(path, "GET", undefined, missing)).status).toBe(404);
      expect(
        (await call(path, "GET", undefined, { ...missing, "x-anveio-reservation": hold.uid }))
          .status,
      ).toBe(404);
    });
    it("cannot recover through a regular reusable booking link", async () => {
      const { id } = await post("!event-types", event);
      const { path, headers } = await claim(id);
      expect((await call(path, "GET", undefined, headers)).status).toBe(404);
    });
    it("does not enable recovery by default for API consumers", async () => {
      const { path, headers, data } = await claim((await makeInvite()).id, false);
      await post("bookings", data, headers);
      expect((await call(path, "GET", undefined, headers)).status).toBe(404);
    });
  });
}
