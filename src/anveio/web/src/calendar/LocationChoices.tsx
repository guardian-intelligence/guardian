import { useId, useState } from "react";
import { Video, MapPin, Phone } from "lucide-react";
import { guestPlace } from "./meetingPlaces";
import type { PublicPlace } from "./model";

export function useLocationChoice(options: PublicPlace[] = [], version = 1) {
  const [picked, select] = useState<number>();
  const [detail, edit] = useState("");
  const current =
    options.length === 1 ? options[0] : picked === undefined ? undefined : options[picked];
  function choose(index?: number) {
    select(index);
    // A phone number, address and guest suggestion have different meanings.
    edit("");
  }
  return {
    options,
    current,
    choose,
    detail,
    edit,
    answer: current ? guestPlace(current, detail, version) : undefined,
    filled: picked !== undefined || !!detail,
  };
}
function Icon({ type }: { type: PublicPlace["type"] }) {
  if (type === "link") return <Video />;
  if (type === "attendeePhone" || type === "phone") return <Phone />;
  return <MapPin />;
}
const question = {
  attendeeAddress: "Address for this meeting",
  attendeePhone: "Number for this call",
  attendeeDefined: "Where would you like to meet?",
};
export function LocationChoices({
  field,
  label,
  preview,
}: {
  field: ReturnType<typeof useLocationChoice>;
  label: string;
  preview: boolean;
}) {
  const name = useId();
  const { current, options, choose, detail, edit } = field;
  const type = current?.type;
  const phone = type === "attendeePhone";
  if (!options.length) return null;
  return (
    <>
      {options.length > 1 && (
        <fieldset className="av-place-options">
          <legend>
            {label} <span className="required">*</span>
          </legend>
          {options.map((o) => (
            <label key={o.index}>
              <input
                type="radio"
                name={name}
                required
                value={o.index}
                checked={current === o}
                onChange={() => choose(o.index)}
              />
              <Icon type={o.type} />
              <span>{o.label}</span>
            </label>
          ))}
        </fieldset>
      )}
      {current?.hidden && <small>Full location details will appear after confirmation.</small>}
      {(type === "attendeeAddress" || type === "attendeeDefined" || phone) && (
        <label>
          {question[type]} <span className="required">*</span>
          <input
            key={current?.index}
            required
            type={phone ? "tel" : "text"}
            maxLength={phone ? 40 : 250}
            value={detail}
            autoComplete={
              preview
                ? "off"
                : phone
                  ? "tel"
                  : type === "attendeeAddress"
                    ? "street-address"
                    : "off"
            }
            onChange={(event) => edit(event.target.value)}
            placeholder={phone ? "+1 202 555 0100" : undefined}
          />
          {phone && <small>Include your country code.</small>}
        </label>
      )}
    </>
  );
}
