import type { BookInput, EventType, MeetingPlace, PublicPlace, PlaceSelection } from "./model";
import { internationalPhone } from "./defaultQuestions";
import { conflict, invalid, parse } from "./errors";
import { locationChangeSchema } from "./model";

type Settings = Pick<EventType, "locations" | "location" | "hideLocation">;
export const placeNames: Record<MeetingPlace["type"], string> = {
  address: "In person",
  link: "Meeting link",
  phone: "Call the organizer",
  custom: "Meeting place",
  attendeeAddress: "Your address",
  attendeePhone: "Call me",
  attendeeDefined: "I’ll suggest a place",
};
export function hostDetail(p: MeetingPlace) {
  switch (p.type) {
    case "address":
      return p.address;
    case "link":
      return p.link;
    case "phone":
      return p.phone;
    case "custom":
      return p.location;
    default:
      return "";
  }
}
export function publicPlaces({
  locations,
  hideLocation,
}: Pick<Settings, "locations" | "hideLocation">): PublicPlace[] {
  return (locations ?? []).map((p, index) => {
    const show = "public" in p && p.public && !hideLocation && !p.label.trim();
    return {
      index,
      type: p.type,
      label: p.label.trim() || (show ? hostDetail(p) : placeNames[p.type]),
      hidden: "public" in p && !show,
    };
  });
}

export function locationSummary(choices: PublicPlace[]) {
  return choices.map((choice) => choice.label).join(" · ");
}
function safeMeetingURL(text: string) {
  try {
    const url = new URL(text);
    return (
      /^https:\/\//i.test(text) &&
      !/[\s\\]/.test(text) &&
      !!url.hostname &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}
export function changedPlace(input: unknown) {
  const { location } = parse(locationChangeSchema, input);
  if (typeof location === "string") return location;
  if ("address" in location) return location.address;
  if ("phone" in location) {
    if (!internationalPhone(location.phone)) invalid("Include the country code for the call.");
    return location.phone;
  }
  if ("link" in location) {
    if (!safeMeetingURL(location.link))
      invalid("Use a complete https:// meeting link without sign-in details in the address.");
    return location.link;
  }
  return location.location;
}
export function placesIssue(settings: Settings): string {
  const places = settings.locations ?? [];
  if (!places.length) return "";
  if (settings.location.trim()) return "Use one location or a list of choices.";
  if (places.length > 6) return "Offer up to six locations.";
  const visible = new Set<string>();
  const options = publicPlaces(settings);
  for (const [index, p] of places.entries()) {
    const label = options[index]!.label.trim().toLowerCase();
    const detail = hostDetail(p).trim();
    if ("public" in p && !detail) return "Fill in each location.";
    if (/[\r\n\0]/.test(detail + p.label) || detail.length > 250 || p.label.length > 100)
      return "Use one line per location and a short public label.";
    if (p.type === "link" && !safeMeetingURL(detail))
      return "Use a complete https:// meeting link without sign-in details in the address.";
    if (p.type === "phone" && !internationalPhone(detail))
      return "Include the country code on the organizer phone number.";
    if (visible.has(label)) return "Give each choice a different public label.";
    if (detail && options[index]!.hidden && label === detail.toLowerCase())
      return "Use a public label different from the private details.";
    visible.add(label);
  }
  return "";
}

export function guestPlace(choice: PublicPlace, value: string, version: number): PlaceSelection {
  const { index, type } = choice;
  const place = { index, version };
  switch (type) {
    case "attendeeAddress":
      return { ...place, type, address: value };
    case "attendeePhone":
      return { ...place, type, phone: value };
    case "attendeeDefined":
      return { ...place, type, location: value };
    default:
      return { ...place, type };
  }
}
type Resolved = { value: string; preview?: string };
export function resolvePlace(e: EventType, data: BookInput): Resolved {
  const locations = e.locations ?? [],
    selection = data.location;
  if (!locations.length) {
    if (selection) invalid("This meeting does not offer location choices.");
    return e.hideLocation
      ? { value: e.location, preview: "Provided after confirmation" }
      : { value: e.location };
  }
  if (!selection && locations.length !== 1) invalid("Choose a location.");
  const matches = locations.filter((p) => p.type === selection?.type);
  if (selection && selection.index === undefined && matches.length > 1)
    invalid("Select the location by index.");
  if (
    selection &&
    !data.reservationUid &&
    ((selection.version !== undefined && selection.version !== e.version) ||
      (matches.length > 1 && selection.version === undefined))
  )
    conflict("Check the current location choices before booking.");
  const choice =
    selection === undefined
      ? locations[0]
      : selection.index === undefined
        ? matches[0]
        : locations[selection.index];
  if (!choice || (selection && selection.type !== choice.type))
    invalid("Choose a location offered for this meeting.");
  const item = publicPlaces(e)[locations.indexOf(choice)]!;
  if ("public" in choice) {
    const value = hostDetail(choice);
    return item.hidden ? { value, preview: item.label } : { value };
  }
  if (!selection) invalid("Provide the requested location.");
  switch (selection.type) {
    case "attendeeAddress":
      return { value: selection.address };
    case "attendeePhone":
      if (!internationalPhone(selection.phone)) invalid("Include the country code for the call.");
      return { value: selection.phone };
    case "attendeeDefined":
      return { value: selection.location };
    default:
      return invalid("Provide the requested location.");
  }
}
