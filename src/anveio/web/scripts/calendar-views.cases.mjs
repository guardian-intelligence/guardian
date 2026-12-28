import { describe, it, expect } from "vitest";
import { filteredBookings, presets } from "../src/calendar/viewModel";
export default function viewsCases({ ok, post, call, advance, event, booking, setNow }) {
  const tableIdentifier = "/bookings/upcoming";
  const base = "!saved-views";
  const draft = {
    name: "Introductions",
    tableIdentifier,
    scope: "USER",
    pageSize: 10,
    columnVisibility: { location: false },
    columnSizing: { title: 240 },
    sorting: [{ id: "startTime", direction: "desc" }],
    filters: [{ id: "lengthInMinutes", type: "number", value: { operator: "gte", operand: 30 } }],
  };
  const query = "?tableIdentifier=" + tableIdentifier;
  describe("Organizer booking views", () => {
    it("limits team-owned views to the selected team, protects against moves and resolves team names live", async () => {
      const team = await post("!organizations/local/teams", { name: "Partnerships" });
      const another = await post("!organizations/local/teams", { name: "Legal" });
      const member = await post("!hosts", {
        name: "Test",
        scheduleId: (await ok("!schedules/default")).id,
      });
      const fields = { ...draft, scope: "TEAM", teamId: team.id };
      expect((await call("saved-views/teams" + query)).status).toBe(401);
      expect(await ok(base + "/teams" + query)).toContainEqual({
        teamId: team.id,
        canCreateTeamView: true,
      });
      const personal = await post(base, draft);
      const created = await post(base, fields);
      const path = base + "/" + created.id;
      expect(created).toMatchObject({
        teamId: team.id,
        teamName: "Partnerships",
        scope: "TEAM",
        hiddenFilterCount: 0,
      });
      expect(created.filters.at(-1)).toEqual({
        type: "multiSelect",
        id: "teamId",
        value: [team.id],
      });
      expect(
        filteredBookings(
          [
            { teamId: team.id, lengthInMinutes: 30 },
            { teamId: another.id, lengthInMinutes: 30 },
            { lengthInMinutes: 30 },
          ],
          created,
          "UTC",
          Date.now(),
        ),
      ).toHaveLength(1);
      expect((await call(base + "/" + personal.id, "PATCH", { teamId: team.id })).status).toBe(422);
      expect((await call(base, "POST", { ...draft, name: "New", teamId: team.id })).status).toBe(
        422,
      );
      for (const patch of [
        { teamId: another.id },
        { scope: "USER", teamId: null },
        ...["teamId", "hostIds", "eventTypeId"].map((id) => ({
          filters: [
            { id, type: "multiSelect", value: [id === "hostIds" ? member.id : another.id] },
          ],
        })),
      ]) {
        expect((await call(path, "PATCH", patch)).status).toBe(422);
      }
      expect((await call("!teams/" + team.id, "DELETE")).status).toBe(409);
      await ok("!teams/" + team.id, "PATCH", { name: "New name" });
      expect((await ok(base + query)).find((x) => x.id === created.id).teamName).toBe("New name");
      expect(
        (
          await ok(path, "PATCH", {
            scope: "TEAM",
            teamId: team.id,
            filters: [],
            name: "Colleagues",
          })
        ).filters[0].value,
      ).toEqual([team.id]);
      await ok(path, "DELETE");
      await ok("!teams/" + team.id, "DELETE");
    });
    it("combines precise text, UID, local dates and edited-time sort with saved filters", async () => {
      const e = await post("!event-types", event);
      const b = await post("bookings", booking(e.id));
      const c = await post("bookings", booking(e.id, "2027-01-05T16:00:00.000Z"));
      setNow("2027-01-02T00:15:00Z");
      await post("!bookings/" + b.uid + "/note", { note: "Adjusted" });
      const records = await ok("!bookings?sortUpdatedAt=desc");
      expect(records.map((r) => r.uid)).toEqual([b.uid, c.uid]);
      const filters = [
        { type: "text", id: "uid", value: { operator: "equals", operand: b.uid } },
        {
          type: "text",
          id: "attendeeEmail",
          value: { operator: "endsWith", operand: "@Example.test" },
        },
        {
          type: "dateRange",
          id: "updatedAt",
          value: { startDate: "2027-01-01", endDate: "2027-01-01" },
        },
        { type: "dateRange", id: "createdAt", value: { endDate: "2026-12-31" } },
      ];
      const v = await post(base, {
        ...draft,
        filters,
        columnVisibility: { uid: true, updatedAt: true },
        sorting: [{ id: "updatedAt", direction: "desc" }],
      });
      expect(
        filteredBookings(records, v, "America/Los_Angeles", Date.now()).map((x) => x.uid),
      ).toEqual([b.uid]);
      expect(filteredBookings(records, v, "UTC", Date.now())).toHaveLength(0);
      expect(
        filteredBookings(records, { ...presets("All"), searchTerm: c.uid }, "UTC", Date.now()).map(
          (x) => x.uid,
        ),
      ).toEqual([c.uid]);
      expect(
        (await ok("!bookings?bookingUid=" + b.uid + "&afterUpdatedAt=2027-01-02"))[0].uid,
      ).toBe(b.uid);
      expect((await call("!bookings?sortStart=forward")).status).toBe(422);
      expect(presets("All").pageSize).toBe(10);
    });
    it("saves a private view, handles stale changes and removes a deleted default", async () => {
      const v = await post(base, draft);
      expect(await ok(base + query)).toEqual([v]);
      expect((await call("saved-views" + query)).status).toBe(401);
      expect((await call(base, "POST", { ...draft, scope: "TEAM" })).status).toBe(422);
      expect((await call(base, "POST", draft)).status).toBe(409);
      const d = base + "/default";
      expect(await ok(d + query)).toBeNull();
      const view = { type: "user", id: v.id };
      expect(await ok(d, "PUT", { tableIdentifier, view })).toEqual(view);
      expect(await ok(d + query)).toEqual(view);
      const url = base + "/" + v.id;
      const changed = await ok(url, "PATCH", {
        scope: "USER",
        searchTerm: "Demo",
        updatedAt: v.updatedAt,
      });
      expect(changed.filters).toEqual(v.filters);
      expect((await call(url, "PATCH", { name: "Rename", updatedAt: v.updatedAt })).status).toBe(
        412,
      );
      expect(
        (await call(url, "PATCH", { name: "Rename", tableIdentifier: "/bookings/past" })).status,
      ).toBe(422);
      expect((await call(url, "DELETE", undefined, { "if-match": "1" })).status).toBe(412);
      await ok(url, "DELETE");
      expect(await ok(d + query)).toBeNull();
      await ok(d, "PUT", { tableIdentifier, view: { type: "system", id: "Pending" } });
      expect((await ok(d + query)).id).toBe("Pending");
      expect(await ok(d, "PUT", { tableIdentifier, view: null })).toBeNull();
    });
    it("resolves filter references only for the same table and authenticated organizer during their lifetime", async () => {
      const path = base + "/share-links";
      const searchTerm = "demo@example.test";
      const share = await post(path, { tableIdentifier, searchTerm, filters: draft.filters });
      const body = { tableIdentifier, shareLink: share.shareLink };
      expect(JSON.stringify(share)).not.toContain(searchTerm);
      expect((await call("saved-views/share-links/resolve", "POST", body)).status).toBe(401);
      expect(
        (await call(path + "/resolve", "POST", { ...body, tableIdentifier: "/bookings/past" }))
          .status,
      ).toBe(404);
      expect((await post(path + "/resolve", body)).searchTerm).toBe(searchTerm);
      expect(await ok("!workspace")).not.toHaveProperty("viewShares");
      advance(7 * 1440 + 1);
      expect((await call(path + "/resolve", "POST", body)).status).toBe(404);
    });
    it("uses an explicit local grammar and applies structured filters in the organizer zone", async () => {
      const path = base + "/ai-filters";
      expect(await ok(path + "/availability")).toEqual({ available: false, localRules: true });
      const e = await post("!event-types", event);
      const b = await post("bookings", booking(e.id));
      setNow("2027-01-11T17:00:00Z");
      const parsed = await post(path, {
        tableIdentifier,
        query: "Confirmed meetings over 20 minutes last week with Alex",
      });
      expect(parsed.engine).toBe("local-rules");
      expect(parsed.filters.find((f) => f.id === "startTime").value.startDate).toBe("2027-01-03");
      expect(
        filteredBookings(
          [b],
          { ...presets("All"), filters: parsed.filters },
          "UTC",
          Date.parse("2027-01-11T17:00:00Z"),
        ),
      ).toHaveLength(1);
      expect(
        (await call(path, "POST", { tableIdentifier, query: "Predict my best customers" })).status,
      ).toBe(422);
      expect(await ok(base + query)).toEqual([]);
      for (const filters of [
        [{ id: "status", type: "multiSelect", value: ["unknown"] }],
        [
          {
            id: "startTime",
            type: "dateRange",
            value: { startDate: "2028-02-29", endDate: "2028-02-01" },
          },
        ],
        [...draft.filters, ...draft.filters],
      ]) {
        expect((await call(base, "POST", { ...draft, filters })).status).toBe(422);
      }
    });
  });
}
