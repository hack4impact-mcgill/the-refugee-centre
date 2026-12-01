import "server-only";

import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import {
  ACTIVE_STATUSES,
  type AssignmentRecord,
  type AssignmentsResult,
  type VolunteerOption,
} from "@/lib/assignments";
import { prisma } from "@/lib/prisma";
import { isSignedIn } from "@/lib/supabase/server";

type Tx = Prisma.TransactionClient;

/** A request that can't be applied, e.g. an unknown volunteer (a 400) */
export class InvalidAssignmentError extends Error {}

const ALREADY_ON_SHIFT = "Some of those volunteers are already on this shift.";

/** Every volunteer, alphabetically, for the shift popup's search. */
export async function getVolunteerOptions(): Promise<VolunteerOption[]> {
  if (!(await isSignedIn())) redirect("/login");

  const volunteers = await prisma.volunteer.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      languages: true,
      positions: { select: { positionId: true } },
      availability: {
        select: { day: true, startMinute: true, endMinute: true },
      },
    },
  });
  return volunteers.map(({ positions, ...volunteer }) => ({
    ...volunteer,
    positionIds: positions.map(({ positionId }) => positionId),
  }));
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

/** How many of a shift's spots are taken (see `ACTIVE_STATUSES`) */
function activeCount(tx: Tx, shiftId: string) {
  return tx.shiftAssignment.count({
    where: { shiftId, status: { in: [...ACTIVE_STATUSES] } },
  });
}

/**
 * Assigns volunteers to a shift, as ASSIGNED: their offer email hasn't been
 * sent. A volunteer who was withdrawn from it is assigned again. When the
 * shift then has more volunteers than its preferred number, the number is
 * raised to match. Returns null when there's no such shift.
 */
export async function assignVolunteers(
  shiftId: string,
  volunteerIds: string[],
): Promise<AssignmentsResult | null> {
  try {
    return await assignInTransaction(shiftId, volunteerIds);
  } catch (err) {
    // Someone else assigned one of them in the meantime.
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      throw new InvalidAssignmentError(ALREADY_ON_SHIFT);
    }
    throw err;
  }
}

function assignInTransaction(shiftId: string, volunteerIds: string[]) {
  return prisma.$transaction(async (tx) => {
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

    const active = await activeCount(tx, shiftId);
    let { volunteersNeeded } = shift;
    if (active > volunteersNeeded) {
      volunteersNeeded = active;
      await tx.shift.update({
        where: { id: shiftId },
        data: { volunteersNeeded },
      });
    }

    return {
      assignments: await listAssignments(tx, shiftId),
      volunteersNeeded,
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
