import type { AssignmentStatus, Language } from "@/generated/prisma/enums";
import { RANKING_CONFIG } from "@/lib/ranking/config";
import { isCovered } from "@/lib/ranking/filters";
import { shiftTimeRanges } from "@/lib/ranking/time";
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
 * Statuses the shift popup lists. WITHDRAWN means an admin took the volunteer
 * off the shift, so they're left out (and can be assigned again).
 */
export type ShownStatus = Exclude<AssignmentStatus, "WITHDRAWN">;

/** A volunteer on a shift, as GET /api/shifts/[id]/assignments lists them */
export type AssignmentRecord = {
  volunteerId: string;
  name: string;
  languages: Language[];
  status: ShownStatus;
};

/** What POST and DELETE /api/shifts/[id]/assignments return */
export type AssignmentsResult = {
  assignments: AssignmentRecord[];
  /**
   * The shift's preferred number of volunteers, raised when assigning took
   * it past what was saved.
   */
  volunteersNeeded: number;
};

/** A volunteer the shift popup can assign */
export type VolunteerOption = {
  id: string;
  name: string;
  languages: Language[];
  positionIds: string[];
  availability: AvailabilityWindow[];
};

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

/** E.g. "RK" for "Rei Kong" */
export function initialsOf(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1 ? [words[0][0], words.at(-1)![0]] : [words[0]?.[0] ?? ""];
  return letters.join("").toUpperCase();
}

/**
 * Why a volunteer doesn't fit a shift (not approved for its position, missing
 * a required language, or not available then), or null when they do. Only a
 * hint: admins can still assign them.
 */
export function fitProblem(
  volunteer: VolunteerOption,
  shift: {
    position: { id: string; name: string } | null;
    requiredLanguages: Language[];
    start: Date;
    end: Date;
    allDay: boolean;
  },
) {
  if (shift.position && !volunteer.positionIds.includes(shift.position.id)) {
    return `Not approved for ${shift.position.name}`;
  }
  const missing = shift.requiredLanguages.filter(
    (language) => !volunteer.languages.includes(language),
  );
  if (missing.length) return `Doesn't speak ${missing.join(", ")}`;
  // Availability is by time of day, which an all-day shift doesn't have.
  if (!shift.allDay) {
    const ranges = shiftTimeRanges(
      {
        id: "",
        positionId: shift.position?.id ?? "",
        requiredLanguages: shift.requiredLanguages,
        startTime: shift.start,
        endTime: shift.end,
      },
      RANKING_CONFIG.timeZone,
    );
    if (!ranges.every((range) => isCovered(range, volunteer.availability))) {
      return "Not available at this time";
    }
  }
  return null;
}
