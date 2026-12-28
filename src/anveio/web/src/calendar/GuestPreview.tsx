import { pageAttributes, type PageAppearance } from "./appearance";
import { useRef, useState } from "react";
import { Check } from "lucide-react";
import { MeetingSummary, SlotChoice, GuestNotice } from "./BookingCard";
import type { FormSettings } from "./BookingQuestions";
import { publicDefaults } from "./defaultQuestions";
import { publicQuestions } from "./questions";
import { publicPlaces, locationSummary } from "./meetingPlaces";
import { deadline } from "./deadline";
import { GuestFields, useGuestFields } from "./GuestFields";
import { type EventType, type Slot, visibleLocation } from "./model";
import { endOf } from "./time";
import { Modal, TimeFormat, Segments } from "./ui";

type Invitation = FormSettings &
  Pick<
    EventType,
    | "title"
    | "lengthInMinutes"
    | "location"
    | "locations"
    | "description"
    | "descriptionBlocks"
    | "minimumBookingNotice"
    | "hideLocation"
    | "confirmationPolicy"
    | "expiresAt"
  > & { organizerName: string; timeZone: string; options: string[] };
type Props = {
  invitation: Invitation;
  comparison: string;
  avatarUrl: string | undefined;
  appearance: PageAppearance;
  locked: boolean;
  close: () => void;
};

// Only the presentational pieces of the public flow belong here. There is no
// actual link identity, reservation, submission, prefill or WebMCP action.
function PreviewFields({
  invitation,
  zone,
  back,
}: {
  invitation: Invitation;
  zone: string;
  back: () => void;
}) {
  const form = useGuestFields(
    {
      bookingFields: publicQuestions(invitation.bookingFields),
      systemFields: publicDefaults(invitation),
      allowGuests: invitation.allowGuests,
      locationOptions: publicPlaces(invitation),
    },
    zone,
    false,
    undefined,
    true,
  );
  return (
    <section className="av-fields av-guest-form">
      <GuestFields form={form} />
      <GuestNotice />
      <div className="av-actions end">
        <button type="button" className="quiet" onClick={back}>
          Back
        </button>
        <button type="button" className="primary" disabled>
          <Check />
          {invitation.confirmationPolicy ? "Request booking" : "Confirm"}
        </button>
      </div>
    </section>
  );
}
export default function GuestPreview({
  invitation,
  locked,
  appearance,
  avatarUrl,
  comparison,
  close,
}: Props) {
  const [zone, changeZone] = useState((!locked && comparison) || invitation.timeZone);
  const [h24, format] = useState(false);
  const [view, resize] = useState<"Desktop" | "Phone">("Desktop");
  const [choice, pick] = useState<Slot>();
  const panel = useRef<HTMLDivElement>(null);
  const options = invitation.options.map((start) => ({
    start,
    end: endOf(start, invitation.lengthInMinutes),
  }));
  const info = {
    title: invitation.title.trim(),
    description: invitation.description.trim(),
    ...(invitation.descriptionBlocks ? { descriptionBlocks: invitation.descriptionBlocks } : {}),
    location:
      locationSummary(publicPlaces(invitation)) ||
      visibleLocation(invitation.location.trim(), invitation.hideLocation),
    organizerName: invitation.organizerName.trim(),
    ...(avatarUrl ? { avatarUrl } : {}),
    username: "",
    oneOff: true,
    mode: "personal" as const,
    recurrence: null,
    bookBy: deadline(invitation),
    confirmationPolicy: invitation.confirmationPolicy,
    lockTimeZoneToggleOnBookingPage: locked,
  };
  function select(value?: Slot) {
    const previous = choice?.start;
    pick(value);
    requestAnimationFrame(() => {
      const card = panel.current;
      if (!card) return;
      const target = value
        ? card.querySelector<HTMLElement>(".av-preview-title")
        : card.querySelectorAll<HTMLElement>(".av-slot")[
            options.findIndex((s) => s.start === previous)
          ];
      target?.focus({ preventScroll: true });
      if (value) card.closest("dialog")?.scrollTo({ top: 0 });
      else target?.scrollIntoView({ block: "nearest" });
    });
  }
  return (
    <Modal title="Guest preview" close={close} wide>
      <div ref={panel} className="av-guest-preview" data-phone={view === "Phone"}>
        <div className="av-row">
          <p>You can try the form here. No times will be held or booked.</p>
          <Segments
            label="Preview size"
            values={[
              ["Desktop", "Desktop"],
              ["Phone", "Phone"],
            ]}
            value={view}
            choose={resize}
          />
        </div>
        <div
          {...pageAttributes(appearance)}
          className={"av-surface av-booker " + (choice ? "is-form" : "is-short")}
        >
          <div>
            <MeetingSummary
              preview
              info={info}
              choice={choice}
              zone={zone}
              h24={h24}
              duration={invitation.lengthInMinutes}
              changeZone={changeZone}
            />
          </div>
          {choice ? (
            <PreviewFields invitation={invitation} zone={zone} back={() => select()} />
          ) : (
            <section className="av-pick av-stack">
              <div className="av-row">
                <h3>Choose a time</h3>
                <TimeFormat h24={h24} set={format} />
              </div>
              <p>Times shown in {zone.replaceAll("_", " ")}.</p>
              {options.map((slot) => (
                <SlotChoice
                  key={slot.start}
                  zone={zone}
                  slot={slot}
                  h24={h24}
                  showDay
                  oneOff
                  select={() => select(slot)}
                />
              ))}
            </section>
          )}
        </div>
      </div>
    </Modal>
  );
}
