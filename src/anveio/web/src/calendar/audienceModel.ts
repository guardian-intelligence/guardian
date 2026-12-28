import * as v from "valibot";
import { idSchema, instant, line } from "./model";

const ids = (max: number) => v.optional(v.pipe(v.array(idSchema), v.maxLength(max)), []);
const plain = (s: string) => !/<\/?[A-Za-z!][^>]*>|\0/.test(s);
export const invitationInput = v.strictObject({
  emails: v.optional(v.pipe(v.array(line(320, 0)), v.maxLength(200)), []),
  contactIds: ids(200),
  contactTagIds: ids(20),
  pastEventUuids: ids(20),
  hostNote: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(500), v.check(plain)), ""),
});
export const phoneInput = v.strictObject({
  contactId: idSchema,
  channel: v.optional(v.picklist(["LINK", "WHATSAPP", "SMS"]), "LINK"),
});
export type PhoneChannel = v.InferOutput<typeof phoneInput>["channel"];
export type InvitationDraft = {
  id: string;
  eventId: string;
  createdAt: string;
  status: "DRAFT";
  hostNote: string;
} & ({ channel: "EMAIL"; email: string } | { channel: PhoneChannel; contactId: string });
export type InvitationPreview = {
  status: "PREVIEW" | "DRAFT";
  invitedCount: 0;
  draftCount: number;
  skippedAlreadyInvited: number;
  skippedAlreadyRegistered: number;
  skippedOnCooldown: 0;
  skippedInvalid: number;
  failedCount: 0;
  skippedNoEmail: number;
  outcomes: {
    email: string;
    reason: "draft" | "already-invited" | "already-registered" | "invalid-format" | "duplicate";
  }[];
  contactOutcomes: { contactId: string; reason: "skipped_no_email" }[];
};
export const messageInput = v.strictObject({
  segment: v.picklist(["GOING", "MAYBE", "PENDING"]),
  subject: v.pipe(line(200), v.check(plain)),
  body: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(5000), v.check(plain)),
  scheduledAt: v.optional(instant),
  locationId: v.optional(idSchema),
  checkedIn: v.optional(v.boolean()),
  contactTagId: v.optional(idSchema),
  sessionId: v.optional(idSchema),
});
export type MessageInput = v.InferOutput<typeof messageInput>;
export type MessageCounts = {
  recipientCount: number;
  textRecipientCount: 0;
  skippedPhoneCount: number;
};
export type MessageDraft = MessageInput &
  MessageCounts & {
    id: string;
    eventId: string;
    createdAt: string;
    status: "SCHEDULED_PREVIEW" | "PREVIEW" | "CANCELLED";
  };
export type EventCommunications = {
  eventDrafts: InvitationDraft[];
  eventMessages: MessageDraft[];
};
