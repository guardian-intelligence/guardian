import * as v from "valibot";
import { conditionGroup, type Answers } from "./conditions";
import {
  idSchema,
  line,
  notes,
  questionSchema,
  slugSchema,
  type Listing,
  type Profile,
} from "./model";

export const outcomeSchema = v.variant("type", [
  v.strictObject({
    type: v.literal("eventTypeRedirectUrl"),
    eventTypeId: idSchema,
    hostIds: v.optional(v.pipe(v.array(idSchema), v.maxLength(25)), []),
  }),
  v.strictObject({ type: v.literal("customPageMessage"), value: v.pipe(notes, v.minLength(1)) }),
  v.strictObject({
    type: v.literal("externalRedirectUrl"),
    value: v.pipe(
      line(1024),
      v.url(),
      v.check((url) => {
        try {
          const u = new URL(url);
          return u.protocol === "https:" && !u.username && !u.password;
        } catch {
          return false;
        }
      }),
    ),
  }),
]);
export const ruleSchema = v.strictObject({
  name: line(),
  ...conditionGroup,
  action: outcomeSchema,
});
export const formSchema = v.strictObject({
  name: line(),
  slug: slugSchema,
  description: v.optional(notes, ""),
  enabled: v.optional(v.boolean(), false),
  fields: v.pipe(v.array(questionSchema), v.minLength(1), v.maxLength(24)),
  routes: v.optional(v.pipe(v.array(ruleSchema), v.maxLength(32)), []),
  fallback: outcomeSchema,
});
export type Outcome = v.InferOutput<typeof outcomeSchema>;
export type Rule = v.InferOutput<typeof ruleSchema>;
export type FormInput = v.InferOutput<typeof formSchema>;
export type RoutingForm = FormInput & {
  id: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};
export type FormPublic = Pick<RoutingForm, "name" | "description" | "fields" | "version"> & {
  organizerName: string;
  previous?: Listing;
  theme: Profile["theme"];
};
export type FormResult =
  | { routingCustomMessage: string }
  | { routingExternalRedirectUrl: string }
  | { eventTypeId: string; info: Listing; routing: { responseId: string } };
export type MatchStep = { name: string; matched: boolean };
export type RoutingEntry = {
  id: string;
  formId: string;
  formName: string;
  version: number;
  createdAt: string;
  expiresAt: string;
  answers: Answers;
  labels: Record<string, string>;
  matched: string;
  fallback: boolean;
  checks: MatchStep[];
  eventTypeId: string | null;
  eventTitle: string | null;
  hostIds: string[];
  action: Outcome["type"];
  bookingUids: string[];
};
export interface RoutingState {
  routingForms: RoutingForm[];
  routingEntries: RoutingEntry[];
  routingHistory: { id: string; formId: string; at: string; version: number; changed: string[] }[];
}
export type ResponseRow = RoutingEntry & {
  bookingUid: string | null;
  bookingStatus: string | null;
  bookingStartTime: string | null;
  bookingEndTime: string | null;
  hosts: string[];
};
export type Handoff = { id: string; email?: string | undefined; name?: string | undefined };
