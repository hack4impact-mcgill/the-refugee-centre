import type { EventDragStartInfo, PluginInput } from "@fullcalendar/react";

/**
 * Keeps a shift being moved in the week view inside the hours it shows. Past
 * an edge the shift stays stuck to it, at its full length, rather than taking
 * on a time the calendar doesn't show or coming off the calendar.
 *
 * - FullCalendar moves a shift by as far as the pointer went, whatever time
 *   that gives, so the plugin here limits each move.
 * - With the pointer off the grid, FullCalendar takes the shift off the
 *   calendar and has it follow the pointer, so mouse moves out there are
 *   replaced with ones at the grid's nearest edge.
 */

/** Marks the week view's day columns, to find where the grid is */
export const DAY_LANE_CLASS = "day-lane";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

/** The visible part of the day columns, or null outside the week view */
function visibleGrid(shiftEl: HTMLElement) {
  const lane = shiftEl.closest(`.${DAY_LANE_CLASS}`);
  if (!lane?.parentElement) return null;
  const lanes = [
    ...lane.parentElement.querySelectorAll(`.${DAY_LANE_CLASS}`),
  ].map((el) => el.getBoundingClientRect());

  const grid = {
    left: Math.min(...lanes.map((rect) => rect.left)),
    right: Math.max(...lanes.map((rect) => rect.right)),
    top: Math.min(...lanes.map((rect) => rect.top)),
    bottom: Math.max(...lanes.map((rect) => rect.bottom)),
  };
  // On a short screen the grid scrolls, so part of it can be out of view
  let el: HTMLElement | null = lane.parentElement;
  for (; el; el = el.parentElement) {
    if (getComputedStyle(el).overflowY === "visible") continue;
    const rect = el.getBoundingClientRect();
    grid.left = Math.max(grid.left, rect.left);
    grid.right = Math.min(grid.right, rect.right);
    grid.top = Math.max(grid.top, rect.top);
    grid.bottom = Math.min(grid.bottom, rect.bottom);
  }
  // Whole pixels, as mouse events made by scripts can't have fractions
  return {
    left: Math.ceil(grid.left),
    right: Math.floor(grid.right) - 1,
    top: Math.ceil(grid.top),
    bottom: Math.floor(grid.bottom) - 1,
  };
}

/** Until the mouse is released, keeps its moves on the grid */
function keepMouseOnGrid(shiftEl: HTMLElement) {
  if (!visibleGrid(shiftEl)) return;
  // The shift is redrawn while it moves, but its column stays
  const lane = shiftEl.closest<HTMLElement>(`.${DAY_LANE_CLASS}`)!;
  const released = new AbortController();

  window.addEventListener(
    "mousemove",
    (event) => {
      const grid = visibleGrid(lane);
      if (!grid) return;
      const clientX = clamp(event.clientX, grid.left, grid.right);
      const clientY = clamp(event.clientY, grid.top, grid.bottom);
      if (clientX === event.clientX && clientY === event.clientY) return;
      event.stopImmediatePropagation();
      document.dispatchEvent(
        new MouseEvent("mousemove", {
          bubbles: true,
          buttons: event.buttons,
          clientX,
          clientY,
        }),
      );
    },
    { capture: true, signal: released.signal },
  );
  window.addEventListener("mouseup", () => released.abort(), {
    capture: true,
    signal: released.signal,
  });
}

/** Pass `plugin` and `onDragStart` to the calendar */
export function createStickyDrag() {
  // The shift being moved: when in the day it starts, and its length (ms)
  let startTime = 0;
  let length = 0;

  const plugin: PluginInput = {
    name: "sticky-drag",
    eventDragMutationMassagers: [
      (mutation, from, to) => {
        const delta = mutation.datesDelta;
        // Month view moves shifts by whole days, keeping their times
        if (!delta || from.dateSpan.allDay || to.dateSpan.allDay) return;
        const { slotMinTime, slotMaxTime } = to.dateProfile;
        const newStartTime = clamp(
          startTime + delta.milliseconds,
          slotMinTime.milliseconds,
          slotMaxTime.milliseconds - length,
        );
        mutation.datesDelta = {
          ...delta,
          milliseconds: newStartTime - startTime,
        };
      },
    ],
  };

  function onDragStart({ el, event }: EventDragStartInfo) {
    const { start, end } = event;
    if (!start) return;
    startTime = start.getHours() * HOUR_MS + start.getMinutes() * MINUTE_MS;
    length = end ? end.getTime() - start.getTime() : HOUR_MS;
    keepMouseOnGrid(el);
  }

  return { plugin, onDragStart };
}
