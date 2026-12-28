import { readFileSync, writeFileSync } from "node:fs";
import { it, expect } from "vitest";
import { calendarOpenAPI } from "./calendar-openapi.mjs";
import { comparePersonal } from "./calendar-comparison.mjs";
import { exerciseContract, manifest } from "./calendar-contract.mjs";

export default function contractCases({ call, first }) {
  it("serves the preview contract with only the local organizer scheme", async () => {
    const response = await call("openapi.json");
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    const doc = await response.json();
    expect(doc.servers.map((s) => s.url)).toEqual(["http://127.0.0.1:4268/calendar/api/v2"]);
    expect(JSON.stringify(doc)).not.toContain("OwnerBearer");
    expect(doc.paths["/invites"].post.security).toEqual([{ LocalPreview: [] }]);
    expect(doc.components.schemas).toEqual(calendarOpenAPI().components.schemas);
    expect(
      (await call("openapi.json", "GET", undefined, { origin: "https://wrong.example.test" }))
        .status,
    ).toBe(403);
  });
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
