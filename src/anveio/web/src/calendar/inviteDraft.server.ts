import * as v from "valibot";
import { applyDescription } from "./description";
import { validateDefaults } from "./defaultQuestions";
import { validateQuestions } from "./questions";
import { invalid, fail, parse } from "./errors";
import {
  type CalendarState,
  dateSchema,
  eventSchema,
  instant,
  int,
  line,
  zoneSchema,
} from "./model";
import { placesIssue } from "./meetingPlaces";
import { type Call, unknown } from "./request";
import { iso } from "./time";

// Only the organizer's editable fields. Unlike a live invitation, a draft
// may have no times, an unfinished title, stale options or a past deadline.
// It is never an event type and never participates in conflict calculations.
export const inviteDraftSchema = v.strictObject({
  invitation: v.strictObject({
    ...v.pick(eventSchema, [
      "location",
      "locations",
      "description",
      "descriptionBlocks",
      "minimumBookingNotice",
      "beforeEventBuffer",
      "afterEventBuffer",
      "lengthInMinutes",
      "confirmationPolicy",
      "bookingFields",
      "systemFields",
      "allowGuests",
      "hideLocation",
      "expiresAt",
    ]).entries,
    title: line(120, 0),
    organizerName: line(80, 0),
    timeZone: zoneSchema,
    options: v.pipe(v.array(instant), v.maxLength(3)),
    holdOptions: v.boolean(),
  }),
  h24: v.boolean(),
  day: dateSchema,
  comparison: v.optional(v.nullable(zoneSchema), null),
});
export type DraftContents = v.InferOutput<typeof inviteDraftSchema>;
type Saved = { contents: DraftContents; savedAt: string; deleteAfter: string };
export type DraftRecord = { version: number; draft: Saved | null };
const retention = 30 * 86400000;
const empty = (version: number): DraftRecord => ({ version, draft: null });

// Keep only a revision after clearing. A stale tab cannot silently restore
// a previously deleted, published or expired copy by saving version zero.
function read(s: CalendarState, now: number): DraftRecord {
  const row = s.inviteDrafts[0];
  if (!row) return empty(0);
  if (row.draft && row.draft.deleteAfter <= iso(now)) return empty(row.version + 1);
  return { version: row.version, draft: row.draft };
}
function persist(s: CalendarState, value: DraftRecord) {
  s.inviteDrafts = [{ id: "owner", ...value }];
  return value;
}
export function pruneDraft(s: CalendarState, now: number) {
  const row = s.inviteDrafts[0];
  if (row?.draft && row.draft.deleteAfter <= iso(now)) persist(s, empty(row.version + 1));
}
export function draftIndicator(s: CalendarState, now: number) {
  const { version, draft } = read(s, now);
  return version ? { savedDraft: { version, available: !!draft } } : {};
}
function stale(): never {
  return fail(
    412,
    "stale_draft",
    "Your saved draft changed or closed. Review the saved draft before continuing.",
  );
}
// Called inside the same transaction as POST invites, after the retry
// lookup. A conflict, failed validation or store error rolls back both.
export function consumeDraft(s: CalendarState, version: unknown, now: number) {
  const current = read(s, now);
  if (parse(int(1, Number.MAX_SAFE_INTEGER), version) !== current.version || !current.draft)
    stale();
  persist(s, empty(current.version + 1));
}
export function draftRequest(s: CalendarState, req: Call) {
  const current = read(s, req.now);
  if (req.method === "GET") return current;
  if (req.method !== "PUT" && req.method !== "DELETE") return unknown();
  const expected = req.headers.get("if-match")?.replace(/^"|"$/g, "");
  if (!expected || !/^(0|[1-9]\d*)$/.test(expected))
    fail(412, "required_version", "Read the current draft and include its version with If-Match.");
  if (req.method === "DELETE") {
    if (!current.draft && current.version > 0 && expected === String(current.version - 1))
      return current;
    if (expected !== String(current.version)) stale();
    return current.draft ? persist(s, empty(current.version + 1)) : current;
  }
  const contents = parse(inviteDraftSchema, req.body);
  const e = contents.invitation;
  applyDescription(e);
  const issue = placesIssue(e);
  if (issue) invalid(issue);
  const options = e.options;
  if (options.some((t) => !t.endsWith(":00.000Z")) || new Set(options).size !== options.length)
    invalid("Choose distinct times on whole minutes.");
  validateQuestions(e.bookingFields, true);
  validateDefaults(e);
  const unchanged =
    current.draft && JSON.stringify(current.draft.contents) === JSON.stringify(contents);
  // An identical PUT after a lost reply succeeds without extending retention
  // or overwriting a different revision.
  if (unchanged && expected === String(current.version - 1)) return current;
  if (expected !== String(current.version)) stale();
  if (unchanged) return current;
  return persist(s, {
    version: current.version + 1,
    draft: { contents, savedAt: iso(req.now), deleteAfter: iso(req.now + retention) },
  });
}
