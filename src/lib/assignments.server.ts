import "server-only";

import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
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

/** The volunteers on a shift, except withdrawn ones, in the order assigned */
async function listAssignments(
  tx: Tx,
  shiftId: string,
): Promise<AssignmentRecord[]> {
  const assignments = await tx.shiftAssignment.findMany({
    where: { shiftId, status: { not: "WITHDRAWN" } },
    orderBy: [{ createdAt: "asc" }, { volunteer: { name: "asc" } }],
    select: {
      status: true,
      volunteer: { select: { id: true, name: true, languages: true } },
    },
  });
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

/** The volunteers on a shift, or null when there's no such shift */
export function getShiftAssignments(shiftId: string) {
  return prisma.$transaction(async (tx) => {
    const shift = await tx.shift.findUnique({
      where: { id: shiftId },
      select: { id: true },
    });
    return shift && listAssignments(tx, shiftId);
  });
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
export function assignVolunteers(
  shiftId: string,
  volunteerIds: string[],
): Promise<AssignmentsResult | null> {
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
      throw new InvalidAssignmentError(
        "Some of those volunteers are already on this shift.",
      );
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
    };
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
