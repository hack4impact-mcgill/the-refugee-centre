import type { RankingConfig } from "./config";
import {
  groupByVolunteer,
  isEligible,
  requirementCounts,
  type RequirementCount,
} from "./filters";
import { rankVolunteers } from "./rank";
import type {
  RankingAssignment,
  RankingShift,
  RankingVolunteer,
} from "./types";

/** A shift to fill, and how many of its spots are open */
export type ShiftToFill = { shift: RankingShift; spots: number };

/** The most alternates a planned shift offers */
export const MAX_ALTERNATES = 10;

/**
 * Who a batch puts on a shift, best first, at most its open spots, then the
 * next best who still fit once the whole batch is picked (`alternates`), for
 * swapping in. When fewer than its spots, `requirements` says how many
 * volunteers meet each one in turn.
 */
export type PlannedShift = {
  shiftId: string;
  volunteerIds: string[];
  alternates: string[];
  requirements?: RequirementCount[];
};

const byStart = (a: ShiftToFill, b: ShiftToFill) =>
  a.shift.startTime.getTime() - b.shift.startTime.getTime() ||
  a.shift.id.localeCompare(b.shift.id);

/**
 * Fills several shifts at once, with the same rules as one at a time. The
 * shift with the fewest eligible volunteers picks first (earliest first on a
 * tie), so a busy shift doesn't take a scarce one's only candidates. Each
 * volunteer picked counts as ASSIGNED to that shift for the ones after it, as
 * accepting the batch saves them: it clashes and counts toward the weekly
 * cap, but isn't an offer waiting, so one volunteer can take several shifts
 * in a batch. `assignments` should hold what `rankVolunteers` needs, for
 * every shift. Returned earliest first.
 */
export function planAssignments(
  volunteers: RankingVolunteer[],
  assignments: RankingAssignment[],
  shifts: ShiftToFill[],
  now: Date,
  config: RankingConfig,
): PlannedShift[] {
  const byVolunteer = groupByVolunteer(assignments);
  const eligibleCount = new Map(
    shifts.map(({ shift }) => [
      shift.id,
      volunteers.filter((volunteer) =>
        isEligible(
          volunteer,
          byVolunteer.get(volunteer.id) ?? [],
          shift,
          config,
        ),
      ).length,
    ]),
  );
  const hardestFirst = [...shifts].sort(
    (a, b) =>
      eligibleCount.get(a.shift.id)! - eligibleCount.get(b.shift.id)! ||
      byStart(a, b),
  );

  const planned = [...assignments];
  const picks = new Map<string, string[]>();
  for (const { shift, spots } of hardestFirst) {
    const volunteerIds = rankVolunteers(volunteers, planned, shift, now, config)
      .slice(0, spots)
      .map(({ volunteerId }) => volunteerId);
    picks.set(shift.id, volunteerIds);
    for (const volunteerId of volunteerIds) {
      planned.push({
        volunteerId,
        shiftId: shift.id,
        status: "ASSIGNED",
        attendance: "UNMARKED",
        shift: { startTime: shift.startTime, endTime: shift.endTime },
        inBatch: true,
      });
    }
  }

  // Against the whole batch, which leaves out the shift's own picks too (they
  // are on it already)
  return [...shifts].sort(byStart).map(({ shift, spots }) => {
    const volunteerIds = picks.get(shift.id)!;
    return {
      shiftId: shift.id,
      volunteerIds,
      alternates: rankVolunteers(volunteers, planned, shift, now, config)
        .slice(0, MAX_ALTERNATES)
        .map(({ volunteerId }) => volunteerId),
      ...(volunteerIds.length < spots && {
        requirements: requirementCounts(volunteers, planned, shift, config),
      }),
    };
  });
}
