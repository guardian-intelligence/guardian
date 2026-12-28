import { readFileSync, writeFileSync } from "node:fs";
import { it, expect } from "vitest";
import { calendarOpenAPI } from "./calendar-openapi.mjs";
import { comparePersonal } from "./calendar-comparison.mjs";
import { exerciseContract, manifest } from "./calendar-contract.mjs";

export default function contractCases({ call, first }) {
  it("tracks the personal API comparison against the reviewed Cal reference", () => {
    const doc = calendarOpenAPI();
    expect(comparePersonal(doc)).toBe(
      Object.values(doc.paths).reduce((n, routes) => n + Object.keys(routes).length, 0),
    );
  });
  it("validates every documented personal operation against the Anveio OpenAPI contract", async () => {
    const doc = calendarOpenAPI();
    if (process.env.CALENDAR_API_DOC === "write")
      writeFileSync(manifest, JSON.stringify(doc, null, 2) + "\n");
    expect(JSON.parse(readFileSync(manifest, "utf8"))).toEqual(doc);
    const covered = await exerciseContract(call, first);
    expect(covered).toBe(
      Object.values(doc.paths).reduce((n, entry) => n + Object.keys(entry).length, 0),
    );
  }, 30000);
}
