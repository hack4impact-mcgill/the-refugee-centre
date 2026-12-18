"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import type {
  DateSelectInfo,
  EventClickInfo,
  EventDropInfo,
  EventInput,
  EventResizeDoneInfo,
} from "@fullcalendar/react";
import classicThemePlugin from "@fullcalendar/react/themes/classic";
import timeGridPlugin from "@fullcalendar/react/timegrid";
import interactionPlugin from "@fullcalendar/react/interaction";
import { BsCheckCircleFill, BsTrash } from "react-icons/bs";

import {
  createStickyDrag,
  DAY_LANE_CLASS,
  SHIFT_CLASS,
  spansDays,
} from "@/app/shifts/sticky-drag";
import { updateVolunteerAvailability } from "@/app/volunteers/actions";
import { toast } from "@/components/toast";
import { DayOfWeek } from "@/generated/prisma/enums";
import type { AvailabilityWindow } from "@/lib/ranking/types";
import { formatDayName, formatTimeRange } from "@/lib/volunteers";

import "@fullcalendar/react/skeleton.css";
import "@fullcalendar/react/themes/classic/theme.css";
import "@/app/shifts/calendar-palette.css";

const DAYS = Object.values(DayOfWeek);
/**
 * The hours the week shows, in minutes from midnight: the same as the
 * Schedule's, so availability is only drawn when shifts can be.
 */
const OPENING_MINUTE = 9 * 60;
const CLOSING_MINUTE = 22 * 60;
/** A click (rather than a drag) selects less than this, in minutes */
const CLICK_MINUTES = 30;
/** How long a window made by a click is, in minutes */
const CLICKED_WINDOW_MINUTES = 60;

/**
 * Availability repeats every week, so the calendar always shows one fixed
 * week, which only its weekdays label. This one starts on a Monday, as the
 * week does here, and has no daylight-saving change.
 */
const WEEK_START = { year: 2024, month: 0, day: 1 };

/** A window being edited, with an id for the calendar to track it by */
type EditableWindow = AvailabilityWindow & { id: string };

function dateOf(day: DayOfWeek, minute: number) {
  const { year, month, day: monday } = WEEK_START;
  // Minute 1440 rolls over to midnight at the start of the next day.
  return new Date(year, month, monday + DAYS.indexOf(day), 0, minute);
}

/** The reverse of `dateOf`: a window from where it sits on the calendar */
function windowAt(start: Date, end: Date): AvailabilityWindow {
  const index = (start.getDay() + 6) % 7;
  const { year, month, day: monday } = WEEK_START;
  const midnight = new Date(year, month, monday + index).getTime();
  return {
    day: DAYS[index],
    startMinute: Math.round((start.getTime() - midnight) / 60_000),
    endMinute: Math.round((end.getTime() - midnight) / 60_000),
  };
}

const withId = (window: AvailabilityWindow): EditableWindow => ({
  ...window,
  id: crypto.randomUUID(),
});

const toSaved = ({ day, startMinute, endMinute }: EditableWindow) => ({
  day,
  startMinute,
  endMinute,
});

/**
 * The window a drag or click on empty time makes. A drag makes exactly the
 * time selected. A click makes an hour, as on the Schedule: it starts earlier
 * if it would run past closing time or into the next window, and is cut
 * short only when there's no room for an hour.
 */
function newWindow(
  { start, end }: DateSelectInfo,
  windows: EditableWindow[],
): AvailabilityWindow {
  const selected = windowAt(start, end);
  if (selected.endMinute - selected.startMinute >= CLICK_MINUTES) {
    return selected;
  }
  const sameDay = windows.filter((other) => other.day === selected.day);
  const nextStart = Math.min(
    CLOSING_MINUTE,
    ...sameDay
      .filter((other) => other.startMinute >= selected.endMinute)
      .map((other) => other.startMinute),
  );
  const previousEnd = Math.max(
    OPENING_MINUTE,
    ...sameDay
      .filter((other) => other.endMinute <= selected.startMinute)
      .map((other) => other.endMinute),
  );
  const endMinute = Math.min(
    selected.startMinute + CLICKED_WINDOW_MINUTES,
    nextStart,
  );
  return {
    ...selected,
    startMinute: Math.max(
      Math.min(selected.startMinute, endMinute - CLICKED_WINDOW_MINUTES),
      previousEnd,
    ),
    endMinute,
  };
}

const FullCalendar = dynamic(() => import("@fullcalendar/react"), {
  ssr: false,
});

const POPOVER_WIDTH = 224;
const POPOVER_GAP = 8;

/**
 * The open window's popover, beside it on the calendar: its day and times,
 * and a button to remove it.
 */
function WindowPopover({
  availability,
  anchor,
  onDelete,
  onClose,
}: {
  availability: EditableWindow;
  anchor: DOMRect;
  onDelete: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
      if (event.key === "Delete" || event.key === "Backspace") onDelete();
    }
    function handlePointerDown(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    // Capture, so a press that starts a drag on the calendar still closes it
    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("scroll", onClose, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("scroll", onClose, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose, onDelete]);

  // Right of the window, or left of it when there's no room
  const fitsRight =
    anchor.right + POPOVER_GAP + POPOVER_WIDTH <= window.innerWidth;
  const left = fitsRight
    ? anchor.right + POPOVER_GAP
    : anchor.left - POPOVER_GAP - POPOVER_WIDTH;
  const top = Math.max(
    POPOVER_GAP,
    Math.min(anchor.top, window.innerHeight - 120),
  );

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`${formatDayName(availability.day)} availability`}
      style={{ left, top, width: POPOVER_WIDTH }}
      className="fixed z-50 flex flex-col gap-3 rounded-lg border border-sandstone-300 bg-white p-4 shadow-lg"
    >
      <div className="flex flex-col gap-0.5">
        <span className="text-body2 font-bold text-navy-900">
          {formatDayName(availability.day)}
        </span>
        <span className="text-body2 text-navy-700">
          {formatTimeRange(availability)}
        </span>
      </div>
      <button
        type="button"
        onClick={onDelete}
        // Focused on open, so Enter removes it too
        autoFocus
        className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-red-700 px-2.5 py-1.5 text-body2 text-red-700 transition-colors hover:bg-red-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
      >
        <BsTrash aria-hidden className="size-4" />
        Remove
      </button>
    </div>
  );
}

/**
 * A volunteer's weekly availability on a week calendar, to edit in place:
 * drag over empty time (or click it) to add a window, drag or resize one to
 * change it, and click one to remove it. Each change saves right away.
 */
export default function AvailabilityCalendar({
  volunteerId,
  initialWindows,
  title,
  backLink,
}: {
  volunteerId: string;
  initialWindows: AvailabilityWindow[];
  title: string;
  backLink: ReactNode;
}) {
  // Saving revalidates the page, which passes the saved windows back down.
  // They're the same as these, so `initialWindows` is only read once.
  const [windows, setWindows] = useState(() => initialWindows.map(withId));
  const [saving, setSaving] = useState(false);
  // Keeps windows on the grid while they're drawn, moved and resized
  const [stickyDrag] = useState(createStickyDrag);
  const [open, setOpen] = useState<{ id: string; anchor: DOMRect } | null>(
    null,
  );
  // The windows as last saved, to go back to when a save fails
  const saved = useRef(windows);
  // The windows to save next. Saves go one at a time, each with the latest.
  const latest = useRef(windows);
  const isSaving = useRef(false);

  async function flush() {
    if (isSaving.current) return;
    isSaving.current = true;
    setSaving(true);
    for (;;) {
      const next = latest.current;
      const result = await updateVolunteerAvailability(
        volunteerId,
        next.map(toSaved),
      ).catch((error: unknown) => {
        console.error(error);
        return {
          status: "error" as const,
          message: "Check your connection and try again.",
        };
      });
      if (result.status === "error") {
        latest.current = saved.current;
        setWindows(saved.current);
        toast.error("Couldn't save the availability", {
          description: result.message,
        });
        break;
      }
      saved.current = next;
      if (latest.current === next) break;
    }
    isSaving.current = false;
    setSaving(false);
  }

  function commit(next: EditableWindow[]) {
    latest.current = next;
    setWindows(next);
    void flush();
  }

  function handleSelect(info: DateSelectInfo) {
    info.view.calendar.unselect();
    setOpen(null);
    commit([...windows, withId(newWindow(info, windows))]);
  }

  function handleChange({ event }: EventDropInfo | EventResizeDoneInfo) {
    if (!event.start || !event.end) return;
    const moved = windowAt(event.start, event.end);
    commit(
      windows.map((window) =>
        window.id === event.id ? { ...window, ...moved } : window,
      ),
    );
  }

  function handleClick({ event, el }: EventClickInfo) {
    setOpen({ id: event.id, anchor: el.getBoundingClientRect() });
  }

  function remove(id: string) {
    setOpen(null);
    commit(windows.filter((window) => window.id !== id));
  }

  const events = useMemo<EventInput[]>(
    () =>
      windows.map((window) => ({
        id: window.id,
        title: "Available",
        start: dateOf(window.day, window.startMinute),
        end: dateOf(window.day, window.endMinute),
      })),
    [windows],
  );

  const openWindow = open && windows.find((window) => window.id === open.id);

  return (
    <>
      <div className="flex flex-col gap-3 border-b border-sandstone-300 px-8 pt-5 pb-4">
        {backLink}
        <div className="flex items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="text-h4 text-navy-900">{title}</h2>
            <p className="text-body2 text-navy-600">
              The times they can volunteer, every week. Drag over the calendar
              to add a time, drag or resize one to change it, and click one to
              remove it.
            </p>
          </div>
          <p
            aria-live="polite"
            className="flex shrink-0 items-center gap-1.5 text-body2 text-navy-600"
          >
            {saving ? (
              "Saving…"
            ) : (
              <>
                <BsCheckCircleFill
                  aria-hidden
                  className="size-3.5 text-green-700"
                />
                All changes saved
              </>
            )}
          </p>
        </div>
      </div>

      <div className="relative min-h-[480px] min-w-0 flex-1">
        <div
          className="absolute inset-0"
          onPointerDownCapture={(event) => stickyDrag.onPress(event)}
        >
          <FullCalendar
            plugins={[
              classicThemePlugin,
              timeGridPlugin,
              interactionPlugin,
              stickyDrag.plugin,
            ]}
            initialView="timeGridWeek"
            initialDate={dateOf("MONDAY", 0)}
            firstDay={1}
            headerToolbar={false}
            height="100%"
            dayHeaderFormat={{ weekday: "long" }}
            allDaySlot={false}
            // OPENING_MINUTE and CLOSING_MINUTE
            slotMinTime="09:00"
            slotMaxTime="22:00"
            expandRows
            snapDuration="00:15"
            slotLaneClass={({ isMinor }) => (isMinor ? "slot-line-hidden" : "")}
            slotHeaderClass={({ isMinor }) =>
              isMinor ? "slot-line-hidden" : ""
            }
            dayLaneClass={`${DAY_LANE_CLASS} cursor-crosshair`}
            highlightClass="invisible"
            events={events}
            editable
            selectable
            selectMirror
            // Windows on the same day can't overlap, and each fits in its day.
            eventOverlap={false}
            selectOverlap={false}
            selectAllow={({ start, end }) => !spansDays(start, end)}
            eventAllow={({ start, end }) => !spansDays(start, end)}
            eventClass={({ event }) =>
              [SHIFT_CLASS, event.id === open?.id && "shift-open"]
                .filter(Boolean)
                .join(" ")
            }
            eventContent={({ event }) =>
              event.start &&
              event.end && (
                <div className="font-bold">
                  {formatTimeRange(windowAt(event.start, event.end))}
                </div>
              )
            }
            select={handleSelect}
            eventClick={handleClick}
            eventDragStart={(info) => {
              setOpen(null);
              stickyDrag.onDragStart(info);
            }}
            eventResizeStart={(info) => {
              setOpen(null);
              stickyDrag.onResizeStart(info);
            }}
            eventDrop={handleChange}
            eventResize={handleChange}
          />
        </div>
      </div>

      {open && openWindow && (
        <WindowPopover
          availability={openWindow}
          anchor={open.anchor}
          onDelete={() => remove(open.id)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
