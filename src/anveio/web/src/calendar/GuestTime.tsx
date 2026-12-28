import { Globe2 } from "lucide-react";
import { rangeLabel } from "./time";

type When = { start: string; end: string };

export function guestTime({ start, end }: When, guest: string, host: string, h24: boolean) {
  if (!guest || guest === host) return "";
  return "Guest time · " + guest.replaceAll("_", " ") + " · " + rangeLabel(start, end, guest, h24);
}

export function GuestTime({
  meeting,
  guest,
  host,
  h24,
}: {
  meeting: When;
  guest: string;
  host: string;
  h24: boolean;
}) {
  const title = guestTime(meeting, guest, host, h24);
  return title ? (
    <small className="av-guest-time" title={title}>
      <Globe2 aria-hidden="true" />
      <span>
        Guest time · {guest.replaceAll("_", " ")} ·{" "}
        {rangeLabel(meeting.start, meeting.end, guest, h24, "compact")}
      </span>
    </small>
  ) : null;
}
