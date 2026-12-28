import { useRef } from "react";
import {
  appearance,
  brandContrast,
  layouts,
  pageAttributes,
  type BookingAppearance,
  type Layout,
} from "./appearance";
import type { Profile } from "./model";
import { ErrorLine, Segments, Toggle } from "./ui";

const label = { month: "Month", week: "Week", column: "Column" };
const themes = [
  ["system", "System"],
  ["light", "Light"],
  ["dark", "Dark"],
] as const;
const modes = ["light", "dark"] as const;
type Colors = NonNullable<BookingAppearance["brandColors"]>;
const initialColors: Colors = { light: "#07634b", dark: "#8de1c2" };
function valid(hex: string) {
  return /^#[0-9a-f]{6}$/i.test(hex);
}
export function usableColors({ brandColors }: BookingAppearance) {
  return (
    !brandColors ||
    modes.every((mode) => valid(brandColors[mode]) && brandContrast(mode, brandColors[mode]) >= 4.5)
  );
}
export function LayoutPicker({
  value,
  change,
}: {
  value: Layout[];
  change: (next: Layout[]) => void;
}) {
  return (
    <div className="av-stack">
      <div className="av-layout-options" role="group" aria-label="Available layouts">
        {layouts.map((l) => {
          const active = value.includes(l);
          return (
            <label key={l}>
              <input
                type="checkbox"
                disabled={active && value.length === 1}
                checked={active}
                onChange={(ev) =>
                  change(ev.target.checked ? [...value, l] : value.filter((x) => x !== l))
                }
              />
              {label[l]}
            </label>
          );
        })}
      </div>
      <label>
        Default view
        <select
          value={value[0]}
          onChange={(ev) => {
            const picked = ev.target.value as Layout;
            change([picked, ...value.filter((x) => x !== picked)]);
          }}
        >
          {value.map((l) => (
            <option value={l} key={l}>
              {label[l]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function Sample({ value }: { value: BookingAppearance }) {
  const first = value.layouts[0]!;
  // Incomplete text in the hex input must never become a CSS property.
  const { brandColors: _colors, ...defaults } = value;
  return (
    <div className="av-look" {...pageAttributes(usableColors(value) ? value : defaults)}>
      <div className="av-surface">
        <div className="av-stack">
          <strong>Booking page preview</strong>
          <small>
            {value.layouts.map((l) => label[l]).join(" · ")}
            <br />
            {label[first]} opens first
          </small>
          <span className="av-look-accent" aria-hidden="true">
            Confirm
          </span>
        </div>
        <div className={"av-look-grid " + first} aria-hidden="true">
          {first === "month"
            ? Array.from({ length: 21 }, (_, i) => (
                <span key={i} className={i === 9 ? "av-look-accent" : ""}>
                  {i + 1}
                </span>
              ))
            : Array.from({ length: 3 }, (_, index) => (
                <div key={index}>
                  <small>{["Mon", "Tue", "Wed"][index]}</small>
                  {[9, 10, 11].map((time) => (
                    <span key={time} className={time === 10 && index === 1 ? "av-look-accent" : ""}>
                      {time}:00
                    </span>
                  ))}
                </div>
              ))}
        </div>
      </div>
    </div>
  );
}

export function LinkLayouts({
  profile,
  value,
  inherit,
  personal,
  update,
}: {
  profile: Pick<Profile, "theme" | "bookingAppearance">;
  value: Layout[];
  inherit: boolean;
  personal: boolean;
  update: (patch: { layouts: Layout[]; inheritLayouts: boolean }) => void;
}) {
  const defaults = appearance(profile);
  const custom = useRef<Layout[] | null>(null);
  return (
    <>
      <h3>Layouts</h3>
      {personal && (
        <Toggle
          label="Use account layouts"
          hint="Follow the layouts and default view in Settings."
          checked={inherit}
          onChange={(inheritLayouts) => {
            if (inheritLayouts) custom.current = value;
            update({
              inheritLayouts,
              layouts: inheritLayouts ? value : (custom.current ?? [...defaults.layouts]),
            });
          }}
        />
      )}
      {(!personal || !inherit) && (
        <LayoutPicker
          value={value}
          change={(layouts) => update({ layouts, inheritLayouts: false })}
        />
      )}
      {personal && <Sample value={{ ...defaults, layouts: inherit ? defaults.layouts : value }} />}
    </>
  );
}

function Accent({
  mode,
  color,
  change,
}: {
  mode: (typeof modes)[number];
  color: string;
  change: (color: string) => void;
}) {
  const title = mode === "light" ? "Light pages" : "Dark pages";
  const ratio = valid(color) ? brandContrast(mode, color) : 0;
  return (
    <div className="av-color-entry">
      <label>
        {title}
        <input
          type="text"
          autoComplete="off"
          spellCheck={false}
          maxLength={7}
          value={color}
          aria-invalid={ratio < 4.5}
          onChange={(ev) => change(ev.target.value)}
        />
      </label>
      <input
        type="color"
        aria-label={"Pick color for " + title.toLowerCase()}
        value={valid(color) ? color : initialColors[mode]}
        onChange={(ev) => change(ev.target.value)}
      />
      {ratio < 4.5 ? (
        <ErrorLine>
          {!ratio
            ? "Use a six-digit hex color such as " + initialColors[mode] + "."
            : "Choose a " +
              (mode === "light" ? "darker" : "lighter") +
              " color for at least 4.5:1 contrast."}
        </ErrorLine>
      ) : (
        <small>Minimum contrast {(Math.floor(ratio * 100) / 100).toFixed(2)}:1</small>
      )}
    </div>
  );
}

export function AppearanceSettings({
  dashboard,
  settings,
  change,
  dashboardChange,
}: {
  dashboard: Profile["theme"];
  settings: BookingAppearance;
  change: (settings: BookingAppearance) => void;
  dashboardChange: (theme: Profile["theme"]) => void;
}) {
  const { brandColors, ...defaults } = settings;
  return (
    <>
      <h2 className="av-subheading">Appearance</h2>
      <div className="av-row av-theme-row">
        <strong>Dashboard theme</strong>
        <Segments
          label="Dashboard theme"
          values={themes}
          value={dashboard}
          choose={dashboardChange}
        />
      </div>
      <div className="av-row av-theme-row">
        <strong>Booking page theme</strong>
        <Segments
          label="Booking page theme"
          values={themes}
          value={settings.theme}
          choose={(theme) => change({ ...settings, theme })}
        />
      </div>
      <div className="av-row av-theme-row">
        <strong>Corners</strong>
        <Segments
          label="Corner style"
          values={[
            ["rounded", "Rounded"],
            ["sharp", "Sharp"],
          ]}
          value={settings.cornerStyle}
          choose={(cornerStyle) => change({ ...settings, cornerStyle })}
        />
      </div>
      <Toggle
        label="Custom brand colors"
        checked={!!brandColors}
        onChange={(custom) =>
          change(custom ? { ...defaults, brandColors: initialColors } : defaults)
        }
      />
      {brandColors && (
        <div className="av-dates">
          {modes.map((mode) => (
            <Accent
              key={mode}
              mode={mode}
              color={brandColors[mode]}
              change={(color) =>
                change({ ...settings, brandColors: { ...brandColors, [mode]: color } })
              }
            />
          ))}
        </div>
      )}
      <div>
        <strong>Booking layouts</strong>
        <p>
          Guests can switch between enabled views. Personal links can override these settings.
          One-off invites always list the times you choose.
        </p>
      </div>
      <LayoutPicker
        value={settings.layouts}
        change={(layouts) => change({ ...settings, layouts })}
      />
      <Sample value={settings} />
      {!usableColors(settings) && <small>Previewing default colors until both colors pass.</small>}
    </>
  );
}
