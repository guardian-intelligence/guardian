import { expect, describe, it } from "vitest";
export default function audienceCases({ ok, post, call, first, next, person, setNow, advance }) {
  const config = {
    title: "Paper room",
    startTime: first,
    endTime: "2027-01-04T17:00:00Z",
    timeZone: "UTC",
  };
  const create = async (options = {}) => {
    const event = await post("!events", { ...config, ...options });
    const path = "!events/" + event.id;
    await post(path + "/publish", {});
    const join = (i, rest = {}) =>
      post("e/" + event.slug + "/register", {
        attendee: { ...person, email: i + "@example.test" },
        ...rest,
      });
    return { event, path, join, drafts: path + "/invitations", messages: path + "/messages" };
  };
  const receipt = (t) => ({ "x-anveio-registration": t.registration.receiptId });
  const note = {
    subject: "A small change",
    body: "Bring a pencil. https://example.test/guide",
    segment: "GOING",
  };
  describe("event audience previews", () => {
    it("expands tags, email and previous event sources in a private dry run, then records unique drafts and no sent invitations", async () => {
      const previous = await create({
        title: "Past",
        startTime: next,
        endTime: "2027-01-05T18:00:00Z",
      });
      await previous.join("prior");
      const { event, drafts, join } = await create();
      await join("yes");
      const tag = await post("!contacts/tags", { name: "Studio" });
      const person = await post("!contacts", { email: "Tag@example.test", tagIds: [tag.id] });
      const phone = await post("!contacts", {
        name: "Kai",
        phone: "+1 555 010 2050",
        tagIds: [tag.id],
      });
      const body = {
        contactIds: [person.id],
        contactTagIds: [tag.id],
        emails: ["YES@example.test", "first@example.test", "FIRST@example.test", "bad"],
        pastEventUuids: [previous.event.id],
        hostNote: "Please join us",
      };
      expect((await call(drafts.slice(1), "POST", body)).status).toBe(401);
      expect((await call(drafts, "POST", {})).status).toBe(422);
      expect((await call(drafts, "POST", { ...body, contactIds: [event.id] })).status).toBe(422);
      const result = await post(drafts + "?preview=true", body);
      expect(result).toMatchObject({
        invitedCount: 0,
        draftCount: 3,
        skippedNoEmail: 1,
        skippedInvalid: 1,
        skippedAlreadyRegistered: 1,
        contactOutcomes: [{ contactId: phone.id, reason: "skipped_no_email" }],
      });
      expect(result.outcomes.map((x) => x.reason)).toContain("duplicate");
      expect(await ok(drafts)).toEqual([]);
      expect(await post(drafts, body)).toMatchObject({ ...result, status: "DRAFT" });
      expect((await post(drafts, body)).skippedAlreadyInvited).toBe(3);
      const list = await ok(drafts);
      expect(list.map((x) => x.email).sort()).toEqual([
        "first@example.test",
        "prior@example.test",
        "tag@example.test",
      ]);
      expect(JSON.stringify(await ok("e/" + event.slug))).not.toContain(body.hostNote);
      expect((await call(drafts + "/phone", "POST", { contactId: person.id })).status).toBe(422);
      const link = await post(drafts + "/phone", { contactId: phone.id });
      // Check the whole public response. A random UUID can contain "555".
      expect(link).toStrictEqual({
        invitationId: expect.stringMatching(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        ),
        channel: "LINK",
        status: "DRAFT",
        inviteUrl: "http://127.0.0.1:4268/calendar/e/paper-room",
      });
      expect(
        (await post(drafts + "/phone", { contactId: phone.id, channel: "SMS" })).invitationId,
      ).toBe(link.invitationId);
      expect(await ok(drafts)).toHaveLength(4);
      await ok(drafts + "/" + link.invitationId, "DELETE");
      expect(
        (
          await call(drafts, "POST", {
            emails: Array.from({ length: 200 }, (_, i) => i + "@example.test"),
          })
        ).status,
      ).toBe(422);
      expect(await ok(drafts)).toHaveLength(3);
      setNow(first);
      expect((await call(drafts, "POST", body)).status).toBe(409);
    });
    it("keeps RSVP status, phone, attendance and tags separate, deduplicates across sessions and rechecks changed audiences", async () => {
      const { event, join, messages, path } = await create({
        kind: "series",
        repeat: { frequency: "weekly", count: 2 },
        locations: [
          { type: "address", address: "Studio" },
          { type: "address", address: "Lounge" },
        ],
      });
      const [a, b] = event.sessions;
      const [left, right] = event.locations;
      const first = { sessionId: a.id, locationId: left.id },
        second = { sessionId: b.id, locationId: right.id };
      const t = await join("yes", first);
      await join("yes", second);
      const maybe = await join("maybe", { ...second, rsvpResponse: "MAYBE" });
      expect((await ok("e/" + event.slug)).sessions[1].count).toBe(1);
      await join("", {
        ...first,
        attendee: { ...person, email: "", phoneNumber: "+1 555 012 1234" },
      });
      expect(
        (
          await call("e/" + event.slug + "/register", "POST", {
            ...first,
            attendee: { ...person, phoneNumber: "+15550121234", email: "" },
          })
        ).status,
      ).toBe(409);
      const count = (filter = {}) => post(messages + "?preview=true", { ...note, ...filter });
      expect(await count()).toMatchObject({
        recipientCount: 1,
        skippedPhoneCount: 1,
        textRecipientCount: 0,
      });
      expect((await count({ segment: "MAYBE", locationId: right.id })).recipientCount).toBe(1);
      expect(await ok(messages)).toHaveLength(0);
      await post(path + "/registrations/" + t.registration.id + "/check-in", {});
      expect((await count({ sessionId: a.id, checkedIn: true })).recipientCount).toBe(1);
      expect((await count({ sessionId: a.id, checkedIn: false })).recipientCount).toBe(0);
      const tag = await post("!contacts/tags", { name: "Friends" });
      expect((await count({ contactTagId: tag.id })).recipientCount).toBe(0);
      await post("!contacts", { email: "yes@example.test", tagIds: [tag.id] });
      expect((await count({ contactTagId: tag.id })).recipientCount).toBe(1);
      for (const fields of [
        { checkedIn: true },
        { locationId: a.id },
        { sessionId: left.id },
        { subject: "<b>Hi</b>" },
        { body: "<script></script>" },
        { contactTagId: event.id },
      ])
        expect((await call(messages, "POST", { ...note, ...fields })).status).toBe(422);
      expect(
        (await call("rsvp/response", "POST", { rsvpResponse: "MAYBE" }, receipt(t))).status,
      ).toBe(410);
      await post("rsvp/response", { rsvpResponse: "YES" }, receipt(maybe));
      expect((await call(messages, "POST", note, { "x-anveio-recipient-count": "1" })).status).toBe(
        409,
      );
      expect(await post(messages, note, { "x-anveio-recipient-count": "2" })).toMatchObject({
        recipientCount: 2,
        status: "PREVIEW",
      });
      expect((await ok(messages)).length).toBe(1);
      await post("rsvp/response", { rsvpResponse: "NO" }, receipt(maybe));
      expect((await count()).recipientCount).toBe(1);
      expect((await call(messages.slice(1))).status).toBe(401);
      expect(JSON.stringify(await ok("e/" + event.slug))).not.toContain(note.subject);
    });
    it("recounts pending guests at a scheduled preview, cancels only future previews and enforces timing edges", async () => {
      const { join, messages, path } = await create({ requiresApproval: true });
      const t = await join("waiting");
      const schedule = { ...note, segment: "PENDING", scheduledAt: "2027-01-01T00:05:00Z" };
      for (const scheduledAt of ["2027-01-01T00:04:59Z", "2027-01-11T17:00:00Z"])
        expect((await call(messages, "POST", { ...schedule, scheduledAt })).status).toBe(422);
      const a = await post(messages, schedule),
        b = await post(messages, schedule);
      expect(a).toMatchObject({ recipientCount: 1, status: "SCHEDULED_PREVIEW" });
      const cancel = (m) => messages + "/" + m.id + "/cancel";
      expect((await post(cancel(b), {})).status).toBe("CANCELLED");
      expect((await call(cancel(b), "POST", {})).status).toBe(409);
      await post(path + "/registrations/" + t.registration.id + "/approve", {});
      advance(5);
      expect((await call(cancel(a), "POST", {})).status).toBe(409);
      expect((await ok(messages)).find((m) => m.id === a.id)).toMatchObject({
        recipientCount: 0,
        status: "PREVIEW",
      });
      const later = await post(messages, { ...note, scheduledAt: next });
      await post(path + "/cancel", {});
      expect((await ok(messages)).find((m) => m.id === later.id).status).toBe("CANCELLED");
    });
  });
}
