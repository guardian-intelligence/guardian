import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guestChange } from "../src/calendar/guestChange";
import { api, saveOnce } from "../src/calendar/client";

export default function networkCases() {
  describe("calendar client deadlines", () => {
    let fetch;
    const body = { eventTypeId: "an-event", slotStart: "2027-04-01T16:00:00Z" };
    const key = "40000000-0000-4000-8000-000000000000";
    function stalled(_url, { signal }) {
      return new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(new DOMException("stopped", "AbortError")), {
          once: true,
        }),
      );
    }
    const success = () => Response.json({ status: "success", data: { uid: "one-hold" } });
    beforeEach(() => {
      vi.useFakeTimers();
      fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });
    it("bounds a stalled GET, respects cancellation and removes deadlines", async () => {
      fetch.mockImplementation(stalled);
      const read = expect(api("slots")).rejects.toMatchObject({
        status: 408,
        code: "request_timeout",
      });
      await vi.advanceTimersByTimeAsync(12000);
      await read;
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      const controller = new AbortController();
      const stopped = expect(
        saveOnce("bookings", { body, key, signal: controller.signal }),
      ).rejects.toMatchObject({ name: "AbortError" });
      controller.abort();
      await stopped;
      await expect(api("slots", { signal: controller.signal })).rejects.toMatchObject({
        name: "AbortError",
      });
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    });
    it.each(["headers", "body", "truncated", "missing"])(
      "reuses the same key after an incomplete response (%s)",
      async (stage) => {
        fetch
          .mockImplementationOnce((url, init) => {
            if (stage === "headers") return stalled(url, init);
            if (stage === "truncated") return new Response('{"status":"suc');
            if (stage === "missing") return Response.json({ status: "success" });
            return { status: 201, ok: true, json: () => stalled(url, init) };
          })
          .mockImplementationOnce(success);
        const result = saveOnce("slots/reservations", { key, body, version: 3 });
        await vi.advanceTimersByTimeAsync(20010);
        expect(await result).toEqual({ uid: "one-hold" });
        expect(fetch).toHaveBeenCalledTimes(2);
        const [a, b] = fetch.mock.calls.map((args) => args[1]);
        expect(a.body).toBe(b.body);
        for (const call of [a, b]) {
          expect(call.headers.get("idempotency-key")).toBe(key);
          expect(call.headers.get("if-match")).toBe("3");
          expect(call.credentials).toBe("omit");
        }
        expect(a.signal).not.toBe(b.signal);
        expect(b.signal.aborted).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
      },
    );
    it("stops after a second unanswered save and never replays an ordinary change", async () => {
      fetch.mockImplementation(stalled);
      const result = expect(saveOnce("bookings", { key, body })).rejects.toMatchObject({
        status: 408,
      });
      await vi.advanceTimersByTimeAsync(41000);
      await result;
      expect(fetch).toHaveBeenCalledTimes(2);
      const cancel = expect(api("guest/cancel", { body: {} })).rejects.toMatchObject({
        code: "request_timeout",
      });
      await vi.advanceTimersByTimeAsync(21000);
      await cancel;
      expect(fetch).toHaveBeenCalledTimes(3);
      expect(vi.getTimerCount()).toBe(0);
    });
    it("reports the newest guest receipt without replaying a move or claiming another edit", async () => {
      const before = {
        uid: "a",
        receiptId: "b",
        version: 1,
        start: "previous",
        lengthInMinutes: 30,
        status: "accepted",
      };
      const action = { start: "next", reschedulingReason: "travel", lengthInMinutes: 45 };
      const after = { ...before, version: 2 };
      const json = (data) => Response.json({ status: "success", data });
      for (const [data, outcome] of [
        [after, "changed"],
        [{ ...after, start: "next" }, "changed"],
        [{ ...after, start: "next", lengthInMinutes: 45 }, "checked"],
        [{ ...after, start: "next", status: "cancelled" }, "changed"],
      ]) {
        fetch
          .mockRejectedValueOnce(new TypeError("network"))
          .mockImplementationOnce(() => json(data));
        expect(await guestChange(before, action)).toEqual({ booking: data, outcome });
      }
      for (const data of [
        before,
        { ...after, uid: "other" },
        { ...after, receiptId: "other" },
        null,
      ]) {
        fetch
          .mockRejectedValueOnce(new TypeError("network"))
          .mockImplementationOnce(() => json(data));
        await expect(guestChange(before, action)).rejects.toThrow("couldn’t verify");
      }
      expect(fetch.mock.calls.filter(([, r]) => r.method === "POST")).toHaveLength(8);
      expect(fetch.mock.calls.filter(([, r]) => r.method === "GET")).toHaveLength(8);
      for (const [, r] of fetch.mock.calls) {
        expect(r.headers.get("x-anveio-booking")).toBe(before.receiptId);
        expect(r.headers.get("if-match")).toBe(r.method === "GET" ? null : "1");
      }
    });
    it("does not replay a rejected save, unavailable provider or missing proof", async () => {
      for (const [status, code] of [
        [409, "conflict"],
        [412, "stale"],
        [422, "invalid"],
        [503, "calendar_unavailable"],
      ]) {
        fetch.mockImplementationOnce(() =>
          Response.json({ status: "error", error: { code, message: "No" } }, { status }),
        );
        await expect(saveOnce("bookings", { key, body })).rejects.toMatchObject({ status, code });
      }
      fetch.mockRejectedValueOnce(new TypeError("Network error"));
      await expect(saveOnce("bookings", { key: "", body })).rejects.toThrow("Network error");
      expect(fetch).toHaveBeenCalledTimes(5);
      expect(vi.getTimerCount()).toBe(0);
    });
  });
}
