import type {
  AssignmentStatus,
  Attendance,
  ShiftLocation,
} from "@/generated/prisma/enums";
import { RANKING_CONFIG } from "@/lib/ranking/config";
import { allDaySpanDays } from "@/lib/shifts";

/** One row of the History page: one volunteer offered one shift. */
export type ShiftHistoryRow = {
  /** The shift assignment's id. */
  id: string;
  volunteerId: string;
  volunteerName: string;
  /** The shift's position */
  position: string;
  startTime: Date;
  allDay: boolean;
  statusLabel: string;
  /** Null unless the volunteer attended. */
  hours: number | null;
};

/** One row of the Upcoming page: one shift that hasn't started yet. */
export type UpcomingShiftRow = {
  /** The shift's id. */
  id: string;
  position: string;
  startTime: Date;
  endTime: Date;
  allDay: boolean;
  location: ShiftLocation;
  volunteersNeeded: number;
  accepted: number;
  /** Offers sent that haven't been answered yet (PENDING). */
  awaitingReply: number;
  /** Volunteers assigned whose offer hasn't been sent yet (ASSIGNED). */
  notSent: number;
};

type ShiftTimes = { startTime: Date; endTime: Date; allDay: boolean };

const ATTENDANCE_LABELS: Record<Attendance, string> = {
  ATTENDED: "Showed Up",
  NO_SHOW: "No-Show",
  EXCUSED: "Excused",
  UNMARKED: "Not Marked",
};

/**
 * The status of an actual offer. An ASSIGNED volunteer hasn't been sent the
 * shift yet, so it isn't in their history or counts.
 */
export type OfferStatus = Exclude<AssignmentStatus, "ASSIGNED">;

/** Whether the volunteer was sent the shift, i.e. it is in their history. */
export function wasOffered<T extends { status: AssignmentStatus }>(
  assignment: T,
): assignment is T & { status: OfferStatus } {
  return assignment.status !== "ASSIGNED";
}

const STATUS_LABELS: Record<Exclude<OfferStatus, "ACCEPTED">, string> = {
  PENDING: "Pending",
  REJECTED: "Declined",
  EXPIRED: "Expired",
  WITHDRAWN: "Withdrawn",
  CANCELLED_BY_VOLUNTEER: "Cancelled",
};

/**
 * The statuses a volunteer's shifts that haven't started are listed with:
 * accepted, awaiting a reply, or placed on it with the offer not sent yet.
 * Only volunteer pages list ASSIGNED ones; they still aren't offers, so stay
 * out of the History page and every count.
 */
export const UPCOMING_STATUSES = ["ACCEPTED", "PENDING", "ASSIGNED"] as const;

export type UpcomingStatus = (typeof UPCOMING_STATUSES)[number];

/** How an upcoming shift's status is described, in display order. */
export const UPCOMING_STATUS_LABELS: Record<UpcomingStatus, string> = {
  ACCEPTED: "Accepted",
  PENDING: "Awaiting reply",
  ASSIGNED: "Not sent",
};

/**
 * Whether the volunteer accepted the shift but their attendance hasn't been
 * marked ("Not Marked"). Offers that weren't accepted are also stored as
 * UNMARKED, but have no attendance to mark.
 */
export function needsAttendance(status: OfferStatus, attendance: Attendance) {
  return status === "ACCEPTED" && attendance === "UNMARKED";
}

/** The anchors of a volunteer's shift history page's three groups. */
export type ShiftHistoryGroupId = "upcoming" | "past-accepted" | "not-accepted";

/** Links to one group of a volunteer's shift history page. */
export function shiftHistoryHref(
  volunteerId: string,
  group: ShiftHistoryGroupId,
) {
  return `/volunteers/${volunteerId}/shifts#${group}`;
}

/**
 * Whether a volunteer has as many no-shows as the ranking allows, so is no
 * longer offered shifts.
 */
export function reachedNoShowLimit(noShows: number) {
  return noShows >= RANKING_CONFIG.maxNoShows;
}

/** The labels of accepted offers, one per attendance, in display order. */
export const ACCEPTED_HISTORY_LABELS = Object.values(ATTENDANCE_LABELS);

/** The labels of offers that weren't accepted, in display order. */
export const NOT_ACCEPTED_HISTORY_LABELS = Object.values(STATUS_LABELS);

/** Every label `historyStatusLabel` can return, for filters. */
export const HISTORY_STATUS_LABELS = [
  ...ACCEPTED_HISTORY_LABELS,
  ...NOT_ACCEPTED_HISTORY_LABELS,
];

/**
 * Accepted shifts are described by their attendance ("Showed Up"), and every
 * other offer by how it ended ("Declined").
 */
export function historyStatusLabel(
  status: OfferStatus,
  attendance: Attendance,
) {
  return status === "ACCEPTED"
    ? ATTENDANCE_LABELS[attendance]
    : STATUS_LABELS[status];
}

/**
 * A volunteer placed on a shift that started before their offer was sent
 * (still ASSIGNED). Only their shift history page lists these: they aren't
 * offers, so they stay out of the History page and every count.
 */
export const NEVER_SENT_LABEL = "Never sent";

/**
 * The labels of a volunteer's shift history page's Not accepted group, in
 * display order: offers they didn't accept, then offers never sent.
 */
export const VOLUNTEER_NOT_ACCEPTED_LABELS = [
  ...NOT_ACCEPTED_HISTORY_LABELS,
  NEVER_SENT_LABEL,
];

/** As `historyStatusLabel`, but an offer never sent reads "Never sent". */
export function assignmentStatusLabel(
  status: AssignmentStatus,
  attendance: Attendance,
) {
  return status === "ASSIGNED"
    ? NEVER_SENT_LABEL
    : historyStatusLabel(status, attendance);
}

/** What an all-day shift counts as, per day, until real hours are recorded. */
const ALL_DAY_SHIFT_HOURS = 8;

const HOUR_MS = 60 * 60 * 1000;

/** A shift's length in hours, counted only when the volunteer attended. */
export function attendedHours(
  { startTime, endTime, allDay }: ShiftTimes,
  attendance: Attendance,
) {
  if (attendance !== "ATTENDED") return null;
  if (allDay) return allDaySpanDays(startTime, endTime) * ALL_DAY_SHIFT_HOURS;
  return (endTime.getTime() - startTime.getTime()) / HOUR_MS;
}

const hoursFormat = new Intl.NumberFormat("en-CA", {
  maximumFractionDigits: 2,
});

/** Formats hours as e.g. "3" or "2.5". */
export function formatHours(hours: number) {
  return hoursFormat.format(hours);
}

// Shifts are rendered on the server and in the browser, so the centre's time
// zone and the locale are always set explicitly. en-US writes "3:00 PM".
const { timeZone } = RANKING_CONFIG;
const locale = "en-US";

const timeFormat = new Intl.DateTimeFormat(locale, {
  timeZone,
  hour: "numeric",
  minute: "2-digit",
});
const shortDateFormat = new Intl.DateTimeFormat(locale, {
  timeZone,
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});
const longDateFormat = new Intl.DateTimeFormat(locale, {
  timeZone,
  month: "long",
  day: "numeric",
  year: "numeric",
});

const datePartsFormat = new Intl.DateTimeFormat(locale, {
  timeZone,
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** A shift's day as separate parts, e.g. { weekday: "Tue", month: "Feb", day: "3" }. */
export function shiftDateParts(startTime: Date) {
  const parts = datePartsFormat.formatToParts(startTime);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return {
    weekday: part("weekday"),
    month: part("month"),
    day: part("day"),
    year: part("year"),
  };
}

/**
 * Formats a shift's day as e.g. "Tue, Feb 3", adding the year when it isn't
 * this year's.
 */
export function formatShiftDay(startTime: Date) {
  const { weekday, month, day, year } = shiftDateParts(startTime);
  const thisYear = shiftDateParts(new Date()).year;
  return `${weekday}, ${month} ${day}${year === thisYear ? "" : `, ${year}`}`;
}

/** Formats a shift's times as e.g. "3:00 PM – 6:00 PM", or "All day". */
export function formatShiftTimes({ startTime, endTime, allDay }: ShiftTimes) {
  if (allDay) return "All day";
  return `${timeFormat.format(startTime)} – ${timeFormat.format(endTime)}`;
}

/** Formats a shift as e.g. "Tue, Feb 3, 2026 · 3:00 PM – 6:00 PM". */
export function formatShiftWhen({ startTime, endTime, allDay }: ShiftTimes) {
  const date = shortDateFormat.format(startTime);
  if (allDay) return `${date} · All day`;
  return `${date} · ${timeFormat.format(startTime)} – ${timeFormat.format(endTime)}`;
}

/** Formats a shift's start as e.g. "February 3, 2026 3:00 PM". */
export function formatShiftStart({
  startTime,
  allDay,
}: Pick<ShiftTimes, "startTime" | "allDay">) {
  const date = longDateFormat.format(startTime);
  if (allDay) return `${date} · All day`;
  return `${date} ${timeFormat.format(startTime)}`;
}
