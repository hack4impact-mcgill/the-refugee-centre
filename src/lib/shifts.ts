import type { EventInput } from "@fullcalendar/react";
import type { Language, ShiftLocation } from "@/generated/prisma/enums";
import {
  addressFor,
  type ShiftInput,
  type ShiftRecord,
} from "@/lib/schemas/shift";

/** Saved in extendedProps */
export type ShiftDetails = {
  location: ShiftLocation;
  /**
   * The Offsite address the user typed. Kept while switching to TRC or Remote
   * (which have no editable address) so switching back doesn't lose it.
   */
  address: string;
  requiredLanguages: Language[];
  preferredLanguages: Language[];
};

export const EMPTY_SHIFT_DETAILS: ShiftDetails = {
  location: "TRC",
  address: "",
  requiredLanguages: [],
  preferredLanguages: [],
};

export type ShiftDraft = ShiftDetails & {
  id: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  isNew: boolean;
  revert: (() => void) | null;
};

export function inputOf(draft: ShiftDraft): ShiftInput {
  return {
    ...detailsOf(draft),
    address: addressFor(draft.location, draft.address) ?? "",
    title: draft.title.trim() || "Untitled shift",
    startTime: draft.start.toISOString(),
    endTime: draft.end.toISOString(),
    allDay: draft.allDay,
  };
}

export type ShiftEvent = EventInput & {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  extendedProps: ShiftDetails;
};

export function eventOf(shift: ShiftRecord): ShiftEvent {
  const details: ShiftDetails = {
    location: shift.location,
    // TRC's address is fixed, so only an Offsite one is worth editing.
    address: shift.location === "Offsite" ? (shift.address ?? "") : "",
    requiredLanguages: shift.requiredLanguages,
    preferredLanguages: shift.preferredLanguages,
  };
  return {
    id: shift.id,
    title: shift.title,
    start: shift.startTime,
    end: shift.endTime,
    allDay: shift.allDay,
    className: shiftEventClass(shift.id),
    extendedProps: details,
  };
}

/** Used in shift pop up to find event on the page for anchoring */
export function shiftEventClass(id: string) {
  return `shift-${id}`;
}

/** Get draft popup extra fields (not from FullCalendar) */
export function detailsOf(draft: ShiftDraft): ShiftDetails {
  return {
    location: draft.location,
    address: draft.address,
    requiredLanguages: draft.requiredLanguages,
    preferredLanguages: draft.preferredLanguages,
  };
}

export function detailsFromEvent(props: Record<string, unknown>) {
  return props as ShiftDetails;
}

const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});

const shortDayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
});

const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

function isSameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** All-day ranges end at midnight of the day *after* the last day they cover. */
function lastAllDayDate(end: Date) {
  const inclusive = new Date(end);
  inclusive.setDate(inclusive.getDate() - 1);
  return inclusive;
}

function formatDuration(start: Date, end: Date) {
  const totalMinutes = Math.max(
    0,
    Math.round((end.getTime() - start.getTime()) / 60000),
  );
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours && minutes) return `${hours} hr ${minutes} min`;
  if (hours) return `${hours} hr`;
  return `${minutes} min`;
}

export function summarizeShift(event: ShiftEvent) {
  return `${event.title} · ${shortDayFormat.format(new Date(event.start))}`;
}

export function formatDateLine(draft: ShiftDraft) {
  if (!draft.allDay) return dayFormat.format(draft.start);

  const last = lastAllDayDate(draft.end);
  if (isSameDay(draft.start, last)) return dayFormat.format(draft.start);
  return `${shortDayFormat.format(draft.start)} – ${shortDayFormat.format(last)}`;
}

/**
 * How many days an all-day range covers. Rounding absorbs daylight saving's
 * 23 and 25 hour days.
 */
export function allDaySpanDays(start: Date, end: Date) {
  return (
    Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) || 1
  );
}

export function formatTimeLine(draft: ShiftDraft) {
  if (draft.allDay) {
    const days = allDaySpanDays(draft.start, draft.end);
    return `All day · ${days} ${days === 1 ? "day" : "days"}`;
  }

  const range = `${timeFormat.format(draft.start)} – ${timeFormat.format(draft.end)}`;
  return `${range} · ${formatDuration(draft.start, draft.end)}`;
}
