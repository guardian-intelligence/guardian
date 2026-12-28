import { strict as assert } from "node:assert";

// The full journey creates these through the UI. A selected case starts
// with an empty database and needs equivalent local prerequisites.
export async function officeFixture({ url, hostPage }, key) {
  if (!["routing", "checks", "views"].includes(key)) return;
  const headers = { "x-anveio-workspace": "local" };
  const post = async (path, data) => {
    const response = await hostPage.request.post(url + "/api/v2/" + path, { headers, data });
    const result = await response.json();
    assert.ok(response.ok(), JSON.stringify(result.error));
    return result.data;
  };
  const meeting = await post("event-types", {
    title: "Office hours",
    slug: "office-hours",
    lengthInMinutes: 30,
    confirmationPolicy: { type: "always" },
    bookingFields: [
      { type: "text", slug: "goals", label: "What do you need help with?", required: true },
    ],
  });
  if (key === "routing") return;
  const monday = new Date();
  monday.setUTCDate(monday.getUTCDate() + 14 + ((8 - monday.getUTCDay()) % 7));
  monday.setUTCHours(18, 0, 0, 0);
  const book = (name, email, at) =>
    post("bookings", {
      eventTypeId: meeting.id,
      attendee: { name, email, timeZone: "Asia/Kathmandu" },
      start: new Date(at).toISOString(),
      bookingFieldsResponses: { goals: "Design" },
    });
  const accepted = await book("Second Guest", "second@example.test", monday);
  await post("bookings/" + accepted.uid + "/confirm", {});
  if (key === "views") await book("Routed Guest", "team@partner.test", +monday + 3600000);
}
