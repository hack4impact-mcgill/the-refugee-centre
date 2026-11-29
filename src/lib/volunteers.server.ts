import "server-only";

import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  ACCEPTED_HISTORY_LABELS,
  attendedHours,
  historyStatusLabel,
  NOT_ACCEPTED_HISTORY_LABELS,
  type ShiftHistoryRow,
} from "@/lib/shift-history";
import { isSignedIn } from "@/lib/supabase/server";
import {
  volunteerIdSchema,
  type VolunteerRecord,
} from "@/lib/schemas/volunteer";

/** The fields a `VolunteerRecord` is built from, besides the shift counts. */
const volunteerSelect = {
  id: true,
  createdAt: true,
  name: true,
  email: true,
  phone: true,
  languages: true,
  notes: true,
  positions: {
    select: { position: { select: { id: true, name: true } } },
    orderBy: { position: { name: "asc" } },
  },
  availability: {
    select: { day: true, startMinute: true, endMinute: true },
    orderBy: [{ day: "asc" }, { startMinute: "asc" }],
  },
} satisfies Prisma.VolunteerSelect;

type SelectedVolunteer = Prisma.VolunteerGetPayload<{
  select: typeof volunteerSelect;
}>;

type ShiftCounts = Pick<
  VolunteerRecord,
  "attendedShifts" | "noShows" | "notAcceptedShifts"
>;

type ShiftCountsOf = (volunteerId: string) => ShiftCounts;

/**
 * Counts each volunteer's shift offers over all time: accepted shifts they
 * attended or didn't show up to (the numbers the ranking's filters and score
 * use), and offers they didn't accept, as the shift history page groups them.
 */
async function countShifts(
  where: Prisma.ShiftAssignmentWhereInput = {},
): Promise<ShiftCountsOf> {
  const groups = await prisma.shiftAssignment.groupBy({
    by: ["volunteerId", "status", "attendance"],
    where,
    _count: { _all: true },
  });

  const countsById = new Map<string, ShiftCounts>();
  for (const { volunteerId, status, attendance, _count } of groups) {
    const counts = countsById.get(volunteerId) ?? {
      attendedShifts: 0,
      noShows: 0,
      notAcceptedShifts: 0,
    };
    if (status !== "ACCEPTED") counts.notAcceptedShifts += _count._all;
    else if (attendance === "ATTENDED") counts.attendedShifts += _count._all;
    else if (attendance === "NO_SHOW") counts.noShows += _count._all;
    countsById.set(volunteerId, counts);
  }

  return (volunteerId) =>
    countsById.get(volunteerId) ?? {
      attendedShifts: 0,
      noShows: 0,
      notAcceptedShifts: 0,
    };
}

function toRecord(
  volunteer: SelectedVolunteer,
  countsOf: ShiftCountsOf,
): VolunteerRecord {
  return {
    ...volunteer,
    positions: volunteer.positions.map(({ position }) => position),
    ...countsOf(volunteer.id),
  };
}

/** Every position, alphabetically, for pickers and filters. */
export async function getPositionOptions() {
  if (!(await isSignedIn())) redirect("/login");

  return prisma.position.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}

/**
 * Loads everything the volunteers table needs: all volunteers alphabetically,
 * and the position names to filter by. Redirects signed-out users to /login.
 */
export async function getVolunteerTableData(): Promise<{
  volunteers: VolunteerRecord[];
  positionNames: string[];
}> {
  if (!(await isSignedIn())) redirect("/login");

  const [volunteers, countsOf, positions] = await Promise.all([
    prisma.volunteer.findMany({
      orderBy: { name: "asc" },
      select: volunteerSelect,
    }),
    countShifts(),
    getPositionOptions(),
  ]);

  return {
    volunteers: volunteers.map((volunteer) => toRecord(volunteer, countsOf)),
    positionNames: positions.map(({ name }) => name),
  };
}

/**
 * Volunteer ids are UUIDs, and Postgres rejects anything else in a uuid
 * column, so other ids (e.g. a mistyped URL) are treated as not found.
 */
const isVolunteerId = (id: string) => volunteerIdSchema.safeParse(id).success;

/**
 * One volunteer, for their profile and edit pages. Returns null when there is
 * no such volunteer. Redirects signed-out users to /login.
 */
export async function getVolunteerProfile(
  volunteerId: string,
): Promise<VolunteerRecord | null> {
  if (!(await isSignedIn())) redirect("/login");
  if (!isVolunteerId(volunteerId)) return null;

  const [volunteer, countsOf] = await Promise.all([
    prisma.volunteer.findUnique({
      where: { id: volunteerId },
      select: volunteerSelect,
    }),
    countShifts({ volunteerId }),
  ]);
  return volunteer && toRecord(volunteer, countsOf);
}

export type ShiftHistoryEntry = {
  shiftId: string;
  title: string;
  startTime: Date;
  endTime: Date;
  allDay: boolean;
  respondedAt: Date | null;
  /** Null unless the volunteer attended. */
  hours: number | null;
};

export type ShiftHistorySection = {
  /** A History page status label, e.g. "Showed Up". */
  label: string;
  shifts: ShiftHistoryEntry[];
};

export type VolunteerShiftHistory = {
  name: string;
  /** Accepted shifts that haven't started, soonest first. */
  upcoming: ShiftHistoryEntry[];
  /** Accepted shifts that have started, by attendance. */
  accepted: ShiftHistorySection[];
  /** Offers the volunteer didn't accept, by how they ended. */
  notAccepted: ShiftHistorySection[];
};

/**
 * Every shift a volunteer was offered, in three groups, labelled as on the
 * History page. Empty sections are left out, and sections list the most recent
 * shift first. Returns null when there is no such volunteer. Redirects
 * signed-out users to /login.
 */
export async function getVolunteerShiftHistory(
  volunteerId: string,
): Promise<VolunteerShiftHistory | null> {
  if (!(await isSignedIn())) redirect("/login");
  if (!isVolunteerId(volunteerId)) return null;

  const volunteer = await prisma.volunteer.findUnique({
    where: { id: volunteerId },
    select: {
      name: true,
      assignments: {
        orderBy: { shift: { startTime: "desc" } },
        select: {
          status: true,
          attendance: true,
          respondedAt: true,
          shift: {
            select: {
              id: true,
              title: true,
              startTime: true,
              endTime: true,
              allDay: true,
            },
          },
        },
      },
    },
  });
  if (!volunteer) return null;

  const now = new Date();
  const upcoming: ShiftHistoryEntry[] = [];
  const byLabel = new Map<string, ShiftHistoryEntry[]>();
  for (const {
    status,
    attendance,
    respondedAt,
    shift,
  } of volunteer.assignments) {
    const entry: ShiftHistoryEntry = {
      shiftId: shift.id,
      title: shift.title,
      startTime: shift.startTime,
      endTime: shift.endTime,
      allDay: shift.allDay,
      respondedAt,
      hours: attendedHours(shift, attendance),
    };
    if (status === "ACCEPTED" && shift.startTime > now) {
      upcoming.unshift(entry);
      continue;
    }
    const label = historyStatusLabel(status, attendance);
    byLabel.set(label, [...(byLabel.get(label) ?? []), entry]);
  }

  const sectionsFor = (labels: string[]) =>
    labels.flatMap((label) => {
      const shifts = byLabel.get(label);
      return shifts ? [{ label, shifts }] : [];
    });

  return {
    name: volunteer.name,
    upcoming,
    accepted: sectionsFor(ACCEPTED_HISTORY_LABELS),
    notAccepted: sectionsFor(NOT_ACCEPTED_HISTORY_LABELS),
  };
}

/**
 * Loads everything the History page needs: every shift offer whose shift has
 * started, newest shift first, and the position names to filter by. Redirects
 * signed-out users to /login.
 */
export async function getShiftHistoryTableData(): Promise<{
  rows: ShiftHistoryRow[];
  positionNames: string[];
}> {
  if (!(await isSignedIn())) redirect("/login");

  const [assignments, positions] = await Promise.all([
    prisma.shiftAssignment.findMany({
      where: { shift: { startTime: { lte: new Date() } } },
      orderBy: [
        { shift: { startTime: "desc" } },
        { volunteer: { name: "asc" } },
      ],
      select: {
        id: true,
        status: true,
        attendance: true,
        volunteer: { select: { id: true, name: true } },
        shift: {
          select: {
            startTime: true,
            endTime: true,
            allDay: true,
            position: { select: { name: true } },
          },
        },
      },
    }),
    getPositionOptions(),
  ]);

  return {
    rows: assignments.map(({ id, status, attendance, volunteer, shift }) => ({
      id,
      volunteerId: volunteer.id,
      volunteerName: volunteer.name,
      position: shift.position?.name ?? null,
      startTime: shift.startTime,
      allDay: shift.allDay,
      statusLabel: historyStatusLabel(status, attendance),
      hours: attendedHours(shift, attendance),
    })),
    positionNames: positions.map(({ name }) => name),
  };
}
