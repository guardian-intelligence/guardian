import { describe, it, expect } from "vitest";
export default function recoveryCases({
  call,
  ok,
  post,
  request,
  makeInvite,
  booking,
  advance,
  first,
  next,
}) {
  const key = () => ({ "idempotency-key": crypto.randomUUID() });
  const retrieve = (headers) => ok("!invites/recovery", "GET", undefined, headers);
  describe("recoverable owner saves", () => {
    it("saves only once, recovers an edit with the original precondition and rejects different uses", async () => {
      const create = key();
      const saved = await post("!invites", request, create);
      expect(await post("!invites", request, create)).toEqual(saved);
      expect(await retrieve(create)).toEqual(saved);
      expect(await ok("!invites")).toHaveLength(1);
      expect(
        (await call("!invites", "POST", { ...request, title: "Different" }, create)).status,
      ).toBe(409);
      const path = "!invites/" + saved.id;
      const patch = { ...key(), "if-match": String(saved.version) };
      const body = { title: "Extended conversation" };
      expect((await call(path, "PATCH", body, { ...create, "if-match": "1" })).status).toBe(409);
      const changed = await ok(path, "PATCH", body, patch);
      expect(changed.version).toBe(saved.version + 1);
      expect(await ok(path, "PATCH", body, patch)).toEqual(changed);
      expect(await retrieve(patch)).toEqual(changed);
      expect((await call(path, "PATCH", body, { ...patch, "if-match": "2" })).status).toBe(409);
      expect((await call("!invites/recovery", "GET", undefined, create)).status).toBe(409);
      await post("bookings", booking(saved.id));
      expect((await call(path, "PATCH", body, patch)).status).toBe(409);
      expect((await call("!invites/recovery", "GET", undefined, patch)).status).toBe(409);
    });
    it("recovers only with owner access, prunes after a day, never resurrects a deleted link", async () => {
      const headers = key();
      const e = await post("!invites", request, headers);
      expect((await call("invites/recovery", "GET", undefined, headers)).status).toBe(401);
      expect((await call("!invites/recovery")).status).toBe(422);
      expect((await call("!invites/recovery", "GET", undefined, key())).status).toBe(404);
      expect((await call("!invites", "POST", request, { "idempotency-key": "short" })).status).toBe(
        422,
      );
      expect(await ok("!workspace")).not.toHaveProperty("inviteRequests");
      expect(JSON.stringify(await ok("i/" + e.id))).not.toContain(headers["idempotency-key"]);
      await ok("!invites/" + e.id, "DELETE");
      expect((await call("!invites", "POST", request, headers)).status).toBe(410);
      expect(await ok("!invites")).toHaveLength(0);
      advance(1440);
      expect((await call("!invites/recovery", "GET", undefined, headers)).status).toBe(404);
      expect((await post("!invites", request, headers)).id).not.toBe(e.id);
    });
    it("does not record a conflict or an invalid draft", async () => {
      const headers = key();
      const other = await makeInvite({ options: [first] });
      expect((await call("!invites", "POST", request, headers)).status).toBe(409);
      expect((await call("!invites", "POST", { ...request, options: [] }, headers)).status).toBe(
        422,
      );
      expect((await call("!invites/recovery", "GET", undefined, headers)).status).toBe(404);
      await ok("!invites/" + other.id, "DELETE");
      const row = await post(
        "!invites",
        { ...request, options: [next], expiresAt: "2027-01-01T00:30:00Z" },
        headers,
      );
      expect((await retrieve(headers)).id).toBe(row.id);
      advance(30);
      expect((await call("!invites/recovery", "GET", undefined, headers)).status).toBe(409);
    });
  });
}
