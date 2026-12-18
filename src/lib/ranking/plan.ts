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
type ShiftToFill = { shift: RankingShift; spots: number };

/** The most alternates a planned shift offers */
const MAX_ALTERNATES = 10;

/**
 * Who a batch puts on a shift, best first, at most its open spots, then the
 * next best who still fit once the whole batch is picked (`alternates`), for
 * swapping in. When fewer than its spots, `requirements` says how many
 * volunteers meet each one in turn.
 */
type PlannedShift = {
  shiftId: string;
  volunteerIds: string[];
  alternates: string[];
  requirements?: RequirementCount[];
};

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
  const byStart = [...shifts].sort(
    (a, b) =>
      a.shift.startTime.getTime() - b.shift.startTime.getTime() ||
      a.shift.id.localeCompare(b.shift.id),
  );
  // Picks only add assignments, so nobody becomes eligible later in the
  // batch: ranking these is enough.
  const byVolunteer = groupByVolunteer(assignments);
  const eligible = new Map(
    shifts.map(({ shift }) => [
      shift.id,
      volunteers.filter((volunteer) =>
        isEligible(
          volunteer,
          byVolunteer.get(volunteer.id) ?? [],
          shift,
          config,
        ),
      ),
    ]),
  );
  // A stable sort, so ties stay earliest first
  const hardestFirst = [...byStart].sort(
    (a, b) =>
      eligible.get(a.shift.id)!.length - eligible.get(b.shift.id)!.length,
  );

  const planned = [...assignments];
  const rank = (shift: RankingShift) =>
    rankVolunteers(eligible.get(shift.id)!, planned, shift, now, config).map(
      ({ volunteerId }) => volunteerId,
    );
  const picks = new Map<string, string[]>();
  for (const { shift, spots } of hardestFirst) {
    const volunteerIds = rank(shift).slice(0, spots);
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
  return byStart.map(({ shift, spots }) => {
    const volunteerIds = picks.get(shift.id)!;
    return {
      shiftId: shift.id,
      volunteerIds,
      alternates: rank(shift).slice(0, MAX_ALTERNATES),
      ...(volunteerIds.length < spots && {
        requirements: requirementCounts(volunteers, planned, shift, config),
      }),
    };
  });
}
