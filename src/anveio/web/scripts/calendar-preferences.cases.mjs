import { describe, it, expect } from "vitest";
export default function preferencesCases({ ok, call, makeInvite }) {
  const path = "!me/invite-defaults";
  const view = "!workspace?view=composer";
  const initial = {
    title: "Discovery",
    location: "Studio for private calls",
    requireApproval: true,
    lengthInMinutes: 45,
    minimumBookingNotice: 90,
    afterEventBuffer: 10,
    beforeEventBuffer: 15,
    h24: true,
    holdOptions: true,
    allowGuests: false,
  };
  describe("single-organizer preferences", () => {
    it("keeps private defaults limited to fresh one-off drafts", async () => {
      const prior = await makeInvite({ location: "Earlier invite only" });
      const edit = "!workspace?edit=" + prior.id;
      const template = view + "&template=" + prior.id;
      const before = await ok(view);
      const old = await ok(edit);
      const copy = await ok(template);
      expect((await call(path.slice(1))).status).toBe(401);
      expect((await call(path.slice(1), "PUT", initial)).status).toBe(401);
      expect(await ok(path)).toEqual({ settings: null, version: 0 });
      expect(await ok(path, "PUT", initial, { "If-Match": "0" })).toEqual({
        settings: initial,
        version: 1,
      });
      expect(await ok(view)).toEqual({ ...before, defaults: initial });
      expect(await ok(edit)).toEqual(old);
      expect(await ok(template)).toEqual(copy);
      const lookup = await ok("!workspace/search", "POST", { search: initial.location });
      expect(lookup.totalLinks).toBe(0);
      for (const p of [
        "public/anveio",
        "i/" + prior.id,
        "!me",
        "!workspace",
        "!invites/" + prior.id + "/status",
      ])
        expect(JSON.stringify(await ok(p))).not.toContain(initial.location);
      expect(await ok(path, "DELETE", undefined, { "If-Match": "1" })).toEqual({
        settings: null,
        version: 2,
      });
      expect(await ok(view)).toEqual(before);
    });
    it("rejects stale updates, settings for reuse outside a draft, and invalid policy limits", async () => {
      await ok(path, "PUT", initial);
      for (const method of ["PUT", "DELETE"])
        expect((await call(path, method, {}, { "If-Match": "0" })).status).toBe(412);
      for (const invalid of [
        { title: "  " },
        { location: "address\nline" },
        { holdOptions: "false" },
        { h24: 1 },
        { lengthInMinutes: 0 },
        { beforeEventBuffer: 1441 },
        { afterEventBuffer: -1 },
        { minimumBookingNotice: 525601 },
        { organizerName: "Name" },
        { options: [] },
        { attendee: { name: "Private" } },
        { hideLocation: false },
      ]) {
        expect((await call(path, "PUT", invalid)).status).toBe(422);
      }
      expect((await ok(path)).settings).toEqual(initial);
      await ok(path, "DELETE");
      expect((await call(path, "PUT", {}, { "If-Match": "1" })).status).toBe(412);
      expect((await ok(path, "PUT", { lengthInMinutes: 42 })).settings).toMatchObject({
        h24: false,
        location: "",
        holdOptions: true,
        allowGuests: true,
        lengthInMinutes: 42,
      });
    });
  });
}
