import "server-only";

import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import {
  ACTIVE_STATUSES,
  type AssignmentRecord,
  type AssignmentsResult,
  type AutoAssignShift,
  type ShownStatus,
  type Suggestions,
  type UnsentShift,
  type VolunteerOption,
} from "@/lib/assignments";
import { prisma } from "@/lib/prisma";
import { RANKING_CONFIG } from "@/lib/ranking/config";
import { isInactive, requirementCounts } from "@/lib/ranking/filters";
import { planAssignments } from "@/lib/ranking/plan";
import { rankVolunteers } from "@/lib/ranking/rank";
import type { RankingShift } from "@/lib/ranking/types";
import { isSignedIn } from "@/lib/supabase/server";

type Tx = Prisma.TransactionClient;

/** A request that can't be applied, e.g. an unknown volunteer (a 400) */
export class InvalidAssignmentError extends Error {}

const ALREADY_ON_SHIFT = "Some of those volunteers are already on this shift.";

/** What the ranking and the popup's search need of a volunteer */
const volunteerFields = {
  id: true,
  name: true,
  languages: true,
  positions: { select: { positionId: true } },
  availability: {
    select: { day: true, startMinute: true, endMinute: true },
  },
} satisfies Prisma.VolunteerSelect;

function withPositionIds<T extends { positions: { positionId: string }[] }>({
  positions,
  ...volunteer
}: T) {
  return {
    ...volunteer,
    positionIds: positions.map(({ positionId }) => positionId),
  };
}

/** Every volunteer, alphabetically, for the shift popup's search. */
export async function getVolunteerOptions(): Promise<VolunteerOption[]> {
  if (!(await isSignedIn())) redirect("/login");
  const volunteers = await prisma.volunteer.findMany({
    orderBy: { name: "asc" },
    select: volunteerFields,
  });
  return volunteers.map(withPositionIds);
}

/** The volunteers auto-assign can pick from: all but those marked inactive */
async function findRankingVolunteers() {
  const volunteers = await prisma.volunteer.findMany({
    select: { ...volunteerFields, status: true },
  });
  return volunteers
    .filter(({ status }) => !isInactive(status))
    .map(withPositionIds);
}

/**
 * The assignments the ranking reads, however old, since no-shows count
 * forever: those holding a spot (attendance only counts on ACCEPTED), and any
 * on these shifts, so turning one down still rules a volunteer out.
 */
function findRankingAssignments(shiftIds: string[]) {
  return prisma.shiftAssignment.findMany({
    where: {
      OR: [
        { shiftId: { in: shiftIds } },
        { status: { in: [...ACTIVE_STATUSES] } },
      ],
    },
    select: {
      volunteerId: true,
      shiftId: true,
      status: true,
      attendance: true,
      shift: { select: { startTime: true, endTime: true } },
    },
  });
}

/**
 * The volunteers best suited to a shift, best first, at most `limit` (see
 * `rankVolunteers`), and when nobody fits, how many meet each requirement.
 * They're ranked for `shift` as given, which can hold the popup's unsaved
 * edits, but who is already on it comes from the saved shift: nobody, for one
 * that isn't created yet.
 */
export async function getSuggestions(
  shiftId: string,
  shift: Omit<RankingShift, "id">,
  limit: number,
): Promise<Suggestions> {
  const [volunteers, assignments] = await Promise.all([
    findRankingVolunteers(),
    findRankingAssignments([shiftId]),
  ]);
  const ranked = { ...shift, id: shiftId };
  const volunteerIds = rankVolunteers(
    volunteers,
    assignments,
    ranked,
    new Date(),
    RANKING_CONFIG,
  )
    .slice(0, limit)
    .map(({ volunteerId }) => volunteerId);
  if (volunteerIds.length) return { volunteerIds };
  return {
    volunteerIds,
    requirements: requirementCounts(
      volunteers,
      assignments,
      ranked,
      RANKING_CONFIG,
    ),
  };
}

/** How many of a shift's spots are taken (see `ACTIVE_STATUSES`), as `_count` */
const takenSpots = {
  select: {
    assignments: { where: { status: { in: [...ACTIVE_STATUSES] } } },
  },
} satisfies Prisma.ShiftCountOutputTypeDefaultArgs;

/** Spots on a shift no volunteer holds */
function openSpotsOf(shift: {
  volunteersNeeded: number;
  _count: { assignments: number };
}) {
  return Math.max(0, shift.volunteersNeeded - shift._count.assignments);
}

/** A shift's assignments as the popup lists them: withdrawn ones aside, in the order assigned */
const shownAssignments = {
  where: { status: { not: "WITHDRAWN" } },
  orderBy: [{ createdAt: "asc" }, { volunteer: { name: "asc" } }],
  select: {
    status: true,
    volunteer: { select: { id: true, name: true, languages: true } },
  },
} satisfies Prisma.Shift$assignmentsArgs;

type ShownAssignment = Prisma.ShiftAssignmentGetPayload<
  Pick<typeof shownAssignments, "select">
>;

function toRecords(assignments: ShownAssignment[]): AssignmentRecord[] {
  // The query already leaves WITHDRAWN out; this tells TypeScript so.
  return assignments.flatMap(({ status, volunteer }) =>
    status === "WITHDRAWN"
      ? []
      : [
          {
            volunteerId: volunteer.id,
            name: volunteer.name,
            languages: volunteer.languages,
            status,
          },
        ],
  );
}

async function listAssignments(tx: Tx, shiftId: string) {
  const { where, ...args } = shownAssignments;
  return toRecords(
    await tx.shiftAssignment.findMany({
      ...args,
      where: { ...where, shiftId },
    }),
  );
}

/** The volunteers on a shift, or null when there's no such shift */
export async function getShiftAssignments(shiftId: string) {
  const shift = await prisma.shift.findUnique({
    where: { id: shiftId },
    select: { assignments: shownAssignments },
  });
  return shift && toRecords(shift.assignments);
}

/**
 * Raises a shift's preferred number of volunteers to how many spots are taken
 * (see `ACTIVE_STATUSES`), when that's more. Returns the number now saved.
 */
async function fitVolunteersNeeded(
  tx: Tx,
  shiftId: string,
  volunteersNeeded: number,
) {
  const active = await tx.shiftAssignment.count({
    where: { shiftId, status: { in: [...ACTIVE_STATUSES] } },
  });
  if (active <= volunteersNeeded) return volunteersNeeded;
  await tx.shift.update({
    where: { id: shiftId },
    data: { volunteersNeeded: active },
  });
  return active;
}

/**
 * Assigns volunteers to a shift, as ASSIGNED: their offer email hasn't been
 * sent. A volunteer who was withdrawn from it is assigned again. When the
 * shift then has more volunteers than its preferred number, the number is
 * raised to match. Returns null when there's no such shift.
 */
export function assignVolunteers(
  shiftId: string,
  volunteerIds: string[],
): Promise<AssignmentsResult | null> {
  return alreadyOnShiftAsInvalid(
    prisma.$transaction(async (tx) => {
      const volunteersNeeded = await addAssignments(tx, shiftId, volunteerIds);
      if (volunteersNeeded === null) return null;
      return {
        volunteersNeeded,
        assignments: await listAssignments(tx, shiftId),
      } satisfies AssignmentsResult;
    }),
  );
}

/** Someone else assigned one of them in the meantime: a 400, not a 500 */
async function alreadyOnShiftAsInvalid<T>(saving: Promise<T>) {
  try {
    return await saving;
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      throw new InvalidAssignmentError(ALREADY_ON_SHIFT);
    }
    throw err;
  }
}

/**
 * `assignVolunteers` without listing the result: returns the shift's
 * preferred number of volunteers now, or null when there's no such shift.
 */
async function addAssignments(tx: Tx, shiftId: string, volunteerIds: string[]) {
  const shift = await tx.shift.findUnique({
    where: { id: shiftId },
    select: { volunteersNeeded: true },
  });
  if (!shift) return null;

  const found = await tx.volunteer.count({
    where: { id: { in: volunteerIds } },
  });
  if (found !== volunteerIds.length) {
    throw new InvalidAssignmentError("Some of those volunteers don't exist.");
  }

  const existing = await tx.shiftAssignment.findMany({
    where: { shiftId, volunteerId: { in: volunteerIds } },
    select: { volunteerId: true, status: true },
  });
  if (existing.some(({ status }) => status !== "WITHDRAWN")) {
    throw new InvalidAssignmentError(ALREADY_ON_SHIFT);
  }

  const withdrawn = existing.map(({ volunteerId }) => volunteerId);
  if (withdrawn.length) {
    // A fresh start, as if they'd never been offered it.
    await tx.shiftAssignment.updateMany({
      where: { shiftId, volunteerId: { in: withdrawn } },
      data: {
        status: "ASSIGNED",
        attendance: "UNMARKED",
        sentAt: null,
        respondedAt: null,
        createdAt: new Date(),
      },
    });
  }
  await tx.shiftAssignment.createMany({
    data: volunteerIds
      .filter((id) => !withdrawn.includes(id))
      .map((volunteerId) => ({ shiftId, volunteerId, status: "ASSIGNED" })),
  });

  return fitVolunteersNeeded(tx, shiftId, shift.volunteersNeeded);
}

/**
 * What auto-assign would put on the shifts starting in `start`–`end` (the
 * dates the calendar shows) that have open spots, earliest first (see
 * `planAssignments`). Shifts that have started are left alone.
 */
export async function getAutoAssignPlan({
  start,
  end,
}: {
  start: Date;
  end: Date;
}): Promise<AutoAssignShift[]> {
  const now = new Date();
  const [shifts, volunteers] = await Promise.all([
    prisma.shift.findMany({
      where: {
        startTime: { gte: start, lt: end, gt: now },
      },
      select: {
        id: true,
        startTime: true,
        endTime: true,
        allDay: true,
        positionId: true,
        requiredLanguages: true,
        volunteersNeeded: true,
        position: { select: { name: true } },
        _count: takenSpots,
      },
    }),
    findRankingVolunteers(),
  ]);
  const open = shifts
    .map((shift) => ({ ...shift, openSpots: openSpotsOf(shift) }))
    .filter(({ openSpots }) => openSpots > 0);
  if (!open.length) return [];

  const assignments = await findRankingAssignments(open.map(({ id }) => id));
  const plans = planAssignments(
    volunteers,
    assignments,
    open.map(({ openSpots, ...shift }) => ({ shift, spots: openSpots })),
    now,
    RANKING_CONFIG,
  );

  const names = new Map(volunteers.map(({ id, name }) => [id, name]));
  const named = (ids: string[]) =>
    ids.map((id) => ({ id, name: names.get(id)! }));
  const byId = new Map(open.map((shift) => [shift.id, shift]));
  return plans.map(({ shiftId, volunteerIds, alternates, requirements }) => {
    const shift = byId.get(shiftId)!;
    return {
      id: shift.id,
      start: shift.startTime.toISOString(),
      end: shift.endTime.toISOString(),
      allDay: shift.allDay,
      position: shift.position.name,
      requiredLanguages: shift.requiredLanguages,
      openSpots: shift.openSpots,
      volunteers: named(volunteerIds),
      alternates: named(alternates),
      requirements,
    };
  });
}

/**
 * Assigns the volunteers to each shift as `assignVolunteers` does, all in one
 * transaction: if any shift fails, nothing is saved. Returns how many
 * volunteers were assigned. A shift that no longer exists is an
 * `InvalidAssignmentError`.
 */
export function acceptAutoAssign(
  assignments: { shiftId: string; volunteerIds: string[] }[],
) {
  return alreadyOnShiftAsInvalid(
    prisma.$transaction(async (tx) => {
      for (const { shiftId, volunteerIds } of assignments) {
        if ((await addAssignments(tx, shiftId, volunteerIds)) === null) {
          throw new InvalidAssignmentError(
            "One of those shifts was deleted. Refresh and try again.",
          );
        }
      }
      return assignments.reduce(
        (count, { volunteerIds }) => count + volunteerIds.length,
        0,
      );
    }),
  );
}

/** Statuses that are the volunteer's reply to the offer */
const REPLIES: ShownStatus[] = [
  "ACCEPTED",
  "REJECTED",
  "CANCELLED_BY_VOLUNTEER",
];

/**
 * Shifts overlapping `start`–`end` (the dates the calendar shows) that haven't
 * ended, with volunteers still ASSIGNED (their offer email not sent yet) or
 * open spots, soonest first, for the "Send emails" dialog.
 */
export async function getUnsentOffers({
  start,
  end,
}: {
  start: Date;
  end: Date;
}): Promise<UnsentShift[]> {
  const shifts = await prisma.shift.findMany({
    where: {
      startTime: { lt: end },
      endTime: { gt: start, gte: new Date() },
    },
    orderBy: [{ startTime: "asc" }, { position: { name: "asc" } }],
    select: {
      id: true,
      startTime: true,
      endTime: true,
      allDay: true,
      location: true,
      address: true,
      volunteersNeeded: true,
      position: { select: { name: true } },
      _count: takenSpots,
      assignments: {
        where: { status: "ASSIGNED" },
        orderBy: [{ createdAt: "asc" }, { volunteer: { name: "asc" } }],
        select: {
          volunteer: { select: { id: true, name: true, email: true } },
        },
      },
    },
  });
  return shifts
    .map((shift) => ({
      id: shift.id,
      start: shift.startTime.toISOString(),
      end: shift.endTime.toISOString(),
      allDay: shift.allDay,
      position: shift.position.name,
      location: shift.location,
      address: shift.address,
      volunteers: shift.assignments.map(({ volunteer }) => volunteer),
      openSpots: openSpotsOf(shift),
    }))
    .filter(({ volunteers, openSpots }) => volunteers.length || openSpots);
}

/**
 * Marks the offers as sent: each ASSIGNED volunteer becomes PENDING on their
 * shift. Ones no longer ASSIGNED (e.g. removed in the meantime) are skipped.
 * Returns how many were marked.
 */
export function markOffersSent(
  offers: { shiftId: string; volunteerId: string }[],
) {
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.shiftAssignment.updateMany({
      where: {
        status: "ASSIGNED",
        OR: offers.map(({ shiftId, volunteerId }) => ({
          shiftId,
          volunteerId,
        })),
      },
      data: { status: "PENDING", sentAt: now },
    });
    return count;
  });
}

/**
 * Sets one volunteer's status on a shift, e.g. to record a reply an admin got
 * by phone. Only an offer that was sent (not ASSIGNED) can change, and never
 * back to ASSIGNED: sending the offer email is what leaves ASSIGNED (throws
 * an `InvalidAssignmentError` otherwise). It keeps its sent time (now, if
 * none was recorded), and a reply is dated when it's recorded. Attendance
 * only applies to ACCEPTED, so it's cleared otherwise. A status that takes a spot can raise
 * the shift's preferred number of volunteers, as assigning does. Returns null
 * when the volunteer isn't on the shift (or was withdrawn from it).
 */
export function setAssignmentStatus(
  shiftId: string,
  volunteerId: string,
  status: ShownStatus,
): Promise<AssignmentsResult | null> {
  return prisma.$transaction(async (tx) => {
    const assignment = await tx.shiftAssignment.findUnique({
      where: { shiftId_volunteerId: { shiftId, volunteerId } },
      select: {
        id: true,
        status: true,
        sentAt: true,
        respondedAt: true,
        shift: { select: { volunteersNeeded: true } },
      },
    });
    if (!assignment || assignment.status === "WITHDRAWN") return null;
    if (assignment.status === "ASSIGNED" || status === "ASSIGNED") {
      throw new InvalidAssignmentError(
        "A status only changes once the offer email is sent.",
      );
    }

    const now = new Date();
    const isReply = REPLIES.includes(status);
    await tx.shiftAssignment.update({
      where: { id: assignment.id },
      data: {
        status,
        sentAt: assignment.sentAt ?? now,
        respondedAt: !isReply
          ? null
          : status === assignment.status
            ? assignment.respondedAt
            : now,
        ...(status !== "ACCEPTED" && { attendance: "UNMARKED" }),
      },
    });

    return {
      volunteersNeeded: await fitVolunteersNeeded(
        tx,
        shiftId,
        assignment.shift.volunteersNeeded,
      ),
      assignments: await listAssignments(tx, shiftId),
    } satisfies AssignmentsResult;
  });
}

/**
 * Takes volunteers off a shift. An ASSIGNED volunteer was never told, so
 * their assignment is deleted; one who was sent the offer (PENDING or
 * ACCEPTED) is marked WITHDRAWN, which keeps the record. Volunteers who
 * already turned it down or aren't on it are left alone. Returns null when
 * there's no such shift.
 */
export function removeVolunteers(
  shiftId: string,
  volunteerIds: string[],
): Promise<AssignmentsResult | null> {
  return prisma.$transaction(async (tx) => {
    const shift = await tx.shift.findUnique({
      where: { id: shiftId },
      select: { volunteersNeeded: true },
    });
    if (!shift) return null;

    const mine = { shiftId, volunteerId: { in: volunteerIds } };
    await tx.shiftAssignment.deleteMany({
      where: { ...mine, status: "ASSIGNED" },
    });
    await tx.shiftAssignment.updateMany({
      where: { ...mine, status: { in: ["PENDING", "ACCEPTED"] } },
      data: { status: "WITHDRAWN" },
    });

    return {
      assignments: await listAssignments(tx, shiftId),
      volunteersNeeded: shift.volunteersNeeded,
    };
  });
}
