"use client";

import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import "./popup-motion.css";

/** The shift popup's animations: appearing, morphing to a new size, closing */

export function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export const SETTLE_EASING = "cubic-bezier(0.2, 0, 0, 1)";

/** Grows out of the shift from its edge facing it, level with its middle */
export function appearFrom(
  side: "left" | "right",
  originY: number,
): CSSProperties {
  return {
    transformOrigin: `${side} ${originY}px`,
    "--popup-enter-x": `${side === "right" ? 8 : -8}px`,
  } as CSSProperties;
}

/** An inert, id-less copy of the popup to animate while the real one changes */
function copyOf(popup: HTMLElement) {
  const ghost = popup.cloneNode(true) as HTMLElement;
  // Cloning keeps attributes, not typed values or scroll positions
  const fields = popup.querySelectorAll("input, textarea");
  ghost.querySelectorAll("input, textarea").forEach((field, i) => {
    const original = fields[i] as HTMLInputElement;
    (field as HTMLInputElement).value = original.value;
    (field as HTMLInputElement).checked = original.checked;
  });
  ghost.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  ghost.classList.remove("shift-popup-enter");
  const scrolled = [...popup.querySelectorAll("*")].flatMap((el, i) =>
    el.scrollTop > 0 ? [[i, el.scrollTop] as const] : [],
  );
  return {
    ghost,
    show(insert: (ghost: HTMLElement) => void) {
      insert(ghost);
      const copies = ghost.querySelectorAll("*");
      for (const [i, top] of scrolled) copies[i].scrollTop = top;
    },
  };
}

type PopupCopy = ReturnType<typeof copyOf>;

/** Top and height as laid out, ignoring running animations */
export function layoutBox(popup: HTMLElement) {
  return {
    top: parseFloat(getComputedStyle(popup).top),
    height: popup.offsetHeight,
  };
}

const MORPH_MS = 220;

const clipBottom = (cut: number) => `inset(0 0 ${cut}px 0 round 8px)`;

/**
 * Moves and resizes the popup's frame from `before` to now while the old view
 * (a copy) and the new one cross-fade. Growing: the popup is unclipped under
 * the fading copy. Shrinking: the copy is clipped down under the fading-in
 * popup. Returns a function that ends it.
 */
function morph(
  popup: HTMLElement,
  before: { top: number; height: number; copy: PopupCopy },
) {
  const after = layoutBox(popup);
  const motion = { duration: MORPH_MS, easing: SETTLE_EASING };
  const fade = { duration: MORPH_MS * 0.6, easing: "ease-out" };
  const { ghost } = before.copy;
  let animations: Animation[];

  if (after.height >= before.height) {
    before.copy.show((ghost) => popup.after(ghost));
    animations = [
      popup.animate(
        [
          {
            translate: `0 ${before.top - after.top}px`,
            clipPath: clipBottom(after.height - before.height),
          },
          { translate: "0 0", clipPath: clipBottom(0) },
        ],
        motion,
      ),
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
        ...fade,
        fill: "forwards",
      }),
    ];
  } else {
    before.copy.show((ghost) => popup.before(ghost));
    animations = [
      popup.animate(
        [{ translate: `0 ${before.top - after.top}px` }, { translate: "0 0" }],
        motion,
      ),
      popup.animate([{ opacity: 0 }, { opacity: 1 }], fade),
      ghost.animate(
        [
          { translate: "0 0", clipPath: clipBottom(0) },
          {
            translate: `0 ${after.top - before.top}px`,
            clipPath: clipBottom(before.height - after.height),
          },
        ],
        { ...motion, fill: "forwards" },
      ),
    ];
  }

  function end() {
    clearTimeout(timeout);
    for (const animation of animations) animation.cancel();
    ghost.remove();
  }
  Promise.all(animations.map(({ finished }) => finished)).then(end, () => {});
  // In case they never finish (e.g. a hidden tab)
  const timeout = setTimeout(end, 1000);
  return end;
}

/**
 * Plays .shift-popup-exit on a copy left where the closed popup was. Shown
 * only once React has really removed it (Strict Mode unmounts once in dev).
 */
function animateOut(popup: HTMLElement) {
  if (reducedMotion()) return;

  const copy = copyOf(popup);
  const { ghost } = copy;
  ghost.classList.add("shift-popup-exit");

  queueMicrotask(() => {
    if (popup.isConnected) return;
    copy.show((ghost) => document.body.append(ghost));
    ghost.addEventListener("animationend", (event) => {
      if (event.target === ghost) ghost.remove();
    });
    setTimeout(() => ghost.remove(), 1000);
  });
}

/**
 * Animates the popup out on close, and returns `resizing(change)`, which
 * applies a state change and morphs the popup to its new size. `fitOnScreen`
 * runs before the new size is measured.
 */
export function usePopupMotion(
  popupRef: RefObject<HTMLElement | null>,
  fitOnScreen: (popup: HTMLElement) => void,
) {
  const endMorph = useRef<(() => void) | null>(null);

  // Layout effect: the popup is still on the page during cleanup
  useLayoutEffect(() => {
    const popup = popupRef.current;
    return () => {
      endMorph.current?.();
      if (popup) animateOut(popup);
    };
  }, [popupRef]);

  return function resizing(change: () => void) {
    const popup = popupRef.current;
    if (popup && !reducedMotion()) {
      endMorph.current?.();
      const before = { ...layoutBox(popup), copy: copyOf(popup) };
      // Next frame: the change is rendered but not yet painted
      const frame = requestAnimationFrame(() => {
        flushSync(() => fitOnScreen(popup));
        endMorph.current = morph(popup, before);
      });
      endMorph.current = () => cancelAnimationFrame(frame);
    }
    change();
  };
}
