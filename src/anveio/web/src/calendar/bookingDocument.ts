import { visitorMap } from "./defaultQuestions";
import { guestPlace } from "./meetingPlaces";
import { apiBase, profilePath, type Listing, type Question } from "./model";
import { dayAt } from "./time";

export type DirectoryDocument = {
  name: string;
  username: string;
  bio: string;
  team?: boolean;
  events: Listing[];
};
export type BookingDocument = {
  canonical: string;
  markdown: string;
  slots?: string;
  description: string;
  body: string;
  fields: string[];
  schema: Record<string, unknown>;
};

// Render user text as text even when a reader interprets inline HTML or Markdown.
function plain(text: string) {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[&<>*_![\]\\`#|~]/g, (ch) => "&#" + ch.charCodeAt(0) + ";");
}
function approval(e: Listing) {
  if (e.bookingProposalCount) return "The host chooses one of the requested times.";
  if (e.confirmationPolicy) return "The host must approve the request.";
  return "A successful booking confirms the meeting.";
}
function lengths(e: Listing) {
  return [...new Set([e.lengthInMinutes, ...e.lengthInMinutesOptions])].join(", ") + " min";
}

export function directoryDocument(origin: string, profile: DirectoryDocument): BookingDocument {
  const canonical = origin + profilePath(profile.username);
  const links = profile.events.map((e) => ({
    name: e.title,
    url: canonical + "/" + e.slug,
    e,
  }));
  return {
    canonical,
    markdown: canonical + "/llms.txt",
    description: profile.name + " on Anveio Calendar",
    fields: [],
    schema: {
      "@context": "https://schema.org",
      "@type": profile.team ? "Organization" : "Person",
      name: profile.name,
      url: canonical,
      makesOffer: links.map(({ name, url }) => ({
        "@type": "Offer",
        itemOffered: { "@type": "Service", name, url },
      })),
    },
    body:
      [
        "# " + plain(profile.name) + " on Anveio Calendar",
        canonical,
        plain(profile.bio),
        "## Booking links",
        links
          .map(
            ({ name, url, e }) =>
              "- [" +
              plain(name) +
              "](" +
              url +
              ") · " +
              lengths(e) +
              " · " +
              approval(e) +
              " Event type `" +
              e.id +
              "`. [Fields and instructions](" +
              url +
              ".md)",
          )
          .join("\n") || "No public links.",
        "## Availability",
        "```http\nGET " +
          origin +
          apiBase +
          "/slots?eventTypeId=<id>&start=YYYY-MM-DD&end=YYYY-MM-DD&timeZone=UTC\n```",
        "Use a meeting’s document for its booking endpoint, questions and duration options. Ask which link the visitor wants before booking.",
      ]
        .filter(Boolean)
        .join("\n\n") + "\n",
  };
}

function details(q: Question) {
  const when = q.showWhen ?? (q.when ? { fieldSlug: q.when.field, anyOf: [q.when.equals] } : null);
  const kind = ["checkboxGroup", "multiSelect", "multiEmail"].includes(q.type)
    ? q.type + " array"
    : q.type;
  return [
    "`bookingFieldsResponses." + q.slug + "`",
    plain(q.label),
    kind,
    q.required ? "required" : "optional",
    q.options.length ? "choices " + q.options.map(plain).join(", ") : "",
    q.minLength !== undefined ? "minimum length " + q.minLength : "",
    q.maxLength !== undefined ? "maximum length " + q.maxLength : "",
    when ? "only when `" + when.fieldSlug + "` matches " + when.anyOf.map(plain).join(" or ") : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function inputs(e: Listing) {
  const { name, email, attendeePhoneNumber: phone, title, guests, notes } = visitorMap(e);
  const fields = [
    "`attendee.name` · " +
      plain(name.label ?? "Name") +
      " · required" +
      (name.variant === "splitName" && name.lastNameRequired ? " with first and last names" : ""),
    "`attendee.timeZone` · IANA time zone · required",
  ];
  for (const [key, row] of [
    ["attendee.email", email],
    ["attendee.phoneNumber", phone],
    ["title", title],
    ["guests", guests],
    ["notes", notes],
  ] as const) {
    if (!row.hidden)
      fields.push(
        "`" +
          key +
          "` · " +
          plain(row.label ?? key) +
          " · " +
          (row.required ? "required" : "optional") +
          (key === "guests"
            ? " · email array"
            : key === "attendee.phoneNumber"
              ? " · include country code"
              : ""),
      );
  }
  for (const option of e.locationOptions ?? []) {
    const detail =
      option.type === "attendeePhone"
        ? " · supply phone with country code"
        : option.type === "attendeeAddress"
          ? " · supply address"
          : option.type === "attendeeDefined"
            ? " · supply location"
            : "";
    fields.push(
      "\x60location\x60 · " +
        plain(option.label) +
        " · type " +
        option.type +
        " · index " +
        option.index +
        " · version " +
        e.version +
        detail,
    );
  }
  const questions = e.bookingFields.filter((q) => !q.hidden);
  const answers = Object.fromEntries(
    questions
      .filter((q) => q.required && !q.when && !q.showWhen)
      .map((q) => [
        q.slug,
        q.type === "checkbox"
          ? true
          : q.type === "number"
            ? 1
            : ["multiEmail", "multiSelect", "checkboxGroup"].includes(q.type)
              ? ["<value>"]
              : "<value>",
      ]),
  );
  return {
    fields: [...fields, ...questions.map(details)],
    input: {
      ...(e.locationOptions?.length
        ? { location: guestPlace(e.locationOptions[0]!, "<value>", e.version) }
        : {}),
      attendee: {
        name: "<full name>",
        ...(email.required ? { email: "<email>" } : {}),
        ...(phone.required ? { phoneNumber: "<international number>" } : {}),
        timeZone: "<IANA time zone>",
      },
      ...(title.required ? { title: "<topic>" } : {}),
      ...(guests.required ? { guests: ["<guest email>"] } : {}),
      ...(notes.required ? { notes: "<notes>" } : {}),
      ...(Object.keys(answers).length ? { bookingFieldsResponses: answers } : {}),
    },
  };
}

export function meetingDocument(origin: string, path: string, e: Listing): BookingDocument {
  const canonical = origin + path,
    markdown = canonical + ".md";
  const selection = e.privateLinkId ? { privateLinkId: e.privateLinkId } : { eventTypeId: e.id };
  const params = new URLSearchParams({ ...selection, timeZone: "UTC", format: "range" });
  if (!e.oneOff && e.firstDay <= e.lastDay) {
    const end = dayAt(e.firstDay, 13);
    params.set("start", e.firstDay);
    params.set("end", end < e.lastDay ? end : e.lastDay);
  }
  if (e.lengthInMinutesOptions.length) params.set("duration", String(e.lengthInMinutes));
  const slots = origin + apiBase + "/slots?" + params.toString();
  const post = origin + apiBase + (e.bookingProposalCount ? "/proposals" : "/bookings");
  const pending = !!e.bookingProposalCount || !!e.confirmationPolicy;
  const description = [
    lengths(e) + " with " + e.organizerName + ".",
    e.location,
    e.timeZone + ".",
    approval(e),
  ]
    .filter(Boolean)
    .join(" ");
  const { fields, input } = inputs(e);
  const payload = {
    ...selection,
    ...(e.bookingProposalCount ? { starts: ["<UTC start>"] } : { start: "<UTC start>" }),
    ...(e.lengthInMinutesOptions.length ? { lengthInMinutes: e.lengthInMinutes } : {}),
    ...(e.recurrence ? { recurrenceCount: e.recurrence.occurrences } : {}),
    ...input,
  };
  return {
    canonical,
    markdown,
    slots,
    description,
    fields,
    schema: {
      "@context": "https://schema.org",
      "@type": "Service",
      name: e.title,
      url: canonical,
      description,
      provider: {
        "@type": e.mode === "personal" ? "Person" : "Organization",
        name: e.organizerName,
      },
      potentialAction: {
        "@type": "ReserveAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: post,
          httpMethod: "POST",
          encodingType: "application/json",
        },
        result: {
          "@type": "Reservation",
          reservationStatus: "https://schema.org/Reservation" + (pending ? "Pending" : "Confirmed"),
        },
      },
    },
    body:
      [
        "# " + plain(e.title) + " with " + plain(e.organizerName),
        plain(e.description),
        [
          plain(description),
          canonical,
          e.bookBy ? "Choose before " + e.bookBy + "." : "",
          e.oneOff ? "This link offers specific times. Only a listed time may be chosen." : "",
          e.recurrence
            ? "Recurring meeting · " +
              e.recurrence.frequency +
              " · interval " +
              e.recurrence.interval +
              " · up to " +
              e.recurrence.occurrences +
              " occurrences."
            : "",
          e.seated ? "This is a group meeting with limited places." : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
        "## Available times",
        "```http\nGET " + slots + "\n```",
        "Read `data` by date. Use the exact UTC `start` of an available time. The list can change before booking.",
        !e.oneOff
          ? "Adjust start and end to request other host dates. Use timeZone to group results for the visitor."
          : "",
        e.lengthInMinutesOptions.length
          ? "Use the same duration for `duration` and `lengthInMinutes`."
          : "",
        "## Booking fields",
        fields.map((f) => "- " + f).join("\n"),
        "## " + (pending ? "Request a meeting" : "Book a meeting"),
        "Confirm the choice and all answers with the visitor before submitting. Omit answers to questions that do not apply.",
        e.bookingProposalCount
          ? "Choose one to " +
            e.bookingProposalCount +
            " distinct times. A proposal does not reserve them."
          : "",
        "```http\nPOST " +
          post +
          "\nContent-Type: application/json\n\n" +
          JSON.stringify(payload, null, 2) +
          "\n```",
        approval(e) +
          " Keep the private receipt with the visitor. No invitations are sent by this installation.",
      ]
        .filter(Boolean)
        .join("\n\n") + "\n",
  };
}
