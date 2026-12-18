"use client";

import { useMemo, useRef, useState, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import {
  useCalendarController,
  type DateSelectInfo,
  type DatesSetInfo,
  type EventApi,
  type EventClickInfo,
  type EventDisplayInfo,
  type EventDropInfo,
  type EventInput,
  type EventResizeDoneInfo,
} from "@fullcalendar/react";
import classicThemePlugin from "@fullcalendar/react/themes/classic";
import dayGridPlugin from "@fullcalendar/react/daygrid";
import timeGridPlugin from "@fullcalendar/react/timegrid";
import interactionPlugin from "@fullcalendar/react/interaction";
import { BsChevronLeft, BsChevronRight } from "react-icons/bs";
import { FaMagic, FaPaperPlane } from "react-icons/fa";

import type { ConfirmationRequired } from "@/app/api/shifts/[id]/route";
import ConfirmDialog from "@/components/confirm-dialog";
import { toast } from "@/components/toast";
import {
  EMPTY_SHIFT_DETAILS,
  describeRepeat,
  detailsFromEvent,
  detailsOf,
  eventOf,
  inputOf,
  repeatChanged,
  repeatOf,
  shiftEventClass,
  summarizeShift,
  titleOf,
  type ShiftDraft,
  type ShiftEvent,
  type ShiftFocus,
} from "@/lib/shifts";
import type {
  RecurrenceInput,
  SeriesScope,
  ShiftInput,
  ShiftRecord,
} from "@/lib/schemas/shift";
import type { PositionOption } from "@/lib/schemas/position";
import { volunteerCount, type VolunteerOption } from "@/lib/assignments";
import AutoAssignConfirmation from "./auto-assign-confirmation";
import ShiftConfirmation from "./shift-confirmation";
import ShiftPopup from "./shift-popup";
import { trackShiftOutline, untrackShiftOutline } from "./shift-outline";
import {
  createStickyDrag,
  DAY_CELL_CLASS,
  DAY_LANE_CLASS,
  SHIFT_CLASS,
  spansDays,
} from "./sticky-drag";

import "@fullcalendar/react/skeleton.css";
import "@fullcalendar/react/themes/classic/theme.css";
import "./calendar-palette.css";

const VIEWS = [
  { type: "timeGridWeek", label: "Week" },
  { type: "dayGridMonth", label: "Month" },
];

const actionButtonClassName =
  "flex h-9.5 cursor-pointer items-center gap-3 rounded-lg bg-navy-400 px-3 py-2 text-body1 leading-5.5 text-navy-900 transition-colors hover:bg-navy-500";

const navButtonClassName =
  "flex h-9.5 cursor-pointer items-center rounded-lg px-3 py-2 text-navy-900 transition-colors hover:bg-sandstone-300";

const todayButtonClassName =
  "flex h-9.5 cursor-pointer items-center rounded-lg border border-sandstone-300 px-3 py-2 text-body1 text-navy-900 transition-colors hover:bg-sandstone-300";

/** The hour the week view ends at */
const CLOSING_HOUR = 22;
const HOUR_MS = 60 * 60 * 1000;

/** A press that moves this far (px) or lasts this long (ms) isn't a click */
const DRAG_DISTANCE = 5;
const HOLD_MS = 300;

/**
 * How long (ms) a shift takes to fade to see-through as a drag starts, and
 * back to solid on release (see .shift-preview in calendar-palette.css)
 */
const SHIFT_FADE_MS = 220;
/**
 * How long (ms) after release the shift drawn in the preview's place counts
 * as landing, for FullCalendar to draw it (it then fades in to solid)
 */
const LANDING_MS = 500;
/**
 * How long (ms) after new dates load their shifts count as just loaded, for
 * FullCalendar to draw them (they then fade in, see .shift-reveal)
 */
const REVEAL_MS = 500;

/**
 * Dragging, or pressing and holding, makes a shift of exactly the time selected.
 * A click only selects one 15-minute step, so it makes a one-hour shift instead,
 * starting earlier if it would run past closing time. A shift is never longer
 * than its day.
 */
function newShiftTimes(
  { start, end, allDay }: DateSelectInfo,
  clicked: boolean,
) {
  const closing = new Date(start);
  closing.setHours(allDay ? 24 : CLOSING_HOUR, 0, 0, 0);
  if (spansDays(start, end)) return { start, end: closing };
  if (!clicked || allDay || end.getTime() - start.getTime() >= HOUR_MS) {
    return { start, end };
  }
  const newEnd = Math.min(start.getTime() + HOUR_MS, closing.getTime());
  return { start: new Date(newEnd - HOUR_MS), end: new Date(newEnd) };
}

/** Hides the grid's line at each half hour (FullCalendar's minor slots) */
function halfHourLineClass({ isMinor }: { isMinor: boolean }) {
  return isMinor ? "slot-line-hidden" : "";
}

function todayLabelClass({ isToday }: { isToday: boolean }) {
  return isToday
    ? "rounded-full bg-navy-700 px-2 font-bold text-sandstone-200"
    : "";
}

/**
 * While dragging out a new shift or moving one, FullCalendar draws a mirror of
 * it under the pointer. That mirror looks provisional (see
 * calendar-palette.css) until released, when the shift is drawn solid again.
 * Resizing keeps the usual look. The shift just released (`landingId`) fades
 * back in to solid. The open shift (`open`) lifts up with a shadow, and gets
 * its outline too while its popup shows the form. Every shift has `shift`, so
 * the open one's shadow eases back down when it closes. Shifts drawn just
 * after new dates load (`revealing`) fade in.
 */
function shiftClass(
  info: EventDisplayInfo,
  open: { id: string; editing: boolean } | undefined,
  landingId: string | undefined,
  revealing: boolean,
) {
  const isPreview = info.isMirror && !info.isResizing;
  const isOpen = open !== undefined && info.event.id === open.id;
  return [
    SHIFT_CLASS,
    revealing && !info.isMirror && "shift-reveal",
    isPreview && "shift-preview",
    !info.isMirror && info.event.id === landingId && "shift-landing",
    isOpen && "shift-open",
    (isPreview || (isOpen && open.editing)) && "shift-outlined",
  ]
    .filter(Boolean)
    .join(" ");
}

const FullCalendar = dynamic(() => import("@fullcalendar/react"), {
  ssr: false,
});

/**
 * For a shift in a series, `scope` is which of its shifts the edit applies
 * to. `recurrence` is only sent when the repeat rule changed (null: stop
 * repeating).
 */
type SeriesChange = {
  scope?: SeriesScope;
  recurrence?: RecurrenceInput | null;
  /** Save even if it removes shifts volunteers were offered */
  confirm?: boolean;
  /** For a new shift: volunteers to assign to it, or to its whole series */
  volunteerIds?: string[];
};

/**
 * The server wants a second confirmation first: the change removes shifts
 * that were offered to `affectedVolunteers` volunteers.
 */
class ConfirmationNeeded extends Error {
  constructor(readonly affectedVolunteers: number) {
    super("The change needs confirming");
  }
}

/**
 * The server refused the change (a 400), e.g. fewer volunteers than are
 * assigned. The message says why.
 */
class ShiftRejected extends Error {}

async function saveShift(
  input: ShiftInput,
  id?: string,
  change?: SeriesChange,
) {
  const response = await fetch(id ? `/api/shifts/${id}` : "/api/shifts", {
    method: id ? "PATCH" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, ...change }),
  });
  if (response.status === 409) {
    const body: ConfirmationRequired = await response.json();
    throw new ConfirmationNeeded(body.affectedVolunteers);
  }
  if (response.status === 400) {
    const body: { error?: string } = await response.json().catch(() => ({}));
    throw new ShiftRejected(body.error ?? "The shift couldn't be saved.");
  }
  if (!response.ok) throw new Error(await response.text());
  return eventOf(await response.json());
}

/**
 * Deletes a shift, or for a shift in a series the ones `scope` picks. Returns
 * the number of volunteers affected when the server wants a second
 * confirmation (some of those shifts have started and were offered to
 * volunteers), else null.
 */
async function removeShift(
  id: string,
  {
    scope = "this",
    confirm = false,
  }: { scope?: SeriesScope; confirm?: boolean } = {},
) {
  const params = new URLSearchParams({ scope });
  if (confirm) params.set("confirm", "true");
  const response = await fetch(`/api/shifts/${id}?${params}`, {
    method: "DELETE",
  });
  if (response.status === 409) {
    const body: ConfirmationRequired = await response.json();
    return body.affectedVolunteers;
  }
  if (!response.ok && response.status !== 404) {
    throw new Error(await response.text());
  }
  return null;
}

/** The confirmation dialog's text, for saving or deleting shifts that were offered */
function confirmationText({
  action,
  affectedVolunteers,
  scope,
}: {
  action: "save" | "delete";
  affectedVolunteers: number;
  scope: SeriesScope;
}) {
  const who =
    affectedVolunteers === 1
      ? "1 volunteer was"
      : `${affectedVolunteers} volunteers were`;

  if (action === "save") {
    return {
      title: "Remove offered shifts?",
      message: `This change removes shifts that ${who} offered. Their offers go too, along with the shift history of any of these shifts that has started. This can't be undone.`,
      confirmLabel: "Yes, save changes",
      pendingLabel: "Saving…",
    };
  }

  // Deleting more than the open shift (the series' following or all shifts)
  if (scope !== "this") {
    return {
      title: "Delete shifts that have started?",
      message: `Some of these shifts have already started, and ${who} offered them. Deleting removes them from their shift history and counts. This can't be undone.`,
      confirmLabel: "Yes, delete shifts",
      pendingLabel: "Deleting…",
    };
  }
  return {
    title: "Delete a past shift?",
    message: `This shift has already started, and ${who} offered it. Deleting removes it from their shift history and counts. This can't be undone.`,
    confirmLabel: "Yes, delete shift",
    pendingLabel: "Deleting…",
  };
}

// View docs for FullCalendar callback functions: https://fullcalendar.io/docs/event-dragging-resizing

export default function Schedule({
  positions,
  volunteers,
  focus,
}: {
  /**
   * A shift to open on arrival, e.g. from the Upcoming page. The calendar
   * starts at its date and opens its popup once its shifts load.
   */
  focus: ShiftFocus | null;
  /**
   * Every position, alphabetically. Adding one from the popup revalidates
   * the page, which passes the new list down.
   */
  positions: PositionOption[];
  /** Every volunteer, alphabetically, for assigning to shifts */
  volunteers: VolunteerOption[];
}) {
  const calendar = useCalendarController();
  const todayButton = calendar.getButtonState().today;
  const [stickyDrag] = useState(createStickyDrag);
  const [shifts, setShifts] = useState<ShiftEvent[]>([]);
  const [draft, setDraft] = useState<ShiftDraft | null>(null);
  // Whether the open shift's popup shows the form rather than the summary
  // (reported by the popup, which owns that choice)
  const [editing, setEditing] = useState(false);
  // Where and when the mouse was last pressed on the calendar, to tell a click
  // from a drag or a hold
  const pressedAt = useRef({ x: 0, y: 0, time: 0 });
  // When the shift preview (FullCalendar's mirror) of this press was first
  // drawn, so each redraw carries on its fade; null until then.
  const previewShownAt = useRef<number | null>(null);
  // The shift drawn where a preview was released, which fades in to solid
  const landing = useRef<{ id: string; until: number } | null>(null);
  const [pending, setPending] = useState<"save" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Set when saving or deleting the open shift needs a second confirmation
  // (it would remove shifts volunteers were offered).
  const [confirming, setConfirming] = useState<{
    action: "save" | "delete";
    affectedVolunteers: number;
    scope: SeriesScope;
  } | null>(null);
  // The dates shown when "Send emails" was clicked, while its dialog is open
  const [sendRange, setSendRange] = useState<{
    start: Date;
    end: Date;
  } | null>(null);
  // The dates shown when "Auto-assign vacancies" was clicked, while it's open
  const [autoAssignRange, setAutoAssignRange] = useState<{
    start: Date;
    end: Date;
  } | null>(null);
  // Bumped to remount an open shift popup: after offers are sent, so it reloads
  // its statuses, and when the "Send emails" dialog opens a shift at a row
  const [popupVersion, setPopupVersion] = useState(0);
  const loadController = useRef<AbortController | null>(null);
  const loadedRange = useRef<DatesSetInfo | null>(null);
  // Whether new dates' shifts are loading (not a reload of the dates shown),
  // which shows the loading bar
  const [loading, setLoading] = useState(false);
  // Until when shifts being drawn count as just loaded, to fade them in
  const revealUntil = useRef(0);
  // The shift to open once the first dates load, then null
  const focusedShiftId = useRef(focus?.shiftId ?? null);

  /**
   * Loads the shifts of the dates shown, with the loading bar for new dates.
   * A `quiet` reload of the dates already shown (after a change) has no bar,
   * and keeps the shifts drawn until the new ones replace them.
   */
  async function loadShifts(info: DatesSetInfo, { quiet = false } = {}) {
    loadedRange.current = info;
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    if (!quiet) setLoading(true);

    const params = new URLSearchParams({
      start: info.start.toISOString(),
      end: info.end.toISOString(),
    });
    try {
      const response = await fetch(`/api/shifts?${params}`, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(await response.text());
      const records: ShiftRecord[] = await response.json();
      const events = records.map(eventOf);
      if (!quiet) revealUntil.current = performance.now() + REVEAL_MS;
      setShifts(events);
      setLoading(false);
      setError(null);
      openFocusedShift(events);
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error(err);
      setLoading(false);
      setError("Couldn't load shifts.");
    }
  }

  /** Reloads the shown dates, after a change to more than one shift */
  async function reloadShifts() {
    if (loadedRange.current) {
      await loadShifts(loadedRange.current, { quiet: true });
    }
  }

  // A brand new shift isn't in `shifts` yet, so it is appended here from the
  // draft to make it show up on the calendar.
  //
  // useMemo keeps the array's identity stable between renders. FullCalendar
  // only treats `events` as unchanged when it gets the same array, or one whose
  // items are all === to the previous ones. The appended draft event is a new
  // object every time this runs, so without useMemo any re-render (e.g.
  // `pending` flipping while saving) would look like an event change and make
  // FullCalendar process every shift again. With it, the array is only rebuilt
  // when `shifts` or `draft` actually change.
  //
  // When no new shift is being drafted, `shifts` is returned as is: it comes
  // straight from state, so its identity is already stable.
  const events = useMemo<EventInput[]>(() => {
    if (!draft?.isNew) return shifts;
    return [
      ...shifts,
      {
        id: draft.id,
        title: titleOf(draft),
        start: draft.start,
        end: draft.end,
        allDay: draft.allDay,
        className: shiftEventClass(draft.id),
        extendedProps: detailsOf(draft),
      },
    ];
  }, [shifts, draft]);

  /** Starts a shift preview's fade, or carries it on after a redraw */
  function handlePreviewMount(el: HTMLElement) {
    const now = performance.now();
    previewShownAt.current ??= now;
    el.style.setProperty(
      "--shift-preview-delay",
      `${previewShownAt.current - now}ms`,
    );
  }

  /** On release, has the shift drawn in the preview's place fade in */
  function land(id: string) {
    if (previewShownAt.current === null) return;
    previewShownAt.current = null;
    landing.current = { id, until: performance.now() + LANDING_MS };
  }

  function handleSelect(info: DateSelectInfo) {
    const { jsEvent } = info;
    const { x, y, time } = pressedAt.current;
    const clicked =
      jsEvent !== null &&
      jsEvent.timeStamp - time < HOLD_MS &&
      Math.hypot(jsEvent.clientX - x, jsEvent.clientY - y) < DRAG_DISTANCE;
    const id = crypto.randomUUID();
    land(id);
    setDraft({
      ...EMPTY_SHIFT_DETAILS,
      id,
      ...newShiftTimes(info, clicked),
      allDay: info.allDay,
      isNew: true,
      revert: null,
      repeat: null,
      savedStart: null,
    });
    info.view.calendar.unselect();
  }

  function handleShiftClick({ event }: EventClickInfo) {
    // A new shift is already open, and has no saved details to show
    if (draft?.isNew && draft.id === event.id) return;
    openShift(event);
  }

  /**
   * Opens a shift from the "Send emails" dialog, closing the dialog, as if
   * `row` (a volunteer's id, or EMPTY_ROW) was clicked in its summary
   */
  function openShiftAt(id: string, row: string) {
    // The popup can still be open if the dialog was opened by keyboard
    discardDraft();
    const event = calendar.view?.calendar.getEventById(id);
    if (!event) {
      toast.error("Couldn't open the shift", {
        description: "Refresh the page and try again.",
      });
      return;
    }
    setSendRange(null);
    setPopupVersion((version) => version + 1);
    openShift(event, row);
  }

  /**
   * Opens a saved shift's popup, on its summary unless given an `openRow`.
   * Takes a calendar event, or the same fields of a shift that isn't drawn yet
   * (see `openFocusedShift`).
   */
  function openShift(
    event: Pick<EventApi, "id" | "start" | "end" | "allDay" | "extendedProps">,
    openRow?: string,
  ) {
    const start = event.start ?? new Date();
    const details = detailsFromEvent(event.extendedProps);

    setDraft({
      ...details,
      id: event.id,
      start,
      end: event.end ?? start,
      allDay: event.allDay,
      isNew: false,
      revert: null,
      repeat: repeatOf(details.recurrence),
      savedStart: start,
      openRow,
    });
  }

  /**
   * On the first load, opens the shift the page was linked to, if it is still
   * there, and drops it from the URL so reloading doesn't open it again.
   */
  function openFocusedShift(events: ShiftEvent[]) {
    const id = focusedShiftId.current;
    if (!id) return;
    focusedShiftId.current = null;
    window.history.replaceState(null, "", window.location.pathname);

    const event = events.find((shift) => shift.id === id);
    if (!event) return;
    // FullCalendar hasn't drawn it yet, so there's no calendar event to pass.
    openShift({
      id,
      start: new Date(event.start),
      end: new Date(event.end),
      allDay: event.allDay,
      extendedProps: event.extendedProps,
    });
  }

  function handleShiftChange(info: EventDropInfo | EventResizeDoneInfo) {
    const { event, oldEvent } = info;
    // Pushed against the edge of the calendar it was already at
    if (
      event.start?.getTime() === oldEvent.start?.getTime() &&
      event.end?.getTime() === oldEvent.end?.getTime()
    ) {
      return;
    }
    const start = event.start ?? new Date();

    setDraft((current) => {
      const sameShift = current?.id === event.id;
      const isNew = sameShift && current.isNew;
      const details = sameShift
        ? detailsOf(current)
        : detailsFromEvent(event.extendedProps);

      return {
        ...details,
        id: event.id,
        start,
        end: event.end ?? start,
        allDay: event.allDay,
        isNew,
        revert: isNew ? null : (sameShift && current.revert) || info.revert,
        repeat: sameShift ? current.repeat : repeatOf(details.recurrence),
        savedStart: isNew ? null : savedStartOf(event.id),
      };
    });
  }

  /** When a shift starts as last loaded from the API (before any drag) */
  function savedStartOf(id: string) {
    const saved = shifts.find((shift) => shift.id === id);
    return saved ? new Date(saved.start) : null;
  }

  function discardDraft() {
    draft?.revert?.();
    setDraft(null);
    setConfirming(null);
  }

  /**
   * Replaces the open (saved, unedited) shift with an unsaved copy of it on
   * the next day, which opens in the form to adjust and create. Volunteers
   * aren't copied, and the copy is a one-off even when the original repeats.
   */
  function duplicateDraft() {
    if (!draft) return;
    // setDate keeps the same clock time across a daylight-saving change.
    const nextDay = (date: Date) => {
      const moved = new Date(date);
      moved.setDate(moved.getDate() + 1);
      return moved;
    };
    setConfirming(null);
    setDraft({
      ...detailsOf(draft),
      recurrence: null,
      id: crypto.randomUUID(),
      start: nextDay(draft.start),
      end: nextDay(draft.end),
      allDay: draft.allDay,
      isNew: true,
      revert: null,
      repeat: null,
      savedStart: null,
    });
  }

  function addShift(shift: ShiftEvent) {
    setShifts((current) => [...current, shift]);
  }

  function replaceShift(shift: ShiftEvent) {
    setShifts((current) =>
      current.map((other) => (other.id === shift.id ? shift : other)),
    );
  }

  /**
   * After assigning volunteers to the open shift raised its preferred number
   * on the server, raises it on the calendar and in the draft too.
   */
  function handleAssignmentsSaved(id: string, volunteersNeeded: number) {
    setShifts((current) =>
      current.map((shift) =>
        shift.id === id
          ? {
              ...shift,
              extendedProps: { ...shift.extendedProps, volunteersNeeded },
            }
          : shift,
      ),
    );
    setDraft((current) =>
      current?.id === id && current.volunteersNeeded < volunteersNeeded
        ? { ...current, volunteersNeeded }
        : current,
    );
  }

  function dropShift(id: string) {
    setShifts((current) => current.filter((shift) => shift.id !== id));
  }

  async function saveDraft(
    scope: SeriesScope = "this",
    {
      confirm = false,
      volunteerIds = [],
    }: { confirm?: boolean; volunteerIds?: string[] } = {},
  ) {
    // The popup only saves a shift once it has a position.
    const position = draft?.position;
    if (!draft || !position || pending) return;
    setPending("save");
    const ruleChanged = repeatChanged(draft);
    const recurrence = ruleChanged ? draft.repeat : undefined;
    try {
      const saved = await saveShift(
        inputOf(draft, position),
        draft.isNew ? undefined : draft.id,
        draft.isNew
          ? { recurrence: recurrence ?? undefined, volunteerIds }
          : { scope, recurrence, confirm },
      );
      const assigned = volunteerIds.length
        ? ` · ${volunteerCount(volunteerIds.length)} assigned`
        : "";
      setConfirming(null);
      setDraft(null);
      setError(null);

      if (draft.isNew && draft.repeat) {
        await reloadShifts();
        toast.success("Repeating shift created", {
          description: `${summarizeShift(saved)} · ${describeRepeat(draft.repeat, draft.start)}${assigned}`,
        });
      } else if (draft.isNew) {
        addShift(saved);
        toast.success("Shift created", {
          description: `${summarizeShift(saved)}${assigned}`,
        });
      } else if (ruleChanged || (draft.recurrence && scope !== "this")) {
        // Several shifts changed, some added or removed: reload them all.
        await reloadShifts();
        toast.success(
          scope === "all"
            ? "All shifts in the series updated"
            : scope === "following"
              ? "This and following shifts updated"
              : "Shift updated",
          { description: summarizeShift(saved) },
        );
      } else {
        replaceShift(saved);
        toast.success("Shift updated", {
          description: summarizeShift(saved),
        });
      }
    } catch (err) {
      if (err instanceof ConfirmationNeeded) {
        setConfirming({
          action: "save",
          affectedVolunteers: err.affectedVolunteers,
          scope,
        });
        return;
      }
      console.error(err);
      setConfirming(null);
      setError(
        err instanceof ShiftRejected
          ? err.message
          : "Couldn't save the shift. Try again.",
      );
    } finally {
      setPending(null);
    }
  }

  async function deleteDraft({
    scope = "this",
    confirm = false,
  }: { scope?: SeriesScope; confirm?: boolean } = {}) {
    if (!draft || draft.isNew || pending) return;
    setPending("delete");
    const deleted = shifts.find((shift) => shift.id === draft.id);
    try {
      const affected = await removeShift(draft.id, { scope, confirm });
      if (affected !== null) {
        setConfirming({
          action: "delete",
          affectedVolunteers: affected,
          scope,
        });
        return;
      }
      setConfirming(null);
      setDraft(null);
      setError(null);

      if (draft.recurrence && scope !== "this") {
        await reloadShifts();
        toast.success(
          scope === "all"
            ? "All shifts in the series deleted"
            : "This and following shifts deleted",
          { description: deleted && summarizeShift(deleted) },
        );
        return;
      }

      dropShift(draft.id);
      toast.success("Shift deleted", {
        description: deleted && summarizeShift(deleted),
      });
    } catch (err) {
      console.error(err);
      setConfirming(null);
      setError("Couldn't delete the shift. Try again.");
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <div className="flex items-center justify-between border-b border-sandstone-300 px-8 py-4">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            title={todayButton.hint || undefined}
            onClick={() => calendar.today()}
            className={todayButtonClassName}
          >
            Today
          </button>
          <div className="flex items-center">
            <button
              type="button"
              aria-label="Previous"
              onClick={() => calendar.prev()}
              className={navButtonClassName}
            >
              <BsChevronLeft aria-hidden className="size-5.5" />
            </button>
            <button
              type="button"
              aria-label="Next"
              onClick={() => calendar.next()}
              className={navButtonClassName}
            >
              <BsChevronRight aria-hidden className="size-5.5" />
            </button>
          </div>
          <h2 className="min-h-5 min-w-60 text-h6" aria-live="polite">
            {calendar.view?.title}
          </h2>
          <div
            role="group"
            aria-label="Calendar view"
            className="flex rounded-lg border border-sandstone-300 p-0.5"
          >
            {VIEWS.map(({ type, label }) => {
              const isActive = calendar.view?.type === type;
              return (
                <button
                  key={type}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => calendar.changeView(type)}
                  className={`cursor-pointer rounded-md px-3 py-1 text-body1 transition-colors ${
                    isActive
                      ? "bg-navy-700 text-sandstone-200"
                      : "text-navy-900 hover:bg-sandstone-300"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex items-center gap-5">
          {error && (
            <p role="alert" className="text-body2 text-red-700">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              const range = loadedRange.current;
              if (range) {
                setAutoAssignRange({ start: range.start, end: range.end });
              }
            }}
            className={actionButtonClassName}
          >
            <FaMagic aria-hidden className="size-5.5" />
            Auto-assign vacancies
          </button>
          <button
            type="button"
            onClick={() => {
              const range = loadedRange.current;
              if (range) setSendRange({ start: range.start, end: range.end });
            }}
            className={actionButtonClassName}
          >
            <FaPaperPlane aria-hidden className="size-5.5" />
            Send emails
          </button>
        </div>
      </div>

      <div className="relative min-w-0 flex-1" aria-busy={loading}>
        {loading && (
          <div
            role="progressbar"
            aria-label="Loading shifts"
            className="calendar-loading"
          />
        )}
        <div
          className="absolute inset-0"
          style={{ "--shift-fade": `${SHIFT_FADE_MS}ms` } as CSSProperties}
          onPointerDownCapture={(event) => {
            pressedAt.current = {
              x: event.clientX,
              y: event.clientY,
              time: event.timeStamp,
            };
            previewShownAt.current = null;
            stickyDrag.onPress(event);
          }}
        >
          <FullCalendar
            controller={calendar}
            plugins={[
              classicThemePlugin,
              timeGridPlugin,
              dayGridPlugin,
              interactionPlugin,
              stickyDrag.plugin,
            ]}
            initialView={focus?.view ?? "timeGridWeek"}
            initialDate={focus?.date}
            headerToolbar={false}
            height="100%"
            dayHeaderInnerClass={todayLabelClass}
            dayCellTopInnerClass={todayLabelClass}
            // Empty time can be dragged over to create a shift (week, then month)
            dayLaneClass={`${DAY_LANE_CLASS} cursor-crosshair`}
            dayCellClass={`${DAY_CELL_CLASS} cursor-crosshair`}
            views={{
              // All-day shifts could only be resized to more days
              dayGridMonth: { eventDurationEditable: false },
              timeGridWeek: {
                titleFormat: {
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                },
                allDaySlot: false,
                slotMinTime: "09:00",
                slotMaxTime: `${CLOSING_HOUR}:00`,
                // Shifts are dragged out, moved and resized by the quarter
                // hour, though the grid only has a line every hour.
                snapDuration: "00:15",
                slotLaneClass: halfHourLineClass,
                slotHeaderClass: halfHourLineClass,
                nowIndicator: true,
                expandRows: true,
                // While dragging out a shift, only the shift itself shows, not
                // the shaded time slot behind it. (Month view has no shift
                // preview, so it keeps the highlight.)
                highlightClass: "invisible",
                // Same markup as FullCalendar's default, with the title above the time.
                eventContent: (info) => (
                  <>
                    <div className={`${info.titleClass} font-bold`}>
                      {info.event.title || " "}
                    </div>
                    {info.timeText && (
                      <div className={info.timeClass}>{info.timeText}</div>
                    )}
                  </>
                ),
              },
            }}
            events={events}
            datesSet={loadShifts}
            editable
            selectable
            selectMirror
            eventClass={(info) =>
              shiftClass(
                info,
                draft ? { id: draft.id, editing } : undefined,
                landing.current && performance.now() < landing.current.until
                  ? landing.current.id
                  : undefined,
                performance.now() < revealUntil.current,
              )
            }
            eventDidMount={({ el, isMirror, isResizing }) => {
              trackShiftOutline(el);
              if (isMirror && !isResizing) handlePreviewMount(el);
            }}
            eventWillUnmount={({ el }) => untrackShiftOutline(el)}
            select={handleSelect}
            // Refuses a resize into another day, by touch (the mouse can't)
            eventAllow={({ start, end }, shift) =>
              !spansDays(start, end) ||
              (shift?.start && shift.end
                ? spansDays(shift.start, shift.end)
                : false)
            }
            eventDragStart={stickyDrag.onDragStart}
            eventResizeStart={stickyDrag.onResizeStart}
            eventDragStop={({ event }) => land(event.id)}
            eventClick={handleShiftClick}
            eventDrop={handleShiftChange}
            eventResize={handleShiftChange}
          />
        </div>
      </div>

      {draft && (
        <ShiftPopup
          key={`${draft.id}:${popupVersion}`}
          draft={draft}
          positions={positions}
          volunteers={volunteers}
          onAssignmentsSaved={(volunteersNeeded) =>
            handleAssignmentsSaved(draft.id, volunteersNeeded)
          }
          onChange={(patch) =>
            setDraft((current) =>
              current ? { ...current, ...patch } : current,
            )
          }
          pending={pending}
          onSave={(scope, volunteerIds) => saveDraft(scope, { volunteerIds })}
          onDelete={(scope) => deleteDraft({ scope })}
          onDiscard={discardDraft}
          onDuplicate={duplicateDraft}
          onEditingChange={setEditing}
          suspended={confirming !== null}
        />
      )}

      {sendRange && (
        <ShiftConfirmation
          range={sendRange}
          onClose={() => setSendRange(null)}
          onSent={() => setPopupVersion((version) => version + 1)}
          onOpenShift={openShiftAt}
        />
      )}

      {autoAssignRange && (
        <AutoAssignConfirmation
          range={autoAssignRange}
          onClose={() => setAutoAssignRange(null)}
          onAccepted={() => {
            void reloadShifts();
            setPopupVersion((version) => version + 1);
          }}
        />
      )}

      {confirming && (
        <ConfirmDialog
          isOpen
          variant="danger"
          {...confirmationText(confirming)}
          pending={pending !== null}
          onConfirm={() => {
            const { action, scope } = confirming;
            if (action === "save") saveDraft(scope, { confirm: true });
            else deleteDraft({ scope, confirm: true });
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
    </>
  );
}
