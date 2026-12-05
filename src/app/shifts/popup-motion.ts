"use client";

import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import "./popup-motion.css";

/**
 * The shift popup's animations: appearing out of its shift, morphing to a new
 * size when it switches view, and disappearing when it closes. The last two
 * work on a still copy of the popup, since React swaps or removes the real one
 * at once. Its rows animate themselves (empty-row.tsx), with the helpers
 * below.
 */

/** Whether the user asked for less motion, so animations are skipped */
export function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Quick to start and slow to settle, for things moving or resizing */
export const SETTLE_EASING = "cubic-bezier(0.2, 0, 0, 1)";

/**
 * Styles the popup appears with (.shift-popup-enter in popup-motion.css): it
 * grows out of the shift it opened from, from its edge facing the shift
 * (`side`) and level with the shift's middle (`originY` below its top), and
 * slides away from the shift.
 */
export function appearFrom(
  side: "left" | "right",
  originY: number,
): CSSProperties {
  return {
    transformOrigin: `${side} ${originY}px`,
    "--popup-enter-x": `${side === "right" ? 8 : -8}px`,
  } as CSSProperties;
}

/**
 * A still copy of the popup as it looks now, to animate out of the way while
 * the popup itself changes or goes. It's inert and hidden from assistive tech,
 * and drops its ids so they stay unique; it isn't on the page until shown.
 */
function copyOf(popup: HTMLElement) {
  const ghost = popup.cloneNode(true) as HTMLElement;
  // A copy carries attributes, not what was typed or ticked since
  const fields = popup.querySelectorAll("input, textarea");
  ghost.querySelectorAll("input, textarea").forEach((field, i) => {
    const original = fields[i] as HTMLInputElement;
    (field as HTMLInputElement).value = original.value;
    (field as HTMLInputElement).checked = original.checked;
  });
  ghost.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  // Not to replay the popup's appearing
  ghost.classList.remove("shift-popup-enter");
  // Nor how far its panels are scrolled, which only takes once on the page
  const scrolled = [...popup.querySelectorAll("*")].flatMap((el, i) =>
    el.scrollTop > 0 ? [[i, el.scrollTop] as const] : [],
  );
  return {
    ghost,
    /** Puts the copy on the page with `insert`, scrolled as the popup was */
    show(insert: (ghost: HTMLElement) => void) {
      insert(ghost);
      const copies = ghost.querySelectorAll("*");
      for (const [i, top] of scrolled) copies[i].scrollTop = top;
    },
  };
}

type PopupCopy = ReturnType<typeof copyOf>;

/** The popup's top and height as laid out, without any animation's effects */
export function layoutBox(popup: HTMLElement) {
  return {
    top: parseFloat(getComputedStyle(popup).top),
    height: popup.offsetHeight,
  };
}

/** How long (ms) the popup takes to morph to a new size */
const MORPH_MS = 220;

/** A clip-path for the popup, cutting `cut` px off its bottom */
const clipBottom = (cut: number) => `inset(0 0 ${cut}px 0 round 8px)`;

/**
 * Switching view (Edit, the tabs, the scope choice) changes the popup's
 * height, and may move it. Rather than jump, its frame moves and grows or
 * shrinks from where it was (`before`) to where it is now, while the old view
 * (a copy) and the new one cross-fade. Clipped rather than scaled, so nothing
 * is ever squashed:
 * - Growing, the popup's bottom is cut off at first and uncovered, while the
 *   copy fades out over it.
 * - Shrinking, the copy lies underneath and its bottom is cut away down to
 *   the new size, while the popup fades in over it.
 *
 * Returns a function that ends it at once.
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
  // (Rejected when cut short, which is ended already)
  Promise.all(animations.map(({ finished }) => finished)).then(end, () => {});
  // In case the animations never end (e.g. the tab is hidden)
  const timeout = setTimeout(end, 1000);
  return end;
}

/**
 * React removes a closed popup at once, so to animate it out, a copy of it is
 * left in its place, playing the appearing animation backwards
 * (.shift-popup-exit in popup-motion.css), then removed.
 *
 * It's taken while the popup is still on the page, but only shown once React
 * has actually removed the popup: in development, Strict Mode runs the
 * unmount cleanup once on a popup that stays.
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
    // In case the animation never ends (e.g. the tab is hidden)
    setTimeout(() => ghost.remove(), 1000);
  });
}

/**
 * Animates the popup out when it closes (by any means, including switching to
 * another shift, which remounts it), and returns `resizing`, which makes a
 * change (`change` sets the state for it) that may resize the popup and
 * morphs the popup from how it looks now to how the change leaves it.
 *
 * `fitOnScreen` moves the popup, once resized, to wherever it has to be to
 * stay on screen; it's applied before the popup is measured to morph to.
 */
export function usePopupMotion(
  popupRef: RefObject<HTMLElement | null>,
  fitOnScreen: (popup: HTMLElement) => void,
) {
  // Ends the popup's morph to a new size, if it's still going
  const endMorph = useRef<(() => void) | null>(null);

  // A layout effect, so its cleanup runs while the popup is still on the page
  // to be copied.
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
      // By the next frame React has rendered the change, and the popup is
      // re-placed if it switched view, but nothing is painted yet.
      const frame = requestAnimationFrame(() => {
        // The popup's own ResizeObserver would fit it on screen too, but only
        // after this frame is painted.
        flushSync(() => fitOnScreen(popup));
        endMorph.current = morph(popup, before);
      });
      endMorph.current = () => cancelAnimationFrame(frame);
    }
    change();
  };
}
