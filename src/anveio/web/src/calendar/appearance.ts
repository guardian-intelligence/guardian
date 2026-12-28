import type { CSSProperties } from "react";
import * as v from "valibot";
export const layouts = ["month", "week", "column"] as const;
export type Layout = (typeof layouts)[number];
export const themeSchema = v.picklist(["system", "light", "dark"]);
const color = v.pipe(v.string(), v.regex(/^#[0-9a-fA-F]{6}$/));

export function luminance(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16);
  const linear = [n >> 16, (n >> 8) & 255, n & 255]
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722;
}
export function contrastRatio(left: string, right: string) {
  const a = luminance(left),
    b = luminance(right);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
// Validate against the dimmest light and brightest dark secondary
// surfaces, as well as the button label. Do not round the threshold.
export function brandContrast(mode: "light" | "dark", hex: string) {
  const surfaces =
    mode === "light" ? ["#ffffff", "#e6f5ef", "#e9ebeb"] : ["#101010", "#17392e", "#303030"];
  return Math.min(...surfaces.map((bg) => contrastRatio(bg, hex)));
}
const brandColors = v.strictObject({
  light: v.pipe(
    color,
    v.check((c) => brandContrast("light", c) >= 4.5, "Choose a darker accent for light pages."),
  ),
  dark: v.pipe(
    color,
    v.check((c) => brandContrast("dark", c) >= 4.5, "Choose a lighter accent for dark pages."),
  ),
});
export const appearanceSchema = v.strictObject({
  theme: themeSchema,
  layouts: v.pipe(
    v.array(v.picklist(layouts)),
    v.minLength(1),
    v.maxLength(3),
    v.check((rows) => new Set(rows).size === rows.length, "Choose different layouts."),
  ),
  cornerStyle: v.picklist(["rounded", "sharp"]),
  brandColors: v.optional(brandColors),
});
export type BookingAppearance = v.InferOutput<typeof appearanceSchema>;
type Preferences = {
  theme: BookingAppearance["theme"];
  bookingAppearance?: BookingAppearance | undefined;
};
export type PageAppearance = Pick<BookingAppearance, "theme" | "brandColors"> & {
  cornerStyle?: BookingAppearance["cornerStyle"];
};
export function appearance(p: Preferences): BookingAppearance {
  return p.bookingAppearance ?? { theme: p.theme, layouts: [...layouts], cornerStyle: "rounded" };
}
export function pageAppearance(p: Preferences): PageAppearance {
  const { theme, brandColors, cornerStyle } = appearance(p);
  return {
    theme,
    ...(brandColors ? { brandColors } : {}),
    ...(cornerStyle === "sharp" ? { cornerStyle } : {}),
  };
}
export function pageAttributes(p: Partial<PageAppearance>) {
  const style = p.brandColors
    ? ({
        "--av-light-brand": p.brandColors.light,
        "--av-dark-brand": p.brandColors.dark,
      } as CSSProperties)
    : undefined;
  return {
    "data-theme": p.theme,
    "data-corners": p.cornerStyle,
    "data-brand": style ? "custom" : undefined,
    style,
  };
}
export function visibleLayouts(
  e: {
    layouts: Layout[];
    inheritLayouts?: boolean | undefined;
    teamId?: string | null | undefined;
  },
  p: Preferences,
) {
  return e.inheritLayouts && !e.teamId ? appearance(p).layouts : e.layouts;
}
