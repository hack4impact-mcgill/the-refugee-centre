import type {
  EventDragStartInfo,
  EventResizeStartInfo,
  PluginInput,
} from "@fullcalendar/react";

/**
 * Keeps shifts inside the hours the week view shows, and within one day.
 *
 * A shift moved past an edge stays stuck to it, at its full length, rather
 * than taking on a time the calendar doesn't show or coming off the calendar.
 * One drawn or resized into a later day runs to the end of its own day, and
 * one drawn back into an earlier day runs from the start of its own.
 *
 * - FullCalendar moves a shift by as far as the pointer went, whatever time
 *   that gives, so the plugin here limits each move.
 * - With the pointer off the grid, FullCalendar takes the shift off the
 *   calendar and has it follow the pointer, so mouse moves out there are
 *   replaced with ones at the grid's nearest edge.
 * - Likewise, drawing and resizing only see mouse moves in the shift's own day.
 *
 * Only mouse moves can be replaced. For touch, see spansDays.
 */

/** Marks the week view's day columns, to find where the grid is */
export const DAY_LANE_CLASS = "day-lane";
/** Marks the month view's days */
export const DAY_CELL_CLASS = "day-cell";
/** Marks every shift */
export const SHIFT_CLASS = "shift";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/** How far inside an edge (px) the pointer is kept */
const EDGE = 2;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

/** Whether a shift goes past midnight (ending right at midnight doesn't) */
export function spansDays(start: Date, end: Date) {
  return new Date(end.getTime() - 1).toDateString() !== start.toDateString();
}

/** Where the pointer can be to stay on the visible part of `area` */
function pointerBounds(area: Element) {
  const { left, right, top, bottom } = area.getBoundingClientRect();
  const grid = { left, right, top, bottom };
  // On a short screen the grid scrolls, so part of it can be out of view
  for (let el = area.parentElement; el; el = el.parentElement) {
    if (getComputedStyle(el).overflowY === "visible") continue;
    const rect = el.getBoundingClientRect();
    grid.left = Math.max(grid.left, rect.left);
    grid.right = Math.min(grid.right, rect.right);
    grid.top = Math.max(grid.top, rect.top);
    grid.bottom = Math.min(grid.bottom, rect.bottom);
  }
  // Just inside, as mouse events made by scripts round to whole pixels
  return {
    canScrollUp: grid.top > top + 1,
    canScrollDown: grid.bottom < bottom - 1,
    left: grid.left + EDGE,
    right: grid.right - EDGE,
    top: grid.top + EDGE,
    bottom: grid.bottom - EDGE,
  };
}

/** Pass each of these to the calendar (`onPress` to the element around it) */
export function createStickyDrag() {
  // The shift being moved: when in the day it starts, and its length (ms)
  let startTime = 0;
  let length = 0;
  // Where it was when grabbed, and where the mouse grabbed it
  let shiftRect = { left: 0, right: 0, top: 0, bottom: 0 };
  let pressed = { x: 0, y: 0 };
  // FullCalendar moves a shift by the middle of the slot it was grabbed in,
  // not by the pointer. This is how far that is from the pointer, once known.
  let grip: { x: number; y: number } | null = null;

  /**
   * Until the mouse is released, keeps its moves on `area`. Going off its
   * left or right can count as going to its top or bottom.
   */
  function keepMouseOn(
    area: Element,
    { leftIsTop = false, rightIsBottom = false } = {},
  ) {
    const released = new AbortController();
    const options = { capture: true, signal: released.signal };
    let replacement: MouseEvent | null = null;

    window.addEventListener(
      "mousemove",
      (event) => {
        // The one sent below comes through here too
        if (event === replacement) return;
        // Released where the page can't tell, or pressed by touch
        if (!(event.buttons & 1)) return released.abort();
        const bounds = pointerBounds(area);
        const { left, right, top, bottom } = bounds;
        const { x, y } = grip ?? { x: 0, y: 0 };
        const clientX = clamp(event.clientX, left - x, right - x);
        // The grip can put the pointer itself just off the grid, but the grid
        // only scrolls with the pointer on it
        let clientY = clamp(
          event.clientY,
          bounds.canScrollUp ? Math.max(top, top - y) : top - y,
          bounds.canScrollDown ? Math.min(bottom, bottom - y) : bottom - y,
        );
        if (leftIsTop && event.clientX < left - EDGE) clientY = top;
        if (rightIsBottom && event.clientX > right + EDGE) clientY = bottom;
        if (clientX === event.clientX && clientY === event.clientY) return;
        event.stopImmediatePropagation();
        replacement = new MouseEvent("mousemove", {
          buttons: event.buttons,
          clientX,
          clientY,
        });
        document.dispatchEvent(replacement);
      },
      options,
    );
    window.addEventListener("mouseup", () => released.abort(), options);
  }

  const plugin: PluginInput = {
    name: "sticky-drag",
    eventDragMutationMassagers: [
      (mutation, from, to) => {
        const delta = mutation.datesDelta;
        // Month view moves shifts by whole days, keeping their times
        if (!delta || from.dateSpan.allDay || to.dateSpan.allDay) return;
        grip ??= gripOf(from.rect);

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

  /** `slot` is where the grabbed slot was on the page */
  function gripOf(slot: Pick<DOMRect, "left" | "right" | "top" | "bottom">) {
    const left = Math.max(slot.left - window.scrollX, shiftRect.left);
    const right = Math.min(slot.right - window.scrollX, shiftRect.right);
    const top = Math.max(slot.top - window.scrollY, shiftRect.top);
    const bottom = Math.min(slot.bottom - window.scrollY, shiftRect.bottom);
    return {
      x: (left + right) / 2 - pressed.x,
      y: (top + bottom) / 2 - pressed.y,
    };
  }

  function onPress({
    target,
    clientX,
    clientY,
  }: Pick<PointerEvent, "target" | "clientX" | "clientY">) {
    pressed = { x: clientX, y: clientY };
    grip = null;
    // On empty time, this starts drawing a shift
    if (!(target instanceof Element) || target.closest(`.${SHIFT_CLASS}`)) {
      return;
    }
    const lane = target.closest(`.${DAY_LANE_CLASS}`);
    const cell = target.closest(`.${DAY_CELL_CLASS}`);
    if (lane) keepMouseOn(lane, { leftIsTop: true, rightIsBottom: true });
    else if (cell) keepMouseOn(cell);
  }

  function onDragStart({ el, event }: EventDragStartInfo) {
    const { start, end } = event;
    if (!start) return;
    startTime = start.getHours() * HOUR_MS + start.getMinutes() * MINUTE_MS;
    length = end ? end.getTime() - start.getTime() : HOUR_MS;
    shiftRect = el.getBoundingClientRect();
    // The shift is redrawn as it moves, but the grid stays
    const grid = el.closest(`.${DAY_LANE_CLASS}`)?.parentElement;
    if (grid) keepMouseOn(grid);
  }

  function onResizeStart({ el }: EventResizeStartInfo) {
    const lane = el.closest(`.${DAY_LANE_CLASS}`);
    if (lane) keepMouseOn(lane, { rightIsBottom: true });
  }

  return { plugin, onPress, onDragStart, onResizeStart };
}
