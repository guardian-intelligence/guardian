import { describe, it, expect } from "vitest";
import { getPrefills } from "../src/calendar/formPrefill";
import { matches } from "../src/calendar/conditions";
import { formSlug } from "../src/calendar/questions";
export default function fieldsCases({ post, call, ok, booking, request, makeInvite }) {
  const parent = {
    field: "custom",
    type: "multiSelect",
    slug: "Help-With",
    label: "What do you need?",
    required: true,
    options: ["Design", "Development", "Other"],
  };
  const child = {
    field: "custom",
    type: "longText",
    slug: "detail_1",
    label: "Details",
    required: true,
    showWhen: { fieldSlug: parent.slug, anyOf: ["Design", "Other"] },
    minLength: 5,
    maxLength: 20,
  };
  const email = {
    field: "custom",
    type: "email",
    slug: "Client",
    label: "Company contact",
    required: true,
    excludeEmails: ["No@example.test", "@no.test"],
    requireEmails: ["EXAMPLE.test", "@yes.test", "specific@allowed.test"],
  };
  describe("custom booking fields", () => {
    it("accepts conditional multi-value answers and removes the private question and email policy from the public schema", async () => {
      const e = await makeInvite({
        bookingFields: [
          parent,
          child,
          email,
          {
            type: "shortText",
            slug: "hidden",
            label: "Internal label",
            required: true,
            hidden: true,
          },
        ],
      });
      const page = await ok("i/" + e.id);
      expect(page.bookingFields.map((f) => f.slug)).toEqual(["Help-With", "detail_1", "Client"]);
      expect(JSON.stringify(page)).not.toMatch(
        /Internal label|@no.test|excludeEmails|requireEmails/,
      );
      const answers = {
        "Help-With": ["Development", "Other"],
        detail_1: "Portfolio",
        Client: "SPECIFIC@allowed.test",
      };
      const input = (changes) => ({
        ...booking(e.id),
        bookingFieldsResponses: { ...answers, ...changes },
      });
      for (const patch of [
        { "Help-With": [] },
        { "Help-With": "Design" },
        { "Help-With": ["Development"] },
        { "Help-With": ["Other", "Other"] },
        { "Help-With": ["Bogus"] },
        { detail_1: undefined },
        { detail_1: "tiny" },
        { detail_1: "Stretches beyond the maximum" },
        { hidden: "injected" },
        { Client: "other@allowed.test" },
        { Client: "no@EXAMPLE.TEST" },
        { Client: "x@example.test.test" },
        { Client: "person@no.test" },
      ]) {
        expect((await call("bookings", "POST", input(patch))).status, JSON.stringify(patch)).toBe(
          422,
        );
      }
      await post("bookings", input({}));
      expect((await ok("!workspace")).bookings[0].bookingFieldsResponses).toEqual(answers);
    });
    it("checks each question kind and multi-email uniqueness", async () => {
      const rows = [
        ["multiEmail", ["a@example.test", "b@example.test"], ["A@EXAMPLE.TEST", "a@example.test"]],
        ["radioGroup", "Blue", "Red"],
        ["checkboxGroup", ["Blue", "Green"], ["green"]],
        ["checkbox", true, false],
        ["number", 3.5, "2"],
        ["phone", "+1 (202) 555 0102", "....."],
        ["address", "Suite 1", ["a"]],
        ["url", "https://example.test/path", "http://%"],
        ["shortText", "hi", 3],
        ["select", "Green", []],
        ["multiEmail", ["a@example.test"], ["a@example.test", "bad"]],
      ];
      const fields = rows.map(([type], i) => ({
        type,
        slug: "Field_" + i,
        label: "Field " + i,
        required: true,
        ...(["radioGroup", "checkboxGroup", "select"].includes(type)
          ? { options: ["Blue", "Green"] }
          : {}),
      }));
      const e = await makeInvite({ bookingFields: fields });
      const answers = Object.fromEntries(rows.map(([, value], i) => [fields[i].slug, value]));
      for (const [i, [type, , bad]] of rows.entries()) {
        const res = await call("bookings", "POST", {
          ...booking(e.id),
          bookingFieldsResponses: { ...answers, [fields[i].slug]: bad },
        });
        expect(res.status, type).toBe(422);
      }
      await post("bookings", { ...booking(e.id), bookingFieldsResponses: answers });
    });
    it("requires an unambiguous identifier, valid earlier choices and well-formed validation rules", async () => {
      for (const fields of [
        [child, parent],
        [parent, parent],
        [parent, { ...child, showWhen: { fieldSlug: parent.slug, anyOf: ["Bogus"] } }],
        [{ ...parent, hidden: true }, child],
        [{ ...parent, slug: "__proto__" }],
        [{ ...parent, slug: "email" }],
        [parent, { ...child, maxLength: 1 }],
        [{ ...email, excludeEmails: ["bad@"] }],
        [{ ...parent, options: ["a", "a"] }],
        [{ ...parent, slug: "invalid id" }],
      ]) {
        expect(
          (await call("!invites", "POST", { ...request, bookingFields: fields })).status,
          JSON.stringify(fields),
        ).toBe(422);
      }
    });
    it("parses repeated prefill values, ignores invalid values, and applies list conditions without string coercion", () => {
      expect(formSlug(" Company Size? ")).toBe("Company-Size");
      const fields = [
        { ...parent, disableOnPrefill: true },
        { ...child, type: "textarea", disableOnPrefill: true },
        { ...email, disableOnPrefill: true },
        { type: "checkbox", slug: "agreed" },
        { type: "number", slug: "Count" },
      ];
      const params = new URLSearchParams(
        "Help-With=Other&Help-With=Development&detail_1=short&Client=invalid&guests=one%40example.test&guests=two%40example.test&agreed=true&Count=2",
      );
      const result = getPrefills(fields, params);
      expect(result.answers).toEqual({
        "Help-With": ["Other", "Development"],
        detail_1: "short",
        agreed: true,
        Count: 2,
      });
      expect([...result.locked]).toEqual(["Help-With", "detail_1"]);
      expect(result.guests).toEqual(["one@example.test", "two@example.test"]);
      params.set("Help-With", "Invalid");
      expect(getPrefills(fields, params).answers).toEqual({ agreed: true, Count: 2 });
      const condition = (operator, values) =>
        matches(
          { matches: "all", conditions: [{ field: "Help-With", operator, values }] },
          result.answers,
        );
      expect(condition("select_any_in", ["design", "development"])).toBe(true);
      expect(condition("select_not_any_in", ["other"])).toBe(false);
      expect(condition("select_equals", ["Other,Development"])).toBe(false);
    });
  });
}
