import { sequenceDefaults } from "./defaultQuestions";
import { publicQuestions } from "./questions";
import { createHash } from "node:crypto";
import type { CalendarState, EventType, Question } from "./model";
import { profilePath, slugify } from "./model";
import {
  sequenceSchema,
  type Sequence,
  type SequenceDetail,
  type PublicSequence,
  type PublicSegment,
} from "./sequenceModel";
import { bounds } from "./availability";
import { conflict, invalid, parse, requireValue } from "./errors";
import type { Team } from "./teamModel";
import { checkVersion, unknown, type Call } from "./request";
import { iso } from "./time";

export const fingerprint = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

// References are live. A deleted, paused or newly incompatible meeting
// should explain itself to the organizer and disappear from the public booker.
export function inspect(
  s: CalendarState,
  seq: Sequence,
  now: number,
  origin = "https://anveio.com",
) {
  const team = requireValue(s.teams.find((t) => t.id === seq.teamId));
  const events = seq.segments.map((ref) =>
    s.events.find((e) => e.id === ref.eventTypeId && e.teamId === team.id),
  );
  const problems = new Map<number, string>();
  const fixed = new Set<string>();
  const fields = new Map<string, Question>();
  function check(e: EventType | undefined, position: number) {
    if (!e) return "not_found";
    if (!e.enabled || e.consumed || (e.expiresAt && e.expiresAt <= iso(now))) return "closed";
    if (e.mode === "personal" || e.options) return "unsupported_scheduling_type";
    if (e.bookingProposalCount) return "proposals";
    if (e.seats) return "seated";
    if (e.recurrence) return "recurring";
    if (!e.hostIds.length) return "no_hosts";
    for (const id of e.mode === "collective" ? e.hostIds : (e.fixedHostIds ?? [])) {
      if (fixed.has(id)) problems.set(position, "fixed_host_in_several_segments");
      fixed.add(id);
    }
    for (const q of e.bookingFields) {
      const other = fields.get(q.slug);
      if (
        other &&
        JSON.stringify({ ...other, required: false }) !== JSON.stringify({ ...q, required: false })
      )
        return "question_conflict";
      fields.set(q.slug, other?.required ? other : q);
    }
    return null;
  }
  const segments = events.map((e, position) => {
    const reason = check(e, position);
    if (reason) problems.set(position, reason);
    const hosts = e?.mode === "collective" ? e.hostIds : (e?.fixedHostIds ?? []);
    return {
      position,
      eventTypeId: seq.segments[position]!.eventTypeId,
      title: e?.title ?? null,
      lengthMinutes: e?.lengthInMinutes ?? null,
      schedulingType: e?.mode ?? null,
      requiresConfirmation: !!e?.confirmationPolicy,
      fixedHosts: hosts.map((id) => ({
        name: requireValue(s.hosts.find((h) => h.id === id)).name,
        avatarUrl: null,
      })),
      invalidReason: problems.get(position) ?? null,
    };
  });
  const bookingFields = [...fields.values()];
  const totalLengthMinutes = segments.reduce((n, segment) => n + (segment.lengthMinutes ?? 0), 0);
  const detail: SequenceDetail = {
    ...seq,
    segments,
    bookingFields,
    totalLengthMinutes,
    status: problems.size ? "invalid" : "valid",
    bookingUrl: origin + profilePath(team.slug) + "/" + seq.slug,
  };
  if (problems.size) return { detail };
  const links = events as EventType[];
  const first = bounds(s, links[0]!, now);
  const clean = segments.map(
    ({ eventTypeId: _event, invalidReason: _reason, ...segment }) => segment,
  ) as PublicSegment[];
  const page: PublicSequence = {
    kind: "sequence",
    uid: seq.uid,
    title: seq.title,
    description: seq.description,
    bookingFields: publicQuestions(bookingFields),
    ...sequenceDefaults(links),
    totalLengthMinutes,
    segments: clean,
    username: team.slug,
    teamName: team.name,
    theme: team.theme,
    weekStart: team.weekStart,
    timeZone: team.timeZone,
    revision: fingerprint([seq.version, team.version, links.map((e) => [e.id, e.version]), clean]),
    ...first,
  };
  return { detail, page, links };
}
export function catalog(s: CalendarState, team: Team, parts: string[], req: Call) {
  const [id, extra] = parts;
  const { method, body, now, q, origin } = req;
  if (extra) return unknown();
  const items = s.sequences.filter((seq) => seq.teamId === team.id);
  if (!id && method === "GET") {
    const take = Number(q.get("take") ?? 50);
    if (!Number.isInteger(take) || take < 1 || take > 250)
      invalid("Choose a page size from 1 to 250.");
    const sorted = items.sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.uid.localeCompare(b.uid),
    );
    const cursor = q.get("cursor");
    const offset = cursor ? sorted.findIndex((seq) => seq.uid === cursor) + 1 : 0;
    if (cursor && !offset) invalid("Check the sequence cursor.");
    const sequences = sorted
      .slice(offset, offset + take)
      .map((x) => inspect(s, x, now, origin).detail);
    return { sequences, nextCursor: offset + take < items.length ? sequences.at(-1)!.uid : null };
  }
  const old = id ? requireValue(items.find((x) => x.uid === id)) : undefined;
  if (old) {
    checkVersion(req, old.version);
    if (method === "GET") return inspect(s, old, now, origin).detail;
    if (method === "DELETE") {
      s.sequences = s.sequences.filter((x) => x.uid !== old.uid);
      return { uid: id };
    }
  }
  if ((!id && method === "POST") || (old && method === "PATCH")) {
    const data = parse(sequenceSchema, {
      ...(old
        ? { title: old.title, description: old.description, segments: old.segments, slug: old.slug }
        : {}),
      ...body,
      ...(typeof body.slug === "string" ? { slug: slugify(body.slug) } : {}),
    });
    if (
      items.some((x) => x !== old && x.slug === data.slug) ||
      s.events.some((e) => e.teamId === team.id && e.slug === data.slug)
    )
      conflict("This address is already in use.");
    const next: Sequence = {
      ...data,
      teamId: team.id,
      createdAt: old?.createdAt ?? iso(now),
      updatedAt: iso(now),
      uid: old?.uid ?? crypto.randomUUID(),
      version: (old?.version ?? 0) + 1,
    };
    const { detail } = inspect(s, next, now, origin);
    const errors = detail.segments.filter((seg) => seg.invalidReason);
    if (errors.length && (!old || body.segments !== undefined))
      invalid(
        errors
          .map(
            (seg) =>
              "Meeting " + (seg.position + 1) + " · " + seg.invalidReason!.replaceAll("_", " "),
          )
          .join(". "),
      );
    if (old) Object.assign(old, next);
    else s.sequences.push(next);
    return detail;
  }
  return unknown();
}
