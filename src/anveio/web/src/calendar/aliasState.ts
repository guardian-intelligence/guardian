import { type EventType, type PrivateLink, privatePath } from "./model";
import { deadline } from "./deadline";
import { iso } from "./time";

// An alias cannot stay open past its parent or the last offered time.
// Pausing an event is reversible and is separate from link expiration.
export function privateState(e: EventType, link: PrivateLink, now: number) {
  const close = deadline({ ...e, options: link.timeOptions?.starts }, link);
  const used = link.maxUsageCount !== -1 && link.uses >= link.maxUsageCount;
  const expired = !!close && close <= iso(now);
  return { close, used, expired, isExpired: used || expired };
}

export function aliasDetails(
  e: EventType,
  link: PrivateLink,
  now: number,
  origin = "https://anveio.com",
) {
  return {
    ...link,
    version: link.version ?? 1,
    linkId: link.id,
    usageCount: link.uses,
    bookingUrl: origin + privatePath(link.id),
    isExpired: privateState(e, link, now).isExpired,
  };
}
