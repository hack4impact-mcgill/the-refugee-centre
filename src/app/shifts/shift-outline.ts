/**
 * The moving dashed outline of `.shift-outlined` shifts (calendar-palette.css),
 * drawn for each shift's size and kept in CSS variables on it.
 *
 * - An SVG outline starts and ends at the top-left corner, and the dashes only
 *   meet up there if a whole number fit around it, so they're stretched to fit.
 * - Corners are short straight lines, not curves: browsers measure curves only
 *   roughly, which leaves the dashes a fraction of a pixel off at that corner.
 * - A dragged shift is redrawn at every time slot, restarting the animation, so
 *   each outline starts where the page's clock says the dashes should be.
 */

/** Dash length, and the gap after it, in px (roughly: stretched to fit) */
const DASH = 4;
/** FullCalendar's classic theme's corner radius, in px */
const RADIUS = 4;
/** Seconds to move along by one dash and gap */
const DURATION = 1.5;
const CORNER_STEPS = 16;

const observers = new WeakMap<HTMLElement, ResizeObserver>();

/** Clockwise from where the top edge starts */
function roundedRectPoints(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  // Each corner's centre and the angle its curve starts at, from the top right
  const corners: [number, number, number][] = [
    [x + width - radius, y + radius, -Math.PI / 2],
    [x + width - radius, y + height - radius, 0],
    [x + radius, y + height - radius, Math.PI / 2],
    [x + radius, y + radius, Math.PI],
  ];
  const points: [number, number][] = [[x + radius, y]];
  for (const [cx, cy, from] of corners) {
    for (let step = 0; step <= CORNER_STEPS; step++) {
      const angle = from + (step / CORNER_STEPS) * (Math.PI / 2);
      points.push([
        cx + radius * Math.cos(angle),
        cy + radius * Math.sin(angle),
      ]);
    }
  }
  return points;
}

function outlineImage(width: number, height: number, moving: boolean) {
  // A 1px line through the middle of the shift's outer 1px
  const points = roundedRectPoints(
    0.5,
    0.5,
    width - 1,
    height - 1,
    RADIUS - 0.5,
  );
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    length += Math.hypot(x1 - x0, y1 - y0);
  }
  const dashes = Math.max(1, Math.round(length / (2 * DASH)));
  const path =
    points
      .map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(3)} ${py.toFixed(3)}`)
      .join("") + "Z";

  // pathLength counts each dash and gap as 2 units, so they divide the line
  // evenly. A negative begin starts the animation that far into its cycle.
  const into = ((performance.now() / 1000) % DURATION).toFixed(3);
  const animate = moving
    ? `<animate attributeName='stroke-dashoffset' from='2' to='0' dur='${DURATION}s' begin='-${into}s' repeatCount='indefinite'/>`
    : "";
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}'>` +
    `<path d='${path}' fill='none' stroke='black' pathLength='${dashes * 2}' stroke-dasharray='1 1'>` +
    `${animate}</path></svg>`;
  return `url("data:image/svg+xml,${svg}")`;
}

export function trackShiftOutline(el: HTMLElement) {
  const observer = new ResizeObserver(([entry]) => {
    const [{ inlineSize: width, blockSize: height }] = entry.borderBoxSize;
    if (!width || !height) return;
    el.style.setProperty("--shift-outline", outlineImage(width, height, true));
    el.style.setProperty(
      "--shift-outline-still",
      outlineImage(width, height, false),
    );
  });
  observer.observe(el, { box: "border-box" });
  observers.set(el, observer);
}

export function untrackShiftOutline(el: HTMLElement) {
  observers.get(el)?.disconnect();
  observers.delete(el);
}
