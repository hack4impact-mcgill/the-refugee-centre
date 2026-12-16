import type {
  AssignmentStatus,
  Language,
  ShiftLocation,
} from "@/generated/prisma/enums";
import { availabilityRanges, isCovered } from "@/lib/ranking/availability";
import { RANKING_CONFIG } from "@/lib/ranking/config";
import type { AvailabilityWindow } from "@/lib/ranking/types";

/**
 * Statuses that hold one of a shift's spots: assigned (offer not sent yet),
 * offered and awaiting a reply, or accepted. A shift's preferred number of
 * volunteers can't go below how many it has.
 */
export const ACTIVE_STATUSES = [
  "ASSIGNED",
  "PENDING",
  "ACCEPTED",
] as const satisfies AssignmentStatus[];

export type ActiveStatus = (typeof ACTIVE_STATUSES)[number];

export function isActive(status: AssignmentStatus): status is ActiveStatus {
  return (ACTIVE_STATUSES as readonly AssignmentStatus[]).includes(status);
}

/**
 * Statuses the shift popup lists, in the order its status menu offers them.
 * WITHDRAWN means an admin took the volunteer off the shift, so they're left
 * out (and can be assigned again).
 */
export const SHOWN_STATUSES = [
  "ASSIGNED",
  "PENDING",
  "ACCEPTED",
  "REJECTED",
  "EXPIRED",
  "CANCELLED_BY_VOLUNTEER",
] as const satisfies AssignmentStatus[];

export type ShownStatus = (typeof SHOWN_STATUSES)[number];

/** A volunteer on a shift, as GET /api/shifts/[id]/assignments lists them */
export type AssignmentRecord = {
  volunteerId: string;
  name: string;
  languages: Language[];
  status: ShownStatus;
};

/**
 * What POST and DELETE /api/shifts/[id]/assignments, and PATCH on one
 * volunteer's assignment, return
 */
export type AssignmentsResult = {
  assignments: AssignmentRecord[];
  /**
   * The shift's preferred number of volunteers, raised when assigning (or a
   * status change) took it past what was saved.
   */
  volunteersNeeded: number;
};

/**
 * A shift with volunteers whose offer email isn't sent yet (ASSIGNED), open
 * spots, or both, as GET /api/offers lists them
 */
export type UnsentShift = {
  id: string;
  /** ISO dates */
  start: string;
  end: string;
  allDay: boolean;
  position: string;
  location: ShiftLocation;
  address: string | null;
  volunteers: { id: string; name: string; email: string }[];
  /** Spots no volunteer holds (see `ACTIVE_STATUSES`) */
  openSpots: number;
};

/**
 * Statuses the status menu offers. ASSIGNED isn't one: only sending the
 * offer email moves a volunteer on from it, and nothing moves them back.
 */
export const MENU_STATUSES = SHOWN_STATUSES.filter(
  (status) => status !== "ASSIGNED",
);

/** A volunteer the shift popup can assign */
export type VolunteerOption = {
  id: string;
  name: string;
  languages: Language[];
  positionIds: string[];
  availability: AvailabilityWindow[];
};

/**
 * What GET /api/shifts/[id]/suggestions returns: volunteers to fill the
 * shift's open spots, best first. Only their order, so how they rank (and
 * their attendance) stays on the server.
 */
export type Suggestions = { volunteerIds: string[] };

/** The status pill beside a volunteer, and the colour of their avatar */
export const STATUS_STYLES: Record<
  ShownStatus,
  { label: string; pill: string; avatar: string }
> = {
  ASSIGNED: {
    label: "Assigned",
    pill: "border-orange-400 bg-orange-200 text-orange-700",
    avatar: "bg-orange-400",
  },
  PENDING: {
    label: "Pending",
    pill: "border-yellow-400 bg-yellow-200 text-yellow-700",
    avatar: "bg-yellow-400",
  },
  ACCEPTED: {
    label: "Accepted",
    pill: "border-green-400 bg-green-200 text-green-700",
    avatar: "bg-green-400",
  },
  REJECTED: {
    label: "Rejected",
    pill: "border-red-400 bg-red-200 text-red-700",
    avatar: "bg-red-400",
  },
  EXPIRED: {
    label: "Expired",
    pill: "border-sandstone-400 bg-sandstone-200 text-sandstone-700",
    avatar: "bg-sandstone-400",
  },
  CANCELLED_BY_VOLUNTEER: {
    label: "Cancelled",
    pill: "border-red-400 bg-red-200 text-red-700",
    avatar: "bg-red-400",
  },
};

/** "1 volunteer", "3 volunteers" */
export function volunteerCount(count: number) {
  return `${count} ${count === 1 ? "volunteer" : "volunteers"}`;
}

/** E.g. "RK" for "Rei Kong", "A" for "Amara" */
export function initialsOf(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? words[words.length - 1][0] : "";
  return (first + last).toUpperCase();
}

/**
 * A check of why a volunteer doesn't fit `shift` (not approved for its
 * position, missing a required language, or not available then), returning
 * null when they do. Only a hint: admins can still assign them. The shift's
 * times are worked out once, so the check is cheap to run per volunteer.
 */
export function fitCheckFor(shift: {
  position: { id: string; name: string } | null;
  requiredLanguages: Language[];
  start: Date;
  end: Date;
  allDay: boolean;
}) {
  // The same check the ranking makes (none for an all-day shift)
  const ranges = availabilityRanges(
    { startTime: shift.start, endTime: shift.end, allDay: shift.allDay },
    RANKING_CONFIG.timeZone,
  );

  return (volunteer: VolunteerOption): string | null => {
    if (shift.position && !volunteer.positionIds.includes(shift.position.id)) {
      return `Not approved for ${shift.position.name}`;
    }
    const missing = shift.requiredLanguages.filter(
      (language) => !volunteer.languages.includes(language),
    );
    if (missing.length) return `Doesn't speak ${missing.join(", ")}`;
    if (!ranges.every((range) => isCovered(range, volunteer.availability))) {
      return "Not available at this time";
    }
    return null;
  };
}
