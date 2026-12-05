"use client";

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { reducedMotion, SETTLE_EASING } from "./popup-motion";

/** How long (ms) an empty row's space takes to open or close */
const ROW_SPACE_MS = 180;
/** How long (ms) an empty row takes to fade in or out */
const ROW_FADE_MS = 180;
/**
 * How small an empty row is as it starts to fade in or finishes fading out:
 * it pops out of its middle, and shrinks back into it. No bigger than its
 * full size on the way, or it would reach past the panel's edges and bring
 * up a scrollbar.
 */
const ROW_POP_SCALE = 0.75;

const rowDuration = () => (reducedMotion() ? 0 : ROW_SPACE_MS + ROW_FADE_MS);

/**
 * A row's space, open and closed: its height, then the gap before it in the
 * list. Clipped while animating: the row's button keeps its full height, and
 * sticking out below the shorter row it would reach past the bottom of the
 * scrolling volunteers panel, showing a scrollbar for a moment (which narrows
 * everything in the panel).
 */
function rowSpace(row: HTMLLIElement) {
  const gap = parseFloat(getComputedStyle(row.parentElement!).rowGap) || 0;
  return {
    open: {
      height: `${row.offsetHeight}px`,
      marginTop: "0px",
      overflow: "clip",
    },
    closed: { height: "0px", marginTop: `${-gap}px`, overflow: "clip" },
  };
}

/**
 * One of the shift's empty rows. Raising the preferred number of volunteers
 * (`entering`) first opens up the row's space, pushing what's below down, and
 * then fades and grows the row in. Lowering it (`leaving`) plays that
 * backwards: the row fades and shrinks out, then its space closes, and then
 * `onLeft` is called to take it away. Nothing else in the list moves but
 * what's below the row.
 */
export default function EmptyRow({
  entering,
  leaving,
  onLeft,
  children,
}: {
  /** Read once, when the row first renders */
  entering: boolean;
  leaving: boolean;
  onLeft: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLLIElement>(null);
  const enterOnMount = useRef(entering);

  useLayoutEffect(() => {
    const row = ref.current;
    if (!row || !enterOnMount.current) return;
    const { open, closed } = rowSpace(row);
    const opened = ROW_SPACE_MS / (ROW_SPACE_MS + ROW_FADE_MS);
    const animation = row.animate(
      [
        { ...closed, opacity: 0, scale: ROW_POP_SCALE, easing: SETTLE_EASING },
        {
          ...open,
          opacity: 0,
          scale: ROW_POP_SCALE,
          offset: opened,
          easing: "ease-out",
        },
        { ...open, opacity: 1, scale: 1 },
      ],
      rowDuration(),
    );
    return () => animation.cancel();
  }, []);

  useLayoutEffect(() => {
    const row = ref.current;
    if (!row || !leaving) return;
    const { open, closed } = rowSpace(row);
    const faded = ROW_FADE_MS / (ROW_SPACE_MS + ROW_FADE_MS);
    const animation = row.animate(
      [
        { ...open, opacity: 1, scale: 1, easing: "ease-in" },
        {
          ...open,
          opacity: 0,
          scale: ROW_POP_SCALE,
          offset: faded,
          easing: SETTLE_EASING,
        },
        { ...closed, opacity: 0, scale: ROW_POP_SCALE },
      ],
      { duration: rowDuration(), fill: "forwards" },
    );
    // (Rejected when cancelled: the row came back before it was gone.)
    animation.finished.then(onLeft, () => {});
    return () => animation.cancel();
  }, [leaving, onLeft]);

  return (
    <li ref={ref} inert={leaving}>
      {children}
    </li>
  );
}

/**
 * The empty rows to render, each with its key and EmptyRow's props. Rows the
 * preferred number of volunteers adds come in (the last ones); rows it takes
 * away stay after the others until they've gone out. Placing a volunteer in a
 * row, or taking one out, swaps rows without animating.
 */
export function useEmptyRows(emptyRows: number, volunteersNeeded: number) {
  // The rows as last shown
  const [shown, setShown] = useState({
    needed: volunteersNeeded,
    empty: emptyRows,
    entering: 0,
    leaving: 0,
  });
  if (shown.needed !== volunteersNeeded || shown.empty !== emptyRows) {
    const added =
      shown.needed !== volunteersNeeded ? emptyRows - shown.empty : 0;
    // Rows on their way out come back before any new ones are added
    const back = Math.min(shown.leaving, Math.max(0, added));
    setShown({
      needed: volunteersNeeded,
      empty: emptyRows,
      entering: Math.max(0, added - back),
      leaving: shown.leaving - back + Math.max(0, -added),
    });
  }

  const onLeft = useCallback(
    () =>
      setShown((current) => ({
        ...current,
        leaving: Math.max(0, current.leaving - 1),
      })),
    [],
  );

  return Array.from({ length: emptyRows + shown.leaving }, (_, index) => ({
    key: `empty-${index}`,
    entering: index >= emptyRows - shown.entering && index < emptyRows,
    leaving: index >= emptyRows,
    onLeft,
  }));
}
