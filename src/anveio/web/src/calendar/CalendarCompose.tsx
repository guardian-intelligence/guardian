import { useOwner24HourTime } from "./ownerClock";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { composeLinks } from "./ical";
import { rangeLabel } from "./time";
import { Toggle } from "./ui";

// Keep guest fields, reminders, notes, attendee lists and booking identifiers
// out of external compose URLs. No request runs until the owner opens a link.
export function CalendarCompose({
  start,
  end,
  zone,
  details,
}: {
  start: string;
  end: string;
  zone: string;
  details?: { title: string; location: string } | undefined;
}) {
  const h24 = useOwner24HourTime();
  const [include, show] = useState(false);
  const title = include && details ? details.title : "Busy";
  const location = include && details ? details.location : "";
  const links = composeLinks({ title, start, end, location, description: "" });
  return (
    <details
      className="av-calendar-compose av-subgroup"
      onToggle={(e) => {
        if (!e.currentTarget.open) show(false);
      }}
    >
      <summary>
        Add to my calendar <ChevronDown />
      </summary>
      <div className="av-stack">
        <div className="av-draft-preview">
          <strong>{title}</strong>
          <p>{rangeLabel(start, end, zone, h24)}</p>
          {location && <p>{location}</p>}
        </div>
        {details && (
          <Toggle
            label={
              details.location ? "Include meeting title and location" : "Include meeting title"
            }
            checked={include}
            onChange={show}
          />
        )}
        <small>
          Opening a provider sends the details shown above in the URL. Review and save there. No
          guests are added. Later changes need a manual update.
        </small>
        <div className="av-actions">
          <a className="av-btn" href={links.google} target="_blank" rel="noreferrer">
            Google
          </a>
          <a className="av-btn" href={links.outlook} target="_blank" rel="noreferrer">
            Outlook
          </a>
          <a className="av-btn" href={links.office} target="_blank" rel="noreferrer">
            Office 365
          </a>
        </div>
      </div>
    </details>
  );
}
