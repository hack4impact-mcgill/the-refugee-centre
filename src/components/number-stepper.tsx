"use client";

import { useState, type KeyboardEvent } from "react";
import { BsDash, BsPlus } from "react-icons/bs";

const stepButtonClassName =
  "flex size-8 shrink-0 cursor-pointer items-center justify-center rounded border border-navy-900 text-navy-900 transition-colors hover:bg-sandstone-300 disabled:cursor-not-allowed disabled:border-sandstone-400 disabled:text-sandstone-500 disabled:hover:bg-transparent";

/** A whole number with − and + buttons either side */
export default function NumberStepper({
  id,
  label,
  value,
  min,
  max,
  onChange,
  onBelowMin,
}: {
  id: string;
  /** What one unit is, for the buttons' labels (e.g. "volunteer") */
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /**
   * Called when going below `min` is tried, e.g. to explain why. With it,
   * the − button stays enabled at `min` so the attempt can be made.
   */
  onBelowMin?: () => void;
}) {
  // What's typed in the field, or null when not typing: it then shows `value`.
  // Checking each keystroke against `min` would snap "1" (on the way to "10")
  // up to `min`, so a typed number only counts on blur or Enter.
  const [typed, setTyped] = useState<string | null>(null);

  const clamp = (next: number) => {
    if (next < min) onBelowMin?.();
    return Math.min(max, Math.max(min, next));
  };

  /** Applies what was typed. Anything that isn't a whole number is dropped. */
  function commitTyped() {
    if (typed === null) return;
    setTyped(null);
    const next = Number(typed);
    if (typed.trim() === "" || !Number.isInteger(next)) return;
    const clamped = clamp(next);
    if (clamped !== value) onChange(clamped);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Only while typing; otherwise Enter submits the form and Escape reaches
    // whatever handles it, as before.
    if (typed === null) return;
    if (event.key === "Enter") {
      event.preventDefault();
      commitTyped();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setTyped(null);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label={`One less ${label}`}
        aria-controls={id}
        disabled={value <= min && !onBelowMin}
        onClick={() => {
          const next = clamp(value - 1);
          if (next < value) onChange(next);
        }}
        className={stepButtonClassName}
      >
        <BsDash aria-hidden className="size-5" />
      </button>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={typed ?? value}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={commitTyped}
        onKeyDown={handleKeyDown}
        // Without the browser's own arrows, which push the number off centre
        className="h-8 w-24 [appearance:textfield] rounded border border-sandstone-300 bg-white text-center text-body1 outline-none focus:border-navy-700 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <button
        type="button"
        aria-label={`One more ${label}`}
        aria-controls={id}
        disabled={value >= max}
        onClick={() => onChange(clamp(value + 1))}
        className={stepButtonClassName}
      >
        <BsPlus aria-hidden className="size-5" />
      </button>
    </div>
  );
}
