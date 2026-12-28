/** Stable codes keep the organizer's explanation separate from calendar content. */
export const restrictionLabels = {
  PAST: "The time has already passed",
  DISABLED: "The link is paused",
  EXPIRED: "The link has expired",
  CONSUMED: "The one-off invite has already been accepted",
  NOT_OFFERED: "This is not one of the offered times",
  WINDOW: "Outside the booking window",
  NOTICE: "Too little advance notice",
  HOURS: "Outside working hours",
  DATE_OVERRIDE: "Outside the hours set for this date",
  INTERVAL: "Off the start-time grid",
  FIRST_ONLY: "Only the first time of the day is shown",
  LINK_LIMIT: "The link’s booking limit has been reached",
  DURATION_LIMIT: "The link’s duration limit has been reached",
  HOST_LIMIT: "The workspace booking limit has been reached",
  TEAM_LIMIT: "The team booking limit has been reached",
  MEMBER_LIMIT: "The host’s booking limit has been reached",
  POOL_LIMIT: "The host has reached the round-robin pool limit",
  EVENT: "A published event overlaps this time",
  AWAY: "The host is out of office",
  BUSY: "A blocked time overlaps this meeting",
  CALENDAR: "A connected calendar is busy",
  COVERAGE: "Refresh the imported calendar to check this date",
  CONFLICT: "A booking overlaps this meeting",
  BUFFER: "A meeting buffer overlaps this time",
  HOLD: "Another guest is holding this time",
  PROPOSAL: "Another invitation has reserved this time",
  CAPACITY: "This time has no seats left",
  OTHER_HOST: "This session is assigned to another host",
} as const;
export type Restriction = keyof typeof restrictionLabels;
export type HostOverride = {
  hostId: string;
  allowConflicts: boolean;
  allowBookingOutOfBounds: boolean;
  skipBookingLimits: boolean;
};
export type StaffChoice = {
  hostId: string;
  override?: HostOverride | undefined;
  expectedOverrides?: Restriction[] | undefined;
};
export type HostCheck = {
  id: string;
  name: string;
  available: boolean;
  restrictions: Restriction[];
  bypassed: Restriction[];
};
export type InviteCheck = {
  start: string;
  available: boolean;
  withinHours: boolean;
  restrictions: Restriction[];
};
export type CheckResult = {
  start: string;
  end: string;
  available: boolean;
  hosts: HostCheck[];
  selected: string[];
};
export type AvailabilityOverride = {
  id: string;
  bookingUid: string;
  actorName: string;
  hostName: string;
  actingAsAdmin: boolean;
  restrictions: Restriction[];
  calendarProviders: string[];
  createdAt: string;
  state: "applied";
  start: string;
};

export function canBypass(code: Restriction, policy: HostOverride) {
  switch (code) {
    case "HOURS":
    case "INTERVAL":
    case "DATE_OVERRIDE":
    case "NOTICE":
    case "FIRST_ONLY":
      return true;
    case "WINDOW":
      return policy.allowBookingOutOfBounds;
    case "LINK_LIMIT":
    case "DURATION_LIMIT":
    case "HOST_LIMIT":
    case "TEAM_LIMIT":
    case "MEMBER_LIMIT":
    case "POOL_LIMIT":
      return policy.skipBookingLimits;
    case "BUFFER":
    case "BUSY":
    case "CALENDAR":
      return policy.allowConflicts;
    default:
      return false;
  }
}

/** Owner-only projection. The public guest receipt is never needed here. */
export type InviteStatus = {
  alternatives?: import("./model").AlternativeTimes[];
  id: string;
  version: number;
  title: string;
  lengthInMinutes: number;
  timeZone: string;
  holdOptions: boolean;
  fixedZone: boolean;
  canReuse: boolean;
  deadline: string | null;
  state: "open" | "paused" | "expired" | "used" | "reschedule" | import("./model").Status;
  options: InviteCheck[];
  booking?: { uid: string; name: string; guestTimeZone: string; start: string; end: string };
};

export type SuggestedTimes = {
  timeZone: string;
  scheduleTimeZone: string;
  starts: string[];
  recommended: string[];
  incomplete: boolean;
};
