"use client";

import {
  useEffect,
  useId,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from "react";
import { BsCheck2, BsChevronDown, BsPlusLg } from "react-icons/bs";
import { createPosition } from "@/app/positions/actions";
import type { PositionOption } from "@/lib/schemas/position";

/** A row of the dropdown: a position to pick, or one to create */
type Item =
  | { kind: "position"; position: PositionOption }
  | { kind: "create"; name: string };

/**
 * How well `name` matches `query` (both lowercase), lower is better: starts
 * with it, then a later word starts with it, then has it anywhere. Null when
 * it doesn't match.
 */
function matchRank(name: string, query: string) {
  if (name.startsWith(query)) return 0;
  if (name.split(/\s+/).some((word) => word.startsWith(query))) return 1;
  if (name.includes(query)) return 2;
  return null;
}

/** The positions matching what was typed, best first (all of them for "") */
function matchPositions(positions: PositionOption[], query: string) {
  const typed = query.trim().toLowerCase();
  if (!typed) return positions;
  return positions
    .map((position) => ({
      position,
      rank: matchRank(position.name.toLowerCase(), typed),
    }))
    .filter(
      (match): match is { position: PositionOption; rank: number } =>
        match.rank !== null,
    )
    .sort(
      (a, b) =>
        a.rank - b.rank || a.position.name.localeCompare(b.position.name),
    )
    .map(({ position }) => position);
}

/**
 * The shift popup's title: picks the shift's position, filtering the list as
 * you type, or creates a new one with the typed name. Creating one revalidates
 * the page, which passes the new position down in `positions`.
 *
 * Escape while the list is open only closes the list. Like any handled key,
 * it's marked with `preventDefault()`, which the popup checks before treating
 * Escape as "discard the shift".
 */
export default function PositionCombobox({
  positions,
  value,
  onChange,
  error,
  inputRef,
}: {
  /** Every position, alphabetically */
  positions: PositionOption[];
  value: PositionOption | null;
  onChange: (position: PositionOption) => void;
  /** Shown under the field, e.g. when saving without a position */
  error?: string | null;
  /** The text field, for the popup to focus */
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const errorId = `${id}-error`;
  const optionId = (index: number) => `${id}-option-${index}`;

  // What's typed, or null when not typing: the field then shows the position.
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const typed = query?.trim() ?? "";
  const exists = positions.some(
    (position) => position.name.toLowerCase() === typed.toLowerCase(),
  );
  const items: Item[] = [
    ...matchPositions(positions, typed).map((position): Item => ({
      kind: "position",
      position,
    })),
    ...(typed && !exists ? [{ kind: "create", name: typed } as const] : []),
  ];
  const active = open ? items[activeIndex] : undefined;
  const message = createError ?? error ?? null;

  // Keep the highlighted row in view while moving through a long list.
  useEffect(() => {
    if (!open) return;
    document
      .getElementById(`${id}-option-${activeIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [id, open, activeIndex]);

  function openList() {
    if (open) return;
    // Start from the current position when browsing the whole list.
    const current = value
      ? items.findIndex(
          (item) => item.kind === "position" && item.position.id === value.id,
        )
      : -1;
    setActiveIndex(Math.max(current, 0));
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setQuery(null);
  }

  async function choose(item: Item) {
    if (item.kind === "position") {
      onChange(item.position);
      setCreateError(null);
      close();
      return;
    }

    if (creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const result = await createPosition(item.name);
      if (result.status === "success") {
        onChange(result.position);
        close();
      } else {
        setCreateError(result.message);
      }
    } catch (err) {
      console.error(err);
      setCreateError("Unable to add the position right now. Please try again.");
    } finally {
      setCreating(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (!open) openList();
        else setActiveIndex((index) => Math.min(index + 1, items.length - 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        if (open) setActiveIndex((index) => Math.max(index - 1, 0));
        break;
      case "Enter":
        // With the list closed, Enter saves the shift like the other fields.
        if (!open) break;
        event.preventDefault();
        if (active) choose(active);
        break;
      case "Escape":
        if (!open && query === null) break;
        event.preventDefault();
        close();
        break;
    }
  }

  return (
    <div className="flex flex-col gap-1 px-3 pt-4 pb-3">
      <div className="relative flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor={inputId}>
            Position
          </label>
          <input
            id={inputId}
            ref={inputRef}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active ? optionId(activeIndex) : undefined}
            aria-invalid={message ? true : undefined}
            aria-describedby={message ? errorId : undefined}
            autoComplete="off"
            value={query ?? value?.name ?? ""}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
              setOpen(true);
              setCreateError(null);
            }}
            onClick={openList}
            onFocus={(event) => event.target.select()}
            onBlur={close}
            onKeyDown={handleKeyDown}
            placeholder="Add position title"
            className="min-w-0 flex-1 text-h5 text-navy-900 outline-none placeholder:text-sandstone-500"
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label={open ? "Hide positions" : "Show positions"}
            // Keep focus in the field, so it doesn't blur and close the list.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (open) {
                close();
              } else {
                inputRef.current?.focus();
                openList();
              }
            }}
            className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded text-navy-900 transition-colors hover:bg-sandstone-200"
          >
            <BsChevronDown
              aria-hidden
              className={`size-4 transition-transform ${open ? "rotate-180" : ""}`}
            />
          </button>
        </div>
        <div
          className={`h-px w-full rounded-full ${message ? "bg-red-700" : "bg-sandstone-800"}`}
        />

        {open && (
          <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-clip rounded-lg border border-sandstone-300 bg-white shadow-[-4px_4px_10px_0_rgba(0,0,0,0.1)]">
            {items.length ? (
              <ul
                id={listId}
                role="listbox"
                aria-label="Positions"
                className="max-h-64 overflow-y-auto"
              >
                {items.map((item, index) => {
                  const isActive = index === activeIndex;
                  const rowClassName = `flex cursor-pointer items-center gap-3 px-3.5 py-2.5 text-body1 text-navy-900 ${
                    isActive ? "bg-sandstone-200" : ""
                  }`;
                  // mousedown would blur the field and close the list first.
                  const pointerProps = {
                    onMouseDown: (event: MouseEvent) => event.preventDefault(),
                    onMouseEnter: () => setActiveIndex(index),
                    onClick: () => choose(item),
                  };

                  if (item.kind === "create") {
                    return (
                      <li
                        key="create"
                        id={optionId(index)}
                        role="option"
                        aria-selected={isActive}
                        aria-disabled={creating || undefined}
                        {...pointerProps}
                        className={`${rowClassName} ${index > 0 ? "border-t border-sandstone-300" : ""} ${creating ? "cursor-wait opacity-70" : ""}`}
                      >
                        <BsPlusLg aria-hidden className="size-4 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">
                          {creating
                            ? `Creating “${item.name}”…`
                            : `Create position “${item.name}”`}
                        </span>
                      </li>
                    );
                  }

                  const isCurrent = item.position.id === value?.id;
                  return (
                    <li
                      key={item.position.id}
                      id={optionId(index)}
                      role="option"
                      aria-selected={isActive}
                      {...pointerProps}
                      className={rowClassName}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {item.position.name}
                      </span>
                      {isCurrent && (
                        <BsCheck2
                          aria-label="Current position"
                          className="size-4 shrink-0 text-sandstone-600"
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-3.5 py-2.5 text-body2 text-sandstone-600">
                No positions yet. Type a name to create one.
              </p>
            )}
          </div>
        )}
      </div>

      {message && (
        <p id={errorId} role="alert" className="text-caption text-red-700">
          {message}
        </p>
      )}
    </div>
  );
}
