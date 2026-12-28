import * as v from "valibot";
import { idSchema, int, line, notes } from "./model";

export const categories = [
  "barbers",
  "medical",
  "coaching",
  "consulting",
  "lessons",
  "pets",
  "sports",
  "dance",
  "social",
  "online-services",
  "saas",
  "home-services",
  "other",
] as const;
export type Category = (typeof categories)[number];
export const categoryNames: Record<Category, string> = {
  barbers: "Hair & beauty",
  medical: "Health & wellness",
  coaching: "Coaching",
  consulting: "Consulting",
  lessons: "Lessons & tutoring",
  pets: "Pet services",
  sports: "Sports",
  dance: "Dance",
  social: "Social & experiences",
  "online-services": "Online services",
  saas: "Software",
  "home-services": "Home & auto",
  other: "Other",
};
export const timeFrames = ["today", "tomorrow", "this_week"] as const;
export const dayParts = ["morning", "afternoon", "evening"] as const;
export const sorts = ["recommended", "cheapest", "soonest", "duration"] as const;
const subcategory = v.pipe(line(64, 0), v.regex(/^[a-z0-9-]*$/));
export const listingSchema = v.strictObject({
  eventTypeId: idSchema,
  category: v.picklist(categories),
  subcategory: v.optional(subcategory, ""),
  headline: v.optional(line(120, 0), ""),
  description: v.optional(notes, ""),
  online: v.optional(v.boolean(), false),
  city: v.optional(line(80, 0), ""),
  neighborhood: v.optional(line(80, 0), ""),
  postalCode: v.optional(line(16, 0), ""),
  priceInCents: v.optional(v.nullable(int(0, 100000000)), null),
  newClientDiscountPercent: v.optional(v.nullable(int(1, 100)), null),
});
export type ListingDraft = v.InferOutput<typeof listingSchema>;
export type Service = ListingDraft & {
  id: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};
export type Card = {
  listingId: string;
  title: string;
  service: string;
  provider: string;
  description: string;
  category: Category;
  subcategory: string | null;
  city: string | null;
  neighborhood: string | null;
  online: boolean;
  durationMinutes: number;
  priceInCents: number | null;
  price: string;
  newClientDiscountPercent: number | null;
  currency: "USD";
  rating: null;
  reviewCount: number;
  verified: false;
  username: string;
  timeZone: string;
  path: string;
  bookingUrl: string;
  pageUrl: string;
  nextAvailableChecked?: boolean;
  nextAvailableSlot?: string | null;
  nextAvailableSlotLocal?: string | null;
  nextAvailableSlotTimeZone?: string;
};
export type Results = {
  totalMatches: number;
  results: Card[];
  areaNeeded?: boolean;
  areaNotFound?: boolean;
  searchedArea?: string;
  widenedFrom?: string;
  broadenedFrom?: { query: string; subcategory: string };
  areaSource?: "named";
  webBusinesses: never[];
};
export type LocalDirectory = {
  areas: string[];
  neighborhoods: string[];
  categories: { id: Category; count: number }[];
  total: number;
  online: number;
};
export const demandSchema = v.strictObject({
  service: line(80),
  category: v.picklist(categories),
  subcategory: v.optional(subcategory, ""),
  searchedArea: v.optional(line(120, 0), ""),
});
export type Demand = v.InferOutput<typeof demandSchema> & {
  id: string;
  createdAt: string;
  expiresAt: string;
};
export type DemandReview = Demand & { matches: Card[] };
export interface DiscoverState {
  services: Service[];
  serviceFavorites: { id: string; createdAt: string }[];
  serviceRequests: Demand[];
}
export function dollars(cents: number | null) {
  return cents === null
    ? "Price on request"
    : cents === 0
      ? "Free"
      : new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: "USD",
          minimumFractionDigits: cents % 100 ? 2 : 0,
        }).format(cents / 100);
}
export type Offer = { listingId: string; version: number } & Pick<
  Service,
  "priceInCents" | "newClientDiscountPercent"
>;
