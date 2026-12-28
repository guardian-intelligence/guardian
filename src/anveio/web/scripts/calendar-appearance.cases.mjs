import { describe, it, expect } from "vitest";
import { bookingAddress } from "../src/calendar/LinkCode";
import { brandContrast } from "../src/calendar/appearance";
export default function appearanceCases({ ok, post, call, event, makeInvite, booking }) {
  const tag = { "cal-api-version": "2026-06-12" };
  const colors = { light: "#4441a3", dark: "#e4b3ff" };
  const prefs = {
    theme: "dark",
    cornerStyle: "sharp",
    layouts: ["column", "week"],
    brandColors: colors,
  };
  const patch = (bookingAppearance) => ok("!me", "PATCH", { bookingAppearance });
  const read = (e) => ok("public/anveio/" + e.slug);
  describe("booking appearance", () => {
    it("only shares canonical booking paths in a QR code", () => {
      const invitation = "11111111-1234-1234-1234-abcdef000123";
      expect(bookingAddress({ invitation })).toBe("/calendar/i/" + invitation);
      expect(bookingAddress({ profile: "my-team" })).toBe("/calendar/p/my-team");
      expect(bookingAddress({ profile: "abc", slug: "office-hours" })).toBe(
        "/calendar/p/abc/office-hours",
      );
      for (const value of [
        "",
        "a".repeat(71),
        "/booking#receipt",
        "john?email=foo",
        "../api",
        "https://example.test",
        "test\n",
        "test%0a",
        "test#123",
      ]) {
        expect(bookingAddress({ invitation: invitation + value + "?" })).toBeUndefined();
        expect(bookingAddress({ profile: value })).toBeUndefined();
        expect(bookingAddress({ profile: "abc", slug: value })).toBeUndefined();
      }
    });
    it("enforces unrounded 4.5 contrast immediately above and below each boundary", async () => {
      // Independently derived with Python Decimal and the WCAG sRGB transfer function.
      const accepted = { light: "#465be6", dark: "#f17900" };
      expect(
        (await patch({ ...prefs, brandColors: accepted })).bookingAppearance.brandColors,
      ).toEqual(accepted);
      for (const bad of [{ light: "#7a4bdf" }, { dark: "#5ba0d9" }]) {
        expect(
          (
            await call("!me", "PATCH", {
              bookingAppearance: { ...prefs, brandColors: { ...accepted, ...bad } },
            })
          ).status,
        ).toBe(422);
      }
    });
    it("separates dashboard changes, public pages and receipt preferences without exposing host settings", async () => {
      const invite = await makeInvite();
      const initial = await ok("i/" + invite.id);
      const nextTheme = initial.theme === "dark" ? "light" : "dark";
      await ok("!me", "PATCH", { theme: nextTheme });
      expect(await ok("i/" + invite.id)).toEqual(initial);
      await patch(prefs);
      const publicFields = { theme: "dark", cornerStyle: "sharp", brandColors: colors };
      const check = (data) => {
        expect(data).toMatchObject(publicFields);
        expect(data).not.toHaveProperty("bookingAppearance");
        expect(data).not.toHaveProperty("inheritLayouts");
      };
      check(await ok("i/" + invite.id));
      check(await ok("public/anveio"));
      const b = await post("bookings", booking(invite.id));
      const receipt = () => ok("guest", "GET", undefined, { "x-anveio-booking": b.receiptId });
      check(await receipt());
      expect((await ok("!me")).theme).toBe(nextTheme);
      await patch({ theme: "light", cornerStyle: "rounded", layouts: ["month"] });
      expect(await receipt()).toMatchObject({ theme: "light" });
      expect(await receipt()).not.toHaveProperty("brandColors");
      expect(await receipt()).not.toHaveProperty("cornerStyle");
      expect((await ok("!me")).theme).toBe(nextTheme);
    });
    it("propagates account defaults only to following personal links and honors an explicit override or reset", async () => {
      const following = await post("!event-types", { ...event, slug: "following" });
      const fixed = await post("!event-types", { ...event, slug: "fixed", layouts: ["month"] });
      expect(following.inheritLayouts).toBe(true);
      expect(fixed.inheritLayouts).toBe(false);
      await patch(prefs);
      expect((await read(following)).layouts).toEqual(prefs.layouts);
      expect((await read(fixed)).layouts).toEqual(["month"]);
      expect(
        (await ok("public/anveio")).events.find((e) => e.slug === "following").layouts,
      ).toEqual(prefs.layouts);
      const path = "!event-types/" + following.id;
      const expected = { defaultLayout: "column", enabledLayouts: prefs.layouts };
      expect((await ok(path, "GET", undefined, tag)).bookerLayouts).toEqual(expected);
      expect((await ok(path, "PATCH", { title: "Edited in place" }, tag)).bookerLayouts).toEqual(
        expected,
      );
      const changed = await ok(
        path,
        "PATCH",
        { bookerLayouts: { defaultLayout: "month", enabledLayouts: ["week", "month"] } },
        tag,
      );
      expect(changed.inheritLayouts).toBe(false);
      expect((await read(following)).layouts).toEqual(["month", "week"]);
      await patch({ ...prefs, layouts: ["week"] });
      expect((await read(following)).layouts).toEqual(["month", "week"]);
      expect((await ok(path, "PATCH", { inheritLayouts: true })).layouts).toEqual(["week"]);
      expect((await read(following)).layouts).toEqual(["week"]);
      const manual = await ok(path, "PATCH", { layouts: ["column"] });
      expect(manual.inheritLayouts).toBe(false);
      await patch(prefs);
      expect((await read(following)).layouts).toEqual(["column"]);
    });
    it("rejects duplicate and empty layouts, unknown choices, untrusted CSS and low contrast without a partial save", async () => {
      const before = await ok("!me");
      for (const bad of [
        { layouts: ["week", "week"] },
        { layouts: [] },
        { layouts: ["year"] },
        { theme: "sepia" },
        { cornerStyle: "pill" },
        { brandColors: { ...colors, light: "#fff" } },
        { brandColors: { ...colors, dark: "var(--secret)" } },
        { brandColors: { ...colors, light: "#ffffff" } },
        { brandColors: { ...colors, dark: "#000000" } },
        { brandColors: { light: colors.light } },
        { brandColors: { ...colors, accent: "#887744" } },
      ]) {
        const result = await call("!me", "PATCH", {
          name: "Changed",
          bookingAppearance: { ...prefs, ...bad },
        });
        expect(result.status, JSON.stringify(bad)).toBe(422);
      }
      expect(await ok("!me")).toEqual(before);
      for (const mode of ["light", "dark"])
        expect(brandContrast(mode, colors[mode])).toBeGreaterThan(4.5);
    });
  });
}
