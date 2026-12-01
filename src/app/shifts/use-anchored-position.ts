"use client";

import {
  useLayoutEffect,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";

const GAP = 4;
const EDGE = 8;

/**
 * Where to draw a list that opens under `anchor`, as `position: fixed`
 * styles. Fixed rather than absolute so the popup's scrolling panels don't
 * clip it. It follows the anchor while anything scrolls, and stops short of
 * the bottom of the window (the list scrolls inside). `stretch` makes it as
 * wide as the anchor; otherwise it lines up with the anchor's left edge.
 * Null while closed.
 */
export function useAnchoredPosition(
  anchor: RefObject<HTMLElement | null>,
  open: boolean,
  { stretch = false } = {},
) {
  const [style, setStyle] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    const element = anchor.current;
    if (!open || !element) return;
    function measure(element: HTMLElement) {
      const { left, bottom, width } = element.getBoundingClientRect();
      const top = bottom + GAP;
      setStyle({
        left,
        top,
        ...(stretch && { width }),
        maxHeight: Math.max(120, window.innerHeight - top - EDGE),
      });
    }
    measure(element);
    const remeasure = () => measure(element);
    window.addEventListener("scroll", remeasure, true);
    window.addEventListener("resize", remeasure);
    return () => {
      window.removeEventListener("scroll", remeasure, true);
      window.removeEventListener("resize", remeasure);
    };
  }, [anchor, open, stretch]);

  return open ? style : null;
}
