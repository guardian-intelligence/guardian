import * as v from "valibot";
import {
  type Booking,
  type EventType,
  type Profile,
  type Question,
  idSchema,
  line,
  slugSchema,
} from "./model";

export const sequenceSchema = v.strictObject({
  title: line(255),
  slug: slugSchema,
  description: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(3000))), null),
  segments: v.pipe(
    v.array(v.strictObject({ eventTypeId: idSchema })),
    v.minLength(2),
    v.maxLength(5),
  ),
});
export type Sequence = v.InferOutput<typeof sequenceSchema> & {
  uid: string;
  teamId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};
export type SequenceTag = {
  sequenceUid: string;
  uid: string;
  position: number;
  size: number;
  title: string;
};
export type Loop = {
  uid: string;
  sequenceUid: string;
  receiptId: string;
  title: string;
  bookingUids: string[];
  createdAt: string;
};
export type SequenceState = { sequences: Sequence[]; loops: Loop[] };
export type PublicSegment = {
  title: string;
  lengthMinutes: number;
  position: number;
  schedulingType: EventType["mode"];
  fixedHosts: { name: string; avatarUrl: null }[];
  requiresConfirmation: boolean;
};
export type PublicSequence = {
  kind: "sequence";
  uid: string;
  title: string;
  description: string | null;
  totalLengthMinutes: number;
  segments: PublicSegment[];
  bookingFields: Question[];
  systemFields: EventType["systemFields"];
  allowGuests: boolean;
  revision: string;
  teamName: string;
  username: string;
  theme: Profile["theme"];
  weekStart: Profile["weekStart"];
  timeZone: string;
  firstDay: string;
  lastDay: string;
};
export type SequenceDetail = Omit<Sequence, "segments"> & {
  status: "valid" | "invalid";
  bookingUrl: string;
  totalLengthMinutes: number;
  bookingFields: Question[];
  segments: (Omit<PublicSegment, "title" | "schedulingType" | "lengthMinutes"> & {
    title: string | null;
    schedulingType: EventType["mode"] | null;
    lengthMinutes: number | null;
    invalidReason: string | null;
    eventTypeId: string;
  })[];
};
export type LoopReceipt = {
  uid: string;
  start: string;
  end: string;
  title: string;
  receiptId: string;
  zone: string;
  canCancel: boolean;
  cancellationReasonRequired: boolean;
  canMove: boolean;
  sequenceUid: string;
  revision: string;
  segments: {
    position: number;
    bookingUid: string;
    receiptId: string;
    title: string;
    start: string;
    end: string;
    status: Booking["status"];
    hosts: { name: string }[];
  }[];
};
