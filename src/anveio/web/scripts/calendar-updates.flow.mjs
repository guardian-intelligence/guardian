import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
export async function updatesFlow({ hostPage, visit, url, button, label, shot, output }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  async function post(path, data) {
    const response = await hostPage.request.post(api + path, { headers, data });
    const body = await response.json();
    expect(response.ok(), JSON.stringify(body)).toBe(true);
    return body.data;
  }
  const when = new Date(Date.now() + 1076 * 86400000);
  when.setUTCHours(4, 41, 0, 0);
  const title = "Design 🌿 & planning";
  const place = "https://example.test/room";
  const e = await post("invites", {
    title,
    timeZone: "UTC",
    lengthInMinutes: 22,
    options: [when.toISOString()],
    location: place,
    hideLocation: true,
    confirmationPolicy: { type: "always" },
  });
  const b = await post("bookings", {
    eventTypeId: e.id,
    start: when.toISOString(),
    attendee: { name: "Alex", email: "alex@example.test", timeZone: "Asia/Kathmandu" },
    notes: "Confidential answer",
  });
  const path = "bookings/" + b.uid;
  await post(path + "/note", { note: "Host only" });
  const phone = await visit(360, 780, "America/Los_Angeles", "light", true);
  try {
    const writes = [];
    phone.on("request", (r) => {
      if (r.method() !== "GET" && r.method() !== "HEAD") writes.push(r.url());
    });
    await phone.addInitScript(() => {
      const payload = {};
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          async write(items) {
            for (const item of items)
              for (const type of item.types)
                payload[type] = await (await item.getType(type)).text();
          },
          async writeText(text) {
            payload["text/plain"] = text;
          },
        },
      });
      window.draftCopy = payload;
    });
    await phone.goto(url + "/bookings?uid=" + b.uid);
    const dialog = phone.getByRole("dialog");
    const update = button(dialog, "Guest update");
    const preview = dialog.getByRole("region", { name: "Message preview" });
    const attachment = dialog.getByRole("switch", { name: /Attach calendar file/ });
    const location = dialog.getByRole("switch", { name: /Include confirmed location/ });
    const receipt = dialog.getByRole("switch", { name: /Include private booking link/ });
    const download = button(dialog, "Download draft (.eml)");
    const check = () => phone.evaluate(() => window.dispatchEvent(new Event("online")));
    const review = button(dialog, "Review latest booking");
    await update.click();
    await expect(preview).toContainText("Awaiting confirmation");
    await expect(preview).toContainText("Asia/Kathmandu");
    await expect(preview).not.toContainText(/example|Host only|Confidential|booking#/);
    await expect(attachment).toHaveCount(0);
    await expect(location).toHaveCount(0);
    await receipt.check();
    await expect(preview).toContainText(url + "/booking#" + b.receiptId);
    await post(path + "/confirm", {});
    await check();
    await expect(review).toBeVisible();
    await expect(download).toHaveCount(0);
    await review.click();
    await expect(dialog.getByText(/Hosted by/)).toContainText("accepted");
    await update.click();
    await expect(preview).toContainText("Meeting confirmed");
    await expect(preview).not.toContainText(/example|Host only|Confidential|booking#/);
    await expect(receipt).not.toBeChecked();
    await expect(location).not.toBeChecked();
    await expect(attachment).not.toBeChecked();
    await location.check();
    await attachment.check();
    await label(dialog, "Personal message").fill("Bring sketches.\nSee you soon!");
    await expect(preview).toContainText(place);
    await expect(preview).toContainText("anveio.ics");
    await shot(phone, "guest-update");
    await button(dialog, "Copy message").click();
    await expect(button(dialog, "Copied")).toBeVisible();
    const copy = await phone.evaluate(() => window.draftCopy);
    expect(copy["text/plain"]).toContain("Bring sketches.\nSee you soon!");
    expect(copy["text/html"]).toContain("Design 🌿 &amp; planning");
    expect(copy["text/html"]).toContain("sketches.<br>See you soon!");
    expect(JSON.stringify(copy)).not.toMatch(/Host only|@example|Confidential|booking#|mailto:/);
    const waiting = phone.waitForEvent("download");
    await download.click();
    const downloaded = await waiting;
    expect(downloaded.suggestedFilename()).toBe("anveio-booking.eml");
    const filename = output + "/sample-booking.eml";
    await downloaded.saveAs(filename);
    const mime = await readFile(filename, "utf8");
    expect(mime).toContain("X-Unsent: 1");
    expect(mime).not.toMatch(/^(To|Cc|Bcc|From|Sender|Reply-To):/im);
    const parts = mime
      .split("Content-Transfer-Encoding: base64\r\n\r\n")
      .slice(1)
      .map((part) => Buffer.from(part.split("\r\n--")[0], "base64").toString("utf8"));
    expect(parts).toHaveLength(3);
    expect(parts[0].replaceAll("\r\n", "\n")).toBe(copy["text/plain"]);
    expect(parts[2]).toContain("UID:" + b.uid + "@anveio.com");
    expect(parts[2]).toContain("STATUS:CONFIRMED");
    expect(parts[2]).toContain("LOCATION:" + place);
    expect(parts.join("")).not.toMatch(
      /Host only|@example|Confidential|booking#|mailto:|ATTENDEE:|METHOD:|ORGANIZER:/i,
    );
    await post(path + "/cancel", { cancellationReason: "Personal reason" });
    await check();
    await review.click();
    await expect(dialog.getByText(/Hosted by/)).toContainText("cancelled");
    await update.click();
    await expect(preview).toContainText("Meeting cancelled");
    await expect(preview).not.toContainText(/booking#|Personal reason|example/);
    await expect(receipt).toHaveCount(0);
    await expect(location).toHaveCount(0);
    await expect(attachment).not.toBeChecked();
    await button(dialog, "Back").click();
    await expect(update).toBeVisible();
    expect(writes).toEqual([]);
    console.log(
      "Passed private guest drafts, rechecks, copied formats and optional iCalendar, zero delivery.",
    );
  } finally {
    await phone.context().close();
  }
}
