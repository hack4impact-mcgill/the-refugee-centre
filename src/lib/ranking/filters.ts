import { isActive } from "@/lib/assignments";
import { availabilityRanges, isCovered } from "./availability";
import type { RankingConfig } from "./config";
import { isSameWeek } from "./time";
import type {
  RankingAssignment,
  RankingShift,
  RankingVolunteer,
} from "./types";

export function noShowCount(assignments: RankingAssignment[]) {
  return assignments.filter(
    ({ status, attendance }) =>
      status === "ACCEPTED" && attendance === "NO_SHOW",
  ).length;
}

/** Whether the volunteer passes every hard filter. Pass only their assignments. */
export function isEligible(
  volunteer: RankingVolunteer,
  assignments: RankingAssignment[],
  shift: RankingShift,
  config: RankingConfig,
) {
  // Holding a spot elsewhere: assigned (offer not sent yet), offered, or
  // accepted. Any of them can clash with this shift or fill the week.
  const active = assignments.filter(({ status }) => isActive(status));

  const isApproved = volunteer.positionIds.includes(shift.positionId);
  const isAvailable = availabilityRanges(shift, config.timeZone).every(
    (range) => isCovered(range, volunteer.availability),
  );
  const speaksAll = shift.requiredLanguages.every((language) =>
    volunteer.languages.includes(language),
  );
  // Any record, e.g. one who turned it down or was taken off it
  const isOnThisShift = assignments.some(({ shiftId }) => shiftId === shift.id);
  const hasOverlap = active.some(
    (assignment) =>
      assignment.shiftId !== shift.id &&
      assignment.shift.startTime < shift.endTime &&
      shift.startTime < assignment.shift.endTime,
  );
  // An ASSIGNED volunteer is about to be sent an offer, so counts as one.
  const hasPendingOffer = assignments.some(
    ({ shiftId, status }) =>
      shiftId !== shift.id && (status === "PENDING" || status === "ASSIGNED"),
  );
  const shiftsThatWeek = active.filter((assignment) =>
    isSameWeek(assignment.shift.startTime, shift.startTime, config.timeZone),
  ).length;

  return (
    isApproved &&
    isAvailable &&
    speaksAll &&
    noShowCount(assignments) < config.maxNoShows &&
    !isOnThisShift &&
    !hasOverlap &&
    !hasPendingOffer &&
    shiftsThatWeek < config.weeklyCap
  );
}
