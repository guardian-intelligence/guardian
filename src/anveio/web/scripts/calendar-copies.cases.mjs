import { describe, it, expect, vi } from "vitest";
import { googleCopies, DifferentCopy } from "../src/calendar/googleCopy.server";
const address = "copies@group.calendar.google.com";
const endpoint = "!calendars/google/copies";
const version = (r) => ({ "if-match": r.revision });
const action = (r) => ({ action: r.status });
const key = (b) => ({ "x-anveio-booking": b.receiptId });
function service() {
  let event,
    tag = 0;
  const send = vi.fn(async (url, o) => {
    const { method } = o;
    const body = o.body ? JSON.parse(o.body) : undefined;
    if (method === "GET") return event ? Response.json(event) : new Response(null, { status: 404 });
    if (method === "POST" && event) return new Response(null, { status: 409 });
    if (method !== "POST" && event?.etag !== o.headers["if-match"])
      return new Response(null, { status: 412 });
    if (method === "DELETE") {
      event = { kind: event.kind, id: event.id, status: "cancelled" };
      return new Response(null, { status: 204 });
    }
    event = {
      id: event?.id,
      kind: "calendar#event",
      status: "confirmed",
      etag: '"v' + ++tag + '"',
      ...body,
    };
    return Response.json(event);
  });
  const writer = googleCopies(address, [], async () => "fixture-only", send);
  return {
    writer,
    send,
    get: () => event,
    methods: () => send.mock.calls.map(([, o]) => o.method),
  };
}
export default function copiesCases({
  current,
  ok,
  post,
  call,
  advance,
  makeInvite,
  booking,
  first,
  next,
}) {
  const rows = async () => (await ok(endpoint)).items;
  const row = async () => (await rows())[0];
  const apply = async (r) => call(endpoint + "/" + r.uid, "POST", action(r), version(r));
  const submit = async (status, expected = 200) => {
    const r = await row();
    expect(r.status).toBe(status);
    const res = await apply(r);
    expect(res.status).toBe(expected);
    return res;
  };
  async function fixture(details = {}) {
    const api = service();
    current().copies = api.writer;
    const e = await makeInvite({ location: "Private room", ...details });
    const b = await post("bookings", booking(e.id));
    return { ...api, b };
  }
  describe("Organizer-only private calendar copy with a fake provider", () => {
    it("defaults to disabled, refuses unexpected destinations or IDs and never uses a real account", async () => {
      expect(await ok(endpoint)).toEqual({ enabled: false, items: [] });
      expect(await ok("!calendars")).not.toHaveProperty("privateCopies");
      expect(
        (await call(endpoint + "/" + crypto.randomUUID(), "POST", { action: "add" })).status,
      ).toBe(404);
      const send = vi.fn();
      const auth = vi.fn(async () => "fixture-only");
      for (const name of [
        "",
        "primary",
        "not-allowed@example.test",
        "../" + address,
        address + "?x",
        address + "\n" + address,
      ])
        expect(() => googleCopies(name, [], auth, send)).toThrow();
      expect(() => googleCopies(address, [address.toUpperCase()], auth, send)).toThrow();
      const w = googleCopies(address, [], auth, send);
      await expect(w.inspect("not-ours")).rejects.toBeInstanceOf(DifferentCopy);
      await expect(w.remove("anveio" + "b".repeat(32), "*")).rejects.toBeInstanceOf(DifferentCopy);
      expect(auth).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });
    it("requires the current version, an accepted personal meeting and an organizer review", async () => {
      const { b, send } = await fixture({ confirmationPolicy: { type: "always" } });
      const path = endpoint + "/" + b.uid;
      expect((await ok("!calendars")).privateCopies).toBe("google");
      expect(await rows()).toEqual([]);
      expect((await call(path, "POST", { action: "add" })).status).toBe(404);
      await post("!bookings/" + b.uid + "/confirm", {});
      const r = await row();
      expect(r.status).toBe("add");
      expect((await call(endpoint.slice(1), "GET", undefined, key(b))).status).toBe(401);
      expect(
        (await call(path.slice(1), "POST", action(r), { ...version(r), ...key(b) })).status,
      ).toBe(401);
      expect((await call(path, "POST", action(r))).status).toBe(412);
      expect((await call(path, "POST", { action: "forget" }, version(r))).status).toBe(412);
      expect(
        (await call(path, "POST", { ...action(r), calendar: address }, version(r))).status,
      ).toBe(422);
      const moved = await post("guest/reschedule", { start: next }, key(b));
      expect(moved.status).toBe("pending");
      expect(await rows()).toEqual([]);
      expect((await apply(r)).status).toBe(404);
      await post("!bookings/" + b.uid + "/confirm", {});
      expect((await apply(r)).status).toBe(412);
      advance(12 * 1440);
      expect(await rows()).toEqual([]);
      expect(send).not.toHaveBeenCalled();
    });
    it("copies only busy times, keeps all identifiers private and reconciles moves and removals manually", async () => {
      const { b, send, methods, get } = await fixture();
      const original = await row();
      expect(send).not.toHaveBeenCalled();
      const response = await submit("add");
      expect((await apply(original)).status).toBe(412);
      const [[url, o]] = send.mock.calls;
      expect(url).toBe(
        "https://www.googleapis.com/calendar/v3/calendars/copies%40group.calendar.google.com/events?sendUpdates=none",
      );
      expect(o).toMatchObject({
        method: "POST",
        redirect: "error",
        referrerPolicy: "no-referrer",
        credentials: "omit",
        cache: "no-store",
        headers: { authorization: "Bearer fixture-only" },
      });
      const {
        id,
        extendedProperties: {
          private: { anveioStamp: stamp },
        },
      } = get();
      expect(id).toMatch(/^anveio[a-f0-9]{32}$/);
      expect(JSON.parse(o.body)).toEqual({
        id,
        summary: "Busy",
        visibility: "private",
        transparency: "opaque",
        start: { dateTime: first },
        end: { dateTime: b.end },
        reminders: { useDefault: false },
        extendedProperties: { private: { anveioStamp: stamp } },
      });
      expect(o.body).not.toMatch(/Private room|guest|Alex|Design|example.test/);
      for (const secret of [b.uid, b.receiptId, b.eventTypeId])
        expect(o.body).not.toContain(secret);
      const copied = await row();
      expect(copied).toMatchObject({
        status: "copied",
        current: { start: first },
        saved: { start: first },
      });
      const publicData = JSON.stringify([
        await response.json(),
        copied,
        await ok("!workspace"),
        await ok("guest", "GET", undefined, key(b)),
        await ok("!calendars"),
      ]);
      for (const secret of [id, address, stamp, "fixture-only"])
        expect(publicData).not.toContain(secret);
      await post("guest/reschedule", { start: next }, key(b));
      expect(methods()).toEqual(["POST"]);
      expect(await row()).toMatchObject({ current: { start: next }, saved: { start: first } });
      await submit("move");
      expect(get().start.dateTime).toBe(next);
      expect(get().extendedProperties.private.anveioStamp).not.toBe(stamp);
      await post("guest/cancel", {}, key(b));
      expect(await row()).toMatchObject({ current: null, saved: { start: next } });
      expect(methods()).toEqual(["POST", "GET", "PUT"]);
      await submit("remove");
      expect(await rows()).toEqual([]);
      expect(methods()).toEqual(["POST", "GET", "PUT", "GET", "DELETE"]);
      for (const [i, etag] of [
        [2, '"v1"'],
        [4, '"v2"'],
      ]) {
        const [target, req] = send.mock.calls[i];
        expect(target).toBe(url.replace("?", "/" + id + "?"));
        expect(req.headers["if-match"]).toBe(etag);
      }
    });
    it.each(["edit", "attendee", "attachment", "meeting", "moved", "gone", "missing"])(
      "detaches locally without touching an unexpected event (%s)",
      async (kind) => {
        const { b, get, methods, send } = await fixture();
        await submit("add");
        if (kind === "edit") get().etag = '"changed"';
        if (kind === "attendee") get().attendees = [{ email: "person@example.test" }];
        if (kind === "attachment") get().attachments = [{}];
        if (kind === "meeting") get().conferenceData = {};
        if (kind === "moved") get().start = { dateTime: next };
        if (kind === "gone") get().status = "cancelled";
        if (kind === "missing") send.mockResolvedValueOnce(new Response(null, { status: 404 }));
        await post("guest/cancel", {}, key(b));
        await submit("remove", 409);
        await submit("forget");
        expect(methods()).toEqual(["POST", "GET"]);
        expect(await rows()).toEqual([]);
      },
    );
    it.each(["move", "remove"])(
      "guards an intervening edit before %s using If-Match",
      async (kind) => {
        const { b, get, send } = await fixture();
        await submit("add");
        if (kind === "move") await post("guest/reschedule", { start: next }, key(b));
        else await post("guest/cancel", {}, key(b));
        const before = structuredClone(get());
        send.mockImplementationOnce(async () => {
          get().etag = '"updated-elsewhere"';
          return Response.json(before);
        });
        await submit(kind, 409);
        expect(get()).toEqual({ ...before, etag: '"updated-elsewhere"' });
        expect((await row()).status).toBe("forget");
      },
    );
    it("requires explicit, read-only checks after lost replies for each mutation", async () => {
      const { b, writer, methods } = await fixture();
      const waitForCheck = async (kind, fn) => {
        const real = writer[fn];
        writer[fn] = async (...args) => {
          await real(...args);
          throw Error("private token");
        };
        const failure = await submit(kind, 503);
        expect(await failure.text()).not.toContain("private token");
        const prior = methods();
        await submit("check");
        expect(methods()).toEqual([...prior, "GET"]);
      };
      await waitForCheck("add", "insert");
      expect((await row()).status).toBe("copied");
      await post("guest/reschedule", { start: next }, key(b));
      await waitForCheck("move", "update");
      expect((await row()).saved.start).toBe(next);
      await post("guest/cancel", {}, key(b));
      await waitForCheck("remove", "remove");
      expect(await rows()).toEqual([]);
    });
    it("retains the insertion ID after an unacknowledged request and a 404", async () => {
      const { send } = await fixture();
      send.mockRejectedValueOnce(Error("timeout"));
      await submit("add", 503);
      await submit("check");
      await submit("add");
      expect(JSON.parse(send.mock.calls[0][1].body).id).toEqual(
        JSON.parse(send.mock.calls[2][1].body).id,
      );
    });
    it("does not reuse an old calendar's object ID on a new destination", async () => {
      const { b, send } = await fixture();
      await submit("add");
      await post("guest/cancel", {}, key(b));
      const old = await row();
      current().copies = googleCopies(
        "other@group.calendar.google.com",
        [],
        async () => "fixture-only",
        send,
      );
      expect((await row()).status).toBe("differentCalendar");
      expect((await apply(old)).status).toBe(412);
      expect(send).toHaveBeenCalledTimes(1);
    });
    it("recovers a crashed writer by reading the previous event when a lease expires", async () => {
      const { writer, get, methods } = await fixture();
      const done = Promise.withResolvers(),
        started = Promise.withResolvers();
      const save = writer.insert;
      writer.insert = async (...args) => {
        const result = await save(...args);
        started.resolve();
        await done.promise;
        return result;
      };
      const original = await row(),
        request = apply(original);
      await started.promise;
      try {
        expect((await row()).status).toBe("working");
        expect((await apply(original)).status).toBe(412);
        advance(1);
        await submit("check");
        expect((await row()).saved.start).toBe(get().start.dateTime);
      } finally {
        done.resolve();
      }
      expect((await request).status).toBe(409);
      expect(methods()).toEqual(["POST", "GET"]);
    });
  });
}
export async function copiesPostgres({ a, b, call, ok }) {
  const api = service();
  const left = { ...a, copies: api.writer },
    right = { ...b, copies: api.writer };
  const get = async () => (await ok(endpoint, "GET", undefined, {}, right)).items;
  const pick = (await get()).find((r) => r.status === "add");
  const url = endpoint + "/" + pick.uid;
  const start = (env) => call(url, "POST", action(pick), version(pick), env);
  const entered = Promise.withResolvers(),
    resume = Promise.withResolvers();
  const insert = api.writer.insert;
  api.writer.insert = async (...args) => {
    entered.resolve();
    await resume.promise;
    return insert(...args);
  };
  const job = start(left);
  await Promise.race([
    entered.promise,
    job.then((r) => {
      throw Error("unexpected status " + r.status);
    }),
  ]);
  try {
    expect((await start(right)).status).toBe(412);
    await ok("!bookings/" + pick.uid + "/cancel", "POST", {}, {}, right);
  } finally {
    resume.resolve();
  }
  expect((await job).status).toBe(200);
  expect((await get()).find((r) => r.uid === pick.uid)).toMatchObject({
    status: "remove",
    current: null,
    saved: pick.current,
  });
  expect(api.methods()).toEqual(["POST"]);
}
