"use client";

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { reducedMotion, SETTLE_EASING } from "./popup-motion";

const ROW_SPACE_MS = 180;
const ROW_FADE_MS = 180;
// Not above 1, or the row overflows the panel and shows a scrollbar
const ROW_POP_SCALE = 0.75;

const rowDuration = () => (reducedMotion() ? 0 : ROW_SPACE_MS + ROW_FADE_MS);

/** Height and gap, open and closed; clipped so no scrollbar flashes */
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
 * An empty volunteer row. Entering: its space opens, then it pops in.
 * Leaving: it pops out, then its space closes and `onLeft` is called.
 */
export default function EmptyRow({
  entering,
  leaving,
  onLeft,
  children,
}: {
  /** Only read on mount */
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
    // Rejects if cancelled because the row came back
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
 * Props for each empty row to render. Rows added by raising the number enter;
 * rows removed by lowering it stay until they've left.
 */
export function useEmptyRows(emptyRows: number, volunteersNeeded: number) {
  const [shown, setShown] = useState({
    needed: volunteersNeeded,
    empty: emptyRows,
    entering: 0,
    leaving: 0,
  });
  if (shown.needed !== volunteersNeeded || shown.empty !== emptyRows) {
    const added =
      shown.needed !== volunteersNeeded ? emptyRows - shown.empty : 0;
    // Leaving rows come back before new ones are added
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
