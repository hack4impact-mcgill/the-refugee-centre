import type { EventInput } from "@fullcalendar/react";
import type { Language, ShiftLocation } from "@/generated/prisma/enums";
import { defaultEndDate, plainDateOf, type RepeatRule } from "@/lib/recurrence";
import {
  addressFor,
  TRC_ADDRESS,
  type SeriesScope,
  type ShiftInput,
  type ShiftRecord,
} from "@/lib/schemas/shift";
import type { PositionOption } from "@/lib/schemas/position";

/** The rule of the series a shift belongs to, as saved */
export type SavedRecurrence = RepeatRule & { id: string };

/** Saved in extendedProps */
export type ShiftDetails = {
  /** What the shift is for, also its title. Null until a new shift has one. */
  position: PositionOption | null;
  location: ShiftLocation;
  /**
   * The Offsite address the user typed. Kept while switching to TRC or Remote
   * (which have no editable address) so switching back doesn't lose it.
   */
  address: string;
  requiredLanguages: Language[];
  preferredLanguages: Language[];
  volunteersNeeded: number;
  notes: string;
  recurrence: SavedRecurrence | null;
};

export const EMPTY_SHIFT_DETAILS: ShiftDetails = {
  position: null,
  location: "TRC",
  address: "",
  requiredLanguages: [],
  preferredLanguages: [],
  volunteersNeeded: 1,
  notes: "",
  recurrence: null,
};

/** What the calendar shows for a new shift until it has a position */
export const UNTITLED_SHIFT = "New shift";

export type ShiftDraft = ShiftDetails & {
  id: string;
  start: Date;
  end: Date;
  allDay: boolean;
  isNew: boolean;
  revert: (() => void) | null;
  /** How the shift should repeat, as edited in the popup (null: it doesn't) */
  repeat: RepeatRule | null;
  /** When the shift starts as saved, before any drag (null for a new shift) */
  savedStart: Date | null;
  /**
   * The row of the Volunteers tab (a volunteer's id, or EMPTY_ROW) its popup
   * opens at, rather than on the summary
   */
  openRow?: string;
};

/** The calendar title of a shift being edited */
export function titleOf(draft: ShiftDraft) {
  return draft.position?.name ?? UNTITLED_SHIFT;
}

/** The request body for a draft, which can only be saved with a `position` */
export function inputOf(
  draft: ShiftDraft,
  position: PositionOption,
): ShiftInput {
  return {
    positionId: position.id,
    location: draft.location,
    address: addressFor(draft.location, draft.address) ?? "",
    requiredLanguages: draft.requiredLanguages,
    preferredLanguages: draft.preferredLanguages,
    volunteersNeeded: draft.volunteersNeeded,
    notes: draft.notes,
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
  const { recurrence } = shift;
  const details: ShiftDetails = {
    position: shift.position,
    location: shift.location,
    // TRC's address is fixed, so only an Offsite one is worth editing.
    address: shift.location === "Offsite" ? (shift.address ?? "") : "",
    requiredLanguages: shift.requiredLanguages,
    preferredLanguages: shift.preferredLanguages,
    volunteersNeeded: shift.volunteersNeeded,
    notes: shift.notes ?? "",
    recurrence: recurrence && {
      id: recurrence.id,
      frequency: recurrence.frequency,
      interval: recurrence.interval,
      byWeekday: recurrence.byWeekday,
      // A `date` column comes back as midnight UTC.
      endDate: recurrence.endDate.slice(0, 10),
    },
  };
  return {
    id: shift.id,
    title: shift.position.name,
    start: shift.startTime,
    end: shift.endTime,
    allDay: shift.allDay,
    className: shiftEventClass(shift.id),
    extendedProps: details,
  };
}

/** The editable copy of a saved series' rule */
export function repeatOf(
  recurrence: SavedRecurrence | null,
): RepeatRule | null {
  if (!recurrence) return null;
  const { frequency, interval, byWeekday, endDate } = recurrence;
  return { frequency, interval, byWeekday, endDate };
}

export function sameRule(a: RepeatRule | null, b: RepeatRule | null) {
  if (!a || !b) return a === b;
  return (
    a.frequency === b.frequency &&
    a.interval === b.interval &&
    a.endDate === b.endDate &&
    [...a.byWeekday].sort().join() === [...b.byWeekday].sort().join()
  );
}

/** Whether the popup changed how the shift repeats */
export function repeatChanged(draft: ShiftDraft) {
  return !sameRule(draft.repeat, repeatOf(draft.recurrence));
}

/**
 * Whether the popup changed the repeat pattern itself (how often, which
 * weekdays, or stopping it), rather than only when the series ends.
 */
export function patternChanged(draft: ShiftDraft) {
  const saved = repeatOf(draft.recurrence);
  const next = draft.repeat;
  if (!saved || !next) return saved !== next;
  return !sameRule({ ...next, endDate: saved.endDate }, saved);
}

/** Whether the shift was moved to another day (not just another time) */
export function dateChanged(draft: ShiftDraft) {
  return (
    draft.savedStart !== null &&
    !plainDateOf(draft.start).equals(plainDateOf(draft.savedStart))
  );
}

/**
 * Which shifts of its series an edit of a series shift may apply to, and why
 * the others aren't offered. Mirrors the checks in `updateShift`.
 */
export function editScopes(draft: ShiftDraft): {
  allowed: SeriesScope[];
  note: string | null;
} {
  const moved = dateChanged(draft);
  if (repeatChanged(draft)) {
    if (moved) {
      return {
        allowed: [],
        note: "Moving a shift to another day and changing how it repeats have to be saved separately.",
      };
    }
    if (patternChanged(draft)) {
      return {
        allowed: ["following"],
        note: "A new repeat rule applies from this shift on.",
      };
    }
    return {
      allowed: ["following", "all"],
      note: "A new end date can't apply to one shift only.",
    };
  }
  if (moved) {
    return {
      allowed: ["this"],
      note: "Moving a shift to another day only applies to this shift.",
    };
  }
  return { allowed: ["this", "following", "all"], note: null };
}

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const WORK_WEEK = [1, 2, 3, 4, 5];

/** ISO weekday (1 = Monday … 7 = Sunday) of a local date */
function isoWeekday(date: Date) {
  return date.getDay() || 7;
}

/** E.g. "Weekly on Tuesday", for a series whose first shift is on `start` */
export function describeRepeat(rule: RepeatRule, start: Date) {
  const every = (unit: string) =>
    rule.interval === 1 ? null : `Every ${rule.interval} ${unit}s`;
  switch (rule.frequency) {
    case "Daily":
      return every("day") ?? "Daily";
    case "Weekly": {
      const days = rule.byWeekday.length
        ? [...rule.byWeekday].sort()
        : [isoWeekday(start)];
      if (rule.interval === 1 && days.join() === WORK_WEEK.join()) {
        return "Every weekday (Mon–Fri)";
      }
      const names = days.map((day) => WEEKDAYS[day - 1]).join(", ");
      return `${every("week") ?? "Weekly"} on ${names}`;
    }
    case "Monthly":
      return `${every("month") ?? "Monthly"} on day ${start.getDate()}`;
  }
}

/**
 * The repeat dropdown's choices for a shift starting on `start`: "Does not
 * repeat" (null), then the presets. A saved rule none of them matches (e.g.
 * weekly on another day, after the shift was moved) is listed too.
 */
export function repeatChoices(draft: ShiftDraft): (RepeatRule | null)[] {
  const endDate = draft.repeat?.endDate ?? defaultEndDate(draft.start);
  const rule = (frequency: RepeatRule["frequency"], byWeekday: number[] = []) =>
    ({ frequency, interval: 1, byWeekday, endDate }) satisfies RepeatRule;
  const presets = [
    rule("Daily"),
    rule("Weekly", [isoWeekday(draft.start)]),
    rule("Weekly", WORK_WEEK),
    rule("Monthly"),
  ];
  const current = draft.repeat;
  const isPreset = presets.some((preset) => sameRule(preset, current));
  return [null, ...(current && !isPreset ? [current] : []), ...presets];
}

/** The calendar views a link can open the Schedule in */
export type CalendarView = "timeGridWeek" | "dayGridMonth";

/** A link to the Schedule, opened at a shift with its popup showing */
export type ShiftFocus = {
  shiftId: string;
  /** The shift's day in the centre's time zone, e.g. "2026-12-17" */
  date: string;
  /** Month for all-day shifts, which the week view doesn't show */
  view: CalendarView;
};

/** The Schedule URL that opens a shift's popup (read by `shiftFocusOf`) */
export function shiftCalendarHref({
  id,
  startTime,
  allDay,
}: {
  id: string;
  startTime: Date;
  allDay: boolean;
}) {
  const params = new URLSearchParams({
    shift: id,
    date: plainDateOf(startTime).toString(),
  });
  if (allDay) params.set("view", "month");
  return `/shifts?${params}`;
}

/** The shift a Schedule URL's search params open, if any */
export function shiftFocusOf(
  params: Record<string, string | string[] | undefined>,
): ShiftFocus | null {
  const { shift, date, view } = params;
  if (typeof shift !== "string" || typeof date !== "string") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return {
    shiftId: shift,
    date,
    view: view === "month" ? "dayGridMonth" : "timeGridWeek",
  };
}

/** Used in shift pop up to find event on the page for anchoring */
export function shiftEventClass(id: string) {
  return `shift-${id}`;
}

/** Get draft popup extra fields (not from FullCalendar) */
export function detailsOf(draft: ShiftDraft): ShiftDetails {
  return {
    position: draft.position,
    location: draft.location,
    address: draft.address,
    requiredLanguages: draft.requiredLanguages,
    preferredLanguages: draft.preferredLanguages,
    volunteersNeeded: draft.volunteersNeeded,
    notes: draft.notes,
    recurrence: draft.recurrence,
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

/** "Tue, Jan 27, 9:15 AM – 10:15 AM", or an all-day shift's days */
export function formatWhen({
  start,
  end,
  allDay,
}: Pick<ShiftDraft, "start" | "end" | "allDay">) {
  if (allDay) {
    const last = lastAllDayDate(end);
    if (isSameDay(start, last)) return shortDayFormat.format(start);
    return `${shortDayFormat.format(start)} – ${shortDayFormat.format(last)}`;
  }
  return `${shortDayFormat.format(start)}, ${timeFormat.format(start)} – ${timeFormat.format(end)}`;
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

/**
 * One line each: "The Refugee Centre" then its address at TRC, just the
 * address for Offsite ("Offsite" if none was given), or "Remote"
 */
export function locationLines({
  location,
  address,
}: {
  location: ShiftLocation;
  address: string | null;
}) {
  if (location === "TRC") return ["The Refugee Centre", TRC_ADDRESS];
  if (location === "Offsite") return [address?.trim() || "Offsite"];
  return ["Remote"];
}

export function formatTimeLine(draft: ShiftDraft) {
  if (draft.allDay) {
    const days = allDaySpanDays(draft.start, draft.end);
    return `All day · ${days} ${days === 1 ? "day" : "days"}`;
  }

  const range = `${timeFormat.format(draft.start)} – ${timeFormat.format(draft.end)}`;
  return `${range} · ${formatDuration(draft.start, draft.end)}`;
}
