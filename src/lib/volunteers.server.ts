import "server-only";

import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import type {
  AssignmentStatus,
  Attendance,
  ShiftLocation,
} from "@/generated/prisma/enums";
import { getPositionOptions } from "@/lib/positions.server";
import { prisma } from "@/lib/prisma";
import {
  ACCEPTED_HISTORY_LABELS,
  assignmentStatusLabel,
  attendedHours,
  historyStatusLabel,
  needsAttendance,
  type ShiftHistoryRow,
  type UpcomingShiftRow,
  UPCOMING_STATUS_LABELS,
  UPCOMING_STATUSES,
  type UpcomingStatus,
  VOLUNTEER_NOT_ACCEPTED_LABELS,
  wasOffered,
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
  status: true,
  gender: true,
  frequency: true,
  license: true,
  car: true,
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
 *
 * The counts measure reliability, not activity, so some offers on purpose fall
 * in none of them: excused and Not Marked shifts, accepted shifts that haven't
 * started, and offers still awaiting a reply for shifts that haven't started.
 * Assignments whose offer hasn't been sent (ASSIGNED) aren't offers at all.
 * A volunteer whose offers are all of those shows 0 / 0 / 0, though their shift
 * history page lists every offer.
 */
async function countShifts(
  where: Prisma.ShiftAssignmentWhereInput = {},
): Promise<ShiftCountsOf> {
  const groups = await prisma.shiftAssignment.groupBy({
    by: ["volunteerId", "status", "attendance"],
    where: {
      ...where,
      AND: [
        { status: { not: "ASSIGNED" } },
        {
          NOT: { status: "PENDING", shift: { startTime: { gt: new Date() } } },
        },
      ],
    },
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

/**
 * One volunteer's name and weekly availability, for their availability page.
 * Returns null when there is no such volunteer. Redirects signed-out users to
 * /login.
 */
export async function getVolunteerAvailability(
  volunteerId: string,
): Promise<Pick<VolunteerRecord, "id" | "name" | "availability"> | null> {
  if (!(await isSignedIn())) redirect("/login");
  if (!isVolunteerId(volunteerId)) return null;

  return prisma.volunteer.findUnique({
    where: { id: volunteerId },
    select: {
      id: true,
      name: true,
      availability: volunteerSelect.availability,
    },
  });
}

/**
 * One shift on a volunteer's shift history page: an offer, or (ASSIGNED) a
 * shift that started before their offer was sent.
 */
export type ShiftHistoryEntry<S extends AssignmentStatus = AssignmentStatus> = {
  shiftId: string;
  /** The shift's position, which is also its title */
  position: string;
  startTime: Date;
  endTime: Date;
  allDay: boolean;
  location: ShiftLocation;
  status: S;
  attendance: Attendance;
  /** Null unless the volunteer attended. */
  hours: number | null;
};

/** How many of a group's shifts have one status label, e.g. "Showed Up". */
export type StatusCount = { label: string; count: number };

/** One of the shift history page's groups. */
export type ShiftHistoryGroup<S extends AssignmentStatus = AssignmentStatus> = {
  shifts: ShiftHistoryEntry<S>[];
  /** Per status label, in display order. Labels with no shifts are left out. */
  counts: StatusCount[];
};

export type VolunteerShiftHistory = {
  id: string;
  name: string;
  /** Shifts that haven't started: accepted, awaiting a reply, or not sent. */
  upcoming: ShiftHistoryGroup<UpcomingStatus>;
  /** Accepted shifts that have started, labelled by attendance. */
  accepted: ShiftHistoryGroup<"ACCEPTED">;
  /**
   * Offers the volunteer didn't accept, labelled by how they ended, and shifts
   * that started before their offer was sent ("Never sent").
   */
  notAccepted: ShiftHistoryGroup<Exclude<AssignmentStatus, "ACCEPTED">>;
};

/**
 * Every shift a volunteer is on or was offered, in three groups. Shifts that
 * haven't started are Upcoming while accepted, awaiting a reply, or not sent
 * yet (ASSIGNED); the rest are labelled as on the History page. A pending offer
 * for a shift that has started counts as not accepted, since the shift went
 * ahead without a reply, and so does one never sent ("Never sent"), so a
 * forgotten offer shows. Upcoming lists the soonest shift first, and the other
 * groups the most recent first. Returns null when there is no such volunteer.
 * Redirects signed-out users to /login.
 */
export async function getVolunteerShiftHistory(
  volunteerId: string,
): Promise<VolunteerShiftHistory | null> {
  if (!(await isSignedIn())) redirect("/login");
  if (!isVolunteerId(volunteerId)) return null;

  const volunteer = await prisma.volunteer.findUnique({
    where: { id: volunteerId },
    select: {
      id: true,
      name: true,
      assignments: {
        orderBy: { shift: { startTime: "desc" } },
        select: {
          status: true,
          attendance: true,
          shift: {
            select: {
              id: true,
              position: { select: { name: true } },
              startTime: true,
              endTime: true,
              allDay: true,
              location: true,
            },
          },
        },
      },
    },
  });
  if (!volunteer) return null;

  const now = new Date();
  const upcoming: ShiftHistoryEntry<UpcomingStatus>[] = [];
  const accepted: ShiftHistoryEntry<"ACCEPTED">[] = [];
  const notAccepted: ShiftHistoryEntry<
    Exclude<AssignmentStatus, "ACCEPTED">
  >[] = [];
  for (const { status, attendance, shift } of volunteer.assignments) {
    const entryWith = <S extends AssignmentStatus>(
      status: S,
    ): ShiftHistoryEntry<S> => ({
      shiftId: shift.id,
      position: shift.position.name,
      startTime: shift.startTime,
      endTime: shift.endTime,
      allDay: shift.allDay,
      location: shift.location,
      status,
      attendance,
      hours: attendedHours(shift, attendance),
    });
    if (
      (status === "ACCEPTED" ||
        status === "PENDING" ||
        status === "ASSIGNED") &&
      shift.startTime > now
    ) {
      // Assignments come newest first, so unshifting puts the soonest first.
      upcoming.unshift(entryWith(status));
    } else if (status === "ACCEPTED") {
      accepted.push(entryWith(status));
    } else {
      notAccepted.push(entryWith(status));
    }
  }

  /** The group, with how many of its shifts have each of `labels` */
  const groupOf = <S extends AssignmentStatus>(
    shifts: ShiftHistoryEntry<S>[],
    labelOf: (shift: ShiftHistoryEntry<S>) => string,
    labels: readonly string[],
  ): ShiftHistoryGroup<S> => ({
    shifts,
    counts: labels.flatMap((label) => {
      const count = shifts.filter((shift) => labelOf(shift) === label).length;
      return count > 0 ? [{ label, count }] : [];
    }),
  });
  const historyLabelOf = (shift: ShiftHistoryEntry) =>
    assignmentStatusLabel(shift.status, shift.attendance);

  return {
    id: volunteer.id,
    name: volunteer.name,
    upcoming: groupOf(
      upcoming,
      (shift) => UPCOMING_STATUS_LABELS[shift.status],
      Object.values(UPCOMING_STATUS_LABELS),
    ),
    accepted: groupOf(accepted, historyLabelOf, ACCEPTED_HISTORY_LABELS),
    notAccepted: groupOf(
      notAccepted,
      historyLabelOf,
      VOLUNTEER_NOT_ACCEPTED_LABELS,
    ),
  };
}

/** One shift in a profile's Upcoming shifts or History box. */
export type ShiftPreviewEntry = {
  shiftId: string;
  /** The shift's position, which is also its title */
  position: string;
  startTime: Date;
  endTime: Date;
  allDay: boolean;
  location: ShiftLocation;
  /** Accepted, awaiting a reply, or not sent (only upcoming shifts can be) */
  status: UpcomingStatus;
  attendance: Attendance;
};

/** The first few shifts of a list, and how many it holds in all. */
export type ShiftPreview = { shifts: ShiftPreviewEntry[]; total: number };

export type VolunteerShiftPreview = {
  /** Shifts that haven't started (accepted, awaiting a reply, or not sent), soonest first. */
  upcoming: ShiftPreview;
  /** Accepted shifts that have started, most recent first. */
  history: ShiftPreview;
};

/**
 * The first `limit` shifts of each of a volunteer's profile boxes, and their
 * totals. The boxes match the shift history page's Upcoming group (accepted,
 * awaiting a reply, or not sent) and its "Past accepted" group. Redirects
 * signed-out users to /login.
 */
export async function getVolunteerShiftPreview(
  volunteerId: string,
  limit: number,
): Promise<VolunteerShiftPreview> {
  if (!(await isSignedIn())) redirect("/login");

  const now = new Date();
  const upcomingWhere = {
    volunteerId,
    status: { in: [...UPCOMING_STATUSES] },
    shift: { startTime: { gt: now } },
  } satisfies Prisma.ShiftAssignmentWhereInput;
  const historyWhere = {
    volunteerId,
    status: "ACCEPTED",
    shift: { startTime: { lte: now } },
  } satisfies Prisma.ShiftAssignmentWhereInput;
  const select = {
    status: true,
    attendance: true,
    shift: {
      select: {
        id: true,
        position: { select: { name: true } },
        startTime: true,
        endTime: true,
        allDay: true,
        location: true,
      },
    },
  } satisfies Prisma.ShiftAssignmentSelect;

  const [upcoming, upcomingTotal, history, historyTotal] = await Promise.all([
    prisma.shiftAssignment.findMany({
      where: upcomingWhere,
      orderBy: { shift: { startTime: "asc" } },
      take: limit,
      select,
    }),
    prisma.shiftAssignment.count({ where: upcomingWhere }),
    prisma.shiftAssignment.findMany({
      where: historyWhere,
      orderBy: { shift: { startTime: "desc" } },
      take: limit,
      select,
    }),
    prisma.shiftAssignment.count({ where: historyWhere }),
  ]);

  const toEntry = ({
    status,
    attendance,
    shift,
  }: (typeof upcoming)[number]): ShiftPreviewEntry => ({
    shiftId: shift.id,
    position: shift.position.name,
    startTime: shift.startTime,
    endTime: shift.endTime,
    allDay: shift.allDay,
    location: shift.location,
    // Both queries only match these statuses.
    status: status as UpcomingStatus,
    attendance,
  });

  return {
    upcoming: { shifts: upcoming.map(toEntry), total: upcomingTotal },
    history: { shifts: history.map(toEntry), total: historyTotal },
  };
}

/**
 * Loads everything the History page needs: every shift offer whose shift has
 * started (not ASSIGNED ones, which were never sent), and the position names to
 * filter by. Accepted shifts whose attendance isn't marked come first, then the
 * rest; each newest shift first, then by name. Redirects signed-out users to
 * /login.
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
    rows: assignments
      .filter(wasOffered)
      // Stable, so each group keeps the query's newest-first order.
      .sort(
        (a, b) =>
          Number(needsAttendance(b.status, b.attendance)) -
          Number(needsAttendance(a.status, a.attendance)),
      )
      .map(({ id, status, attendance, volunteer, shift }) => ({
        id,
        volunteerId: volunteer.id,
        volunteerName: volunteer.name,
        position: shift.position.name,
        startTime: shift.startTime,
        allDay: shift.allDay,
        statusLabel: historyStatusLabel(status, attendance),
        hours: attendedHours(shift, attendance),
      })),
    positionNames: positions.map(({ name }) => name),
  };
}

/**
 * Loads everything the Upcoming page needs: every shift that hasn't started,
 * soonest first, with how many of its volunteers accepted, are awaiting a
 * reply or haven't been sent the offer yet, and the position names to filter
 * by. Shifts with no volunteers are included. Redirects signed-out users to
 * /login.
 */
export async function getUpcomingShiftsTableData(): Promise<{
  rows: UpcomingShiftRow[];
  positionNames: string[];
}> {
  if (!(await isSignedIn())) redirect("/login");

  const [shifts, positions] = await Promise.all([
    prisma.shift.findMany({
      where: { startTime: { gt: new Date() } },
      orderBy: [{ startTime: "asc" }, { position: { name: "asc" } }],
      select: {
        id: true,
        startTime: true,
        endTime: true,
        allDay: true,
        location: true,
        volunteersNeeded: true,
        position: { select: { name: true } },
        assignments: {
          where: { status: { in: ["ACCEPTED", "PENDING", "ASSIGNED"] } },
          select: { status: true },
        },
      },
    }),
    getPositionOptions(),
  ]);

  return {
    rows: shifts.map(({ position, assignments, ...shift }) => {
      const count = (status: AssignmentStatus) =>
        assignments.filter((assignment) => assignment.status === status).length;
      return {
        ...shift,
        position: position.name,
        accepted: count("ACCEPTED"),
        awaitingReply: count("PENDING"),
        notSent: count("ASSIGNED"),
      };
    }),
    positionNames: positions.map(({ name }) => name),
  };
}
