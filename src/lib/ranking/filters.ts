import { isActive } from "@/lib/assignment-status";
import { availabilityRanges, isCovered } from "./availability";
import type { RankingConfig } from "./config";
import { isSameWeek } from "./time";
import type {
  RankingAssignment,
  RankingShift,
  RankingVolunteer,
} from "./types";

/** Each volunteer's assignments, by their id */
export function groupByVolunteer(assignments: RankingAssignment[]) {
  const byVolunteer = new Map<string, RankingAssignment[]>();
  for (const assignment of assignments) {
    const own = byVolunteer.get(assignment.volunteerId) ?? [];
    own.push(assignment);
    byVolunteer.set(assignment.volunteerId, own);
  }
  return byVolunteer;
}

/**
 * Whether a volunteer's free-text status marks them inactive, which leaves
 * them out of auto-assign. Any other status, or none, counts as active.
 */
export function isInactive(status: string | null) {
  return status?.trim().toLowerCase() === "inactive";
}

export function noShowCount(assignments: RankingAssignment[]) {
  return assignments.filter(
    ({ status, attendance }) =>
      status === "ACCEPTED" && attendance === "NO_SHOW",
  ).length;
}

/**
 * The hard filters, in the order a breakdown of why nobody fits lists them
 * (see `requirementCounts`)
 */
export const REQUIREMENTS = [
  "position",
  "languages",
  "availability",
  "noShows",
  "notOnShift",
  "noOverlap",
  "noPendingOffer",
  "weeklyCap",
] as const;

export type Requirement = (typeof REQUIREMENTS)[number];

/** How many volunteers there are, then how many meet each requirement in turn */
export type RequirementCount = {
  requirement: "volunteers" | Requirement;
  count: number;
};

/** Which hard filters the volunteer passes. Pass only their assignments. */
export function meetsRequirements(
  volunteer: RankingVolunteer,
  assignments: RankingAssignment[],
  shift: RankingShift,
  config: RankingConfig,
): Record<Requirement, boolean> {
  // A spot held elsewhere, offered or not, can clash with this shift or fill
  // the week.
  const active = assignments.filter(({ status }) => isActive(status));

  // Any record, e.g. one who turned it down or was taken off it
  const isOnThisShift = assignments.some(({ shiftId }) => shiftId === shift.id);
  const hasOverlap = active.some(
    (assignment) =>
      assignment.shiftId !== shift.id &&
      assignment.shift.startTime < shift.endTime &&
      shift.startTime < assignment.shift.endTime,
  );
  // An ASSIGNED volunteer is about to be sent an offer, so counts as one,
  // unless it was picked in this batch: those offers go out together.
  const hasPendingOffer = assignments.some(
    ({ shiftId, status, inBatch }) =>
      shiftId !== shift.id &&
      !inBatch &&
      (status === "PENDING" || status === "ASSIGNED"),
  );
  const shiftsThatWeek = active.filter((assignment) =>
    isSameWeek(assignment.shift.startTime, shift.startTime, config.timeZone),
  ).length;

  return {
    position: volunteer.positionIds.includes(shift.positionId),
    languages: shift.requiredLanguages.every((language) =>
      volunteer.languages.includes(language),
    ),
    availability: availabilityRanges(shift, config.timeZone).every((range) =>
      isCovered(range, volunteer.availability),
    ),
    noShows: noShowCount(assignments) < config.maxNoShows,
    notOnShift: !isOnThisShift,
    noOverlap: !hasOverlap,
    noPendingOffer: !hasPendingOffer,
    weeklyCap: shiftsThatWeek < config.weeklyCap,
  };
}

/** Whether the volunteer passes every hard filter. Pass only their assignments. */
export function isEligible(
  volunteer: RankingVolunteer,
  assignments: RankingAssignment[],
  shift: RankingShift,
  config: RankingConfig,
) {
  const met = meetsRequirements(volunteer, assignments, shift, config);
  return REQUIREMENTS.every((requirement) => met[requirement]);
}

/**
 * How many volunteers meet the first requirement, the first two, and so on
 * (in `REQUIREMENTS` order), to explain why nobody fits a shift. Counts only,
 * never who.
 */
export function requirementCounts(
  volunteers: RankingVolunteer[],
  assignments: RankingAssignment[],
  shift: RankingShift,
  config: RankingConfig,
): RequirementCount[] {
  const byVolunteer = groupByVolunteer(assignments);
  let remaining = volunteers.map((volunteer) =>
    meetsRequirements(
      volunteer,
      byVolunteer.get(volunteer.id) ?? [],
      shift,
      config,
    ),
  );
  return [
    { requirement: "volunteers", count: remaining.length },
    ...REQUIREMENTS.map((requirement) => {
      remaining = remaining.filter((met) => met[requirement]);
      return { requirement, count: remaining.length };
    }),
  ];
}
