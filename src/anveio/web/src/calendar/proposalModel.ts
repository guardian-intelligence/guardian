import type { BookInput, Slot } from "./model";

export type Proposal = {
  id: string;
  receiptId: string;
  eventTypeId: string;
  linkVersion: number;
  title: string;
  organizerName: string;
  request: BookInput;
  location?: string;
  publicLocation?: string;
  starts: string[];
  createdAt: string;
  updatedAt: string;
  version: number;
  decision?: "confirmed" | "declined" | "withdrawn";
  reason?: string;
  bookingUid?: string;
  replay?: { key: string; digest: string; until: string };
};

export type ProposalReceipt = {
  receiptId: string;
  title: string;
  organizerName: string;
  status: "pending" | "expired" | "confirmed" | "declined" | "withdrawn";
  choices: (Slot & { available: boolean })[];
  attendee: BookInput["attendee"];
  reason?: string | undefined;
  version: number;
  bookingReceiptId?: string | undefined;
  location?: string | undefined;
};

export type ProposalReview = ProposalReceipt & {
  id: string;
  eventTypeId: string;
  createdAt: string;
  notes: string;
  topic?: string | undefined;
  guests: string[];
  answers: BookInput["bookingFieldsResponses"];
};

export const proposalPath = (uid: string) => "/calendar/proposal#" + uid;
