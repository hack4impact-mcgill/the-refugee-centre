import type { AssignmentStatus, Attendance } from "@/generated/prisma/enums";
import { RANKING_CONFIG } from "@/lib/ranking/config";
import { allDaySpanDays } from "@/lib/shifts";

/** One row of the History page: one volunteer offered one shift. */
export type ShiftHistoryRow = {
  /** The shift assignment's id. */
  id: string;
  volunteerId: string;
  volunteerName: string;
  /** The shift's position; null when the shift has none. */
  position: string | null;
  startTime: Date;
  allDay: boolean;
  statusLabel: string;
  /** Null unless the volunteer attended. */
  hours: number | null;
};

type ShiftTimes = { startTime: Date; endTime: Date; allDay: boolean };

const ATTENDANCE_LABELS: Record<Attendance, string> = {
  ATTENDED: "Showed Up",
  NO_SHOW: "No-Show",
  EXCUSED: "Excused",
  UNMARKED: "Not Marked",
};

const STATUS_LABELS: Record<Exclude<AssignmentStatus, "ACCEPTED">, string> = {
  PENDING: "Pending",
  REJECTED: "Declined",
  EXPIRED: "Expired",
  WITHDRAWN: "Withdrawn",
  CANCELLED_BY_VOLUNTEER: "Cancelled",
};

/** Every label `historyStatusLabel` can return, for filters. */
export const HISTORY_STATUS_LABELS = [
  ...Object.values(ATTENDANCE_LABELS),
  ...Object.values(STATUS_LABELS),
];

/**
 * Accepted shifts are described by their attendance ("Showed Up"), and every
 * other offer by how it ended ("Declined").
 */
export function historyStatusLabel(
  status: AssignmentStatus,
  attendance: Attendance,
) {
  return status === "ACCEPTED"
    ? ATTENDANCE_LABELS[attendance]
    : STATUS_LABELS[status];
}

/** An accepted shift that hasn't started, so has no attendance yet. */
export const UPCOMING_LABEL = "Upcoming";

/** A volunteer's history: upcoming shifts first, then the History labels. */
export const VOLUNTEER_HISTORY_LABELS = [
  UPCOMING_LABEL,
  ...HISTORY_STATUS_LABELS,
];

/**
 * `historyStatusLabel`, except an accepted shift that hasn't started is
 * "Upcoming" rather than "Not Marked".
 */
export function volunteerHistoryLabel(
  status: AssignmentStatus,
  attendance: Attendance,
  startTime: Date,
  now: Date,
) {
  if (status === "ACCEPTED" && startTime > now) return UPCOMING_LABEL;
  return historyStatusLabel(status, attendance);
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
