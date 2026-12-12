"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { BsChevronDown } from "react-icons/bs";
import { useAnchoredPosition } from "@/components/use-anchored-position";
import {
  MENU_STATUSES,
  STATUS_STYLES,
  type ShownStatus,
} from "@/lib/assignments";

const pillClassName =
  "shrink-0 rounded border px-1 py-0.5 text-[11px] leading-none tracking-[0.53px] uppercase";

/**
 * A volunteer's status pill. While the status is Pending (the offer email
 * was sent), it has a chevron opening a menu to set another status. Before
 * that (Assigned) and after a reply, it's just the pill: only sending the
 * offer email moves a volunteer on from Assigned.
 *
 * Escape closes the menu only. Like any handled key, it's marked with
 * `preventDefault()`, which the shift popup checks before treating Escape as
 * "discard the shift".
 */
export default function StatusMenu({
  name,
  status,
  disabled,
  onChange,
}: {
  /** The volunteer's, for the button's label */
  name: string;
  status: ShownStatus;
  /**
   * E.g. while a change is being saved. The button stays focusable (it's
   * only marked busy), so focus isn't lost when it returns there.
   */
  disabled: boolean;
  onChange: (status: ShownStatus) => void;
}) {
  const id = useId();
  const menuId = `${id}-menu`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [open, setOpen] = useState(false);
  const position = useAnchoredPosition(triggerRef, open);

  // The menu is only on the page once its position is measured, after `open`.
  const shown = position !== null;

  // Start on the current status, so Enter keeps it and arrows move from it.
  useEffect(() => {
    if (shown)
      itemRefs.current[
        (MENU_STATUSES as readonly ShownStatus[]).indexOf(status)
      ]?.focus();
  }, [shown, status]);

  // A press anywhere else closes the menu.
  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (
        !triggerRef.current?.contains(target) &&
        !document.getElementById(menuId)?.contains(target)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open, menuId]);

  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function choose(next: ShownStatus) {
    close();
    onChange(next);
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = itemRefs.current;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const focusAt = (index: number) =>
      items[(index + items.length) % items.length]?.focus();
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusAt(current + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusAt(current - 1);
        break;
      case "Home":
        event.preventDefault();
        focusAt(0);
        break;
      case "End":
        event.preventDefault();
        focusAt(items.length - 1);
        break;
      case "Escape":
        event.preventDefault();
        close();
        break;
      case "Tab":
        setOpen(false);
        break;
    }
  }

  const { label, pill } = STATUS_STYLES[status];

  if (status !== "PENDING") {
    return (
      <span
        aria-label={`${name}'s status: ${label}`}
        className={`${pillClassName} ${pill}`}
      >
        {label}
      </span>
    );
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${name}'s status: ${label}. Change status`}
        aria-disabled={disabled || undefined}
        aria-busy={disabled || undefined}
        onClick={() => {
          if (!disabled) setOpen((isOpen) => !isOpen);
        }}
        className="flex shrink-0 cursor-pointer items-center rounded text-navy-900 aria-disabled:cursor-wait aria-disabled:opacity-60"
      >
        <span className={`${pillClassName} ${pill}`}>{label}</span>
        <span className="flex items-center px-1">
          <BsChevronDown
            aria-hidden
            className={`size-3 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </span>
      </button>

      {position && (
        <div
          id={menuId}
          role="menu"
          aria-label={`Status for ${name}`}
          style={position}
          onKeyDown={handleMenuKeyDown}
          className="fixed z-20 flex min-w-19.5 flex-col overflow-y-auto rounded border border-sandstone-300 bg-white py-0.5 shadow-[0_8px_20px_0_rgba(22,52,69,0.16)]"
        >
          {MENU_STATUSES.map((option, index) => (
            <button
              key={option}
              ref={(element) => {
                itemRefs.current[index] = element;
              }}
              type="button"
              role="menuitemradio"
              aria-checked={option === status}
              onClick={() => choose(option)}
              className={`cursor-pointer px-2 py-1 text-left text-[11px] leading-none tracking-[0.53px] whitespace-nowrap text-navy-900 uppercase outline-none hover:bg-sandstone-200 focus-visible:bg-sandstone-200 ${
                option === status ? "bg-sandstone-300!" : ""
              }`}
            >
              {STATUS_STYLES[option].label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
