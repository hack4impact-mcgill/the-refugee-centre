"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  BsCheckCircleFill,
  BsInfoCircle,
  BsPlus,
  BsPlusCircle,
  BsSearch,
} from "react-icons/bs";
import { FaMagic } from "react-icons/fa";
import {
  fitCheckFor,
  initialsOf,
  STATUS_STYLES,
  volunteerCount,
  type ShownStatus,
  type VolunteerOption,
} from "@/lib/assignments";
import { searchByName } from "@/lib/search";
import type { ShiftDraft } from "@/lib/shifts";
import StatusMenu from "./status-menu";
import { useAnchoredPosition } from "./use-anchored-position";
import type { ShiftAssignments } from "./use-shift-assignments";

/** Not yet assigned to the shift, with why they don't fit it, if they don't */
type Candidate = { volunteer: VolunteerOption; problem: string | null };

function VolunteerRow({
  name,
  languages,
  status,
  isSelected,
  onToggle,
  onStatusChange,
  statusDisabled = false,
}: {
  name: string;
  languages: string[];
  /** Null for a volunteer placed in the row but not assigned yet */
  status: ShownStatus | null;
  isSelected: boolean;
  /** Absent when the row can't be selected */
  onToggle?: () => void;
  onStatusChange?: (status: ShownStatus) => void;
  /** E.g. while a status change is being saved */
  statusDisabled?: boolean;
}) {
  return (
    <li
      className={`flex min-h-9 items-center justify-between gap-3 rounded-lg px-2 py-0.5 transition-colors ${
        isSelected ? "bg-navy-200" : ""
      }`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden
          className={`flex size-5.5 shrink-0 items-center justify-center rounded-full border border-sandstone-100 text-[11px] leading-none text-sandstone-900 ${
            status ? STATUS_STYLES[status].avatar : "bg-sandstone-400"
          }`}
        >
          {initialsOf(name)}
        </span>
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-body2 text-sandstone-900">{name}</span>
          {languages.length > 0 && (
            <span className="truncate text-[11px] leading-[13px] text-sandstone-900">
              {languages.join(" · ")}
            </span>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {status && onStatusChange && (
          <StatusMenu
            name={name}
            status={status}
            disabled={statusDisabled}
            onChange={onStatusChange}
          />
        )}
        {onToggle && (
          <button
            type="button"
            aria-pressed={isSelected}
            aria-label={`${isSelected ? "Deselect" : "Select"} ${name}`}
            onClick={onToggle}
            className="flex size-6 cursor-pointer items-center justify-center rounded-full text-navy-900 transition-colors hover:bg-sandstone-300"
          >
            {isSelected ? (
              <BsCheckCircleFill aria-hidden className="size-5" />
            ) : (
              <BsPlusCircle aria-hidden className="size-5" />
            )}
          </button>
        )}
      </div>
    </li>
  );
}

/** How long (ms) an empty row's space takes to open or close */
const ROW_SPACE_MS = 180;
/** How long (ms) an empty row takes to fade in or out */
const ROW_FADE_MS = 180;
const ROW_EASING = "cubic-bezier(0.2, 0, 0, 1)";
/**
 * How small an empty row is as it starts to fade in or finishes fading out:
 * it pops out of its middle, and shrinks back into it. No bigger than its
 * full size on the way, or it would reach past the panel's edges and bring
 * up a scrollbar.
 */
const ROW_POP_SCALE = 0.75;

/**
 * One of the shift's empty rows. Raising the preferred number of volunteers
 * (`entering`) first opens up the row's space, pushing what's below down, and
 * then fades and grows the row in. Lowering it (`leaving`) plays that
 * backwards: the row fades and shrinks out, then its space closes, and then `onLeft` is called to take
 * it away. Nothing else in the list moves but what's below the row.
 */
function EmptyRow({
  entering,
  leaving,
  onLeft,
  children,
}: {
  entering: boolean;
  leaving: boolean;
  onLeft: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLLIElement>(null);
  // Only a row added after the list is shown comes in
  const enterOnMount = useRef(entering);

  /** The row's space: its height, then the gap before it in the list */
  function space(row: HTMLLIElement) {
    const gap = parseFloat(getComputedStyle(row.parentElement!).rowGap) || 0;
    // Clipped while animating: the row's button keeps its full height, and
    // sticking out below the shorter row it would reach past the bottom of
    // the scrolling volunteers panel, showing a scrollbar for a moment (which
    // narrows everything in the panel).
    return {
      open: {
        height: `${row.offsetHeight}px`,
        marginTop: "0px",
        overflow: "clip",
      },
      closed: { height: "0px", marginTop: `${-gap}px`, overflow: "clip" },
    };
  }

  const duration = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : ROW_SPACE_MS + ROW_FADE_MS;

  useLayoutEffect(() => {
    const row = ref.current;
    if (!row || !enterOnMount.current) return;
    const { open, closed } = space(row);
    const opened = ROW_SPACE_MS / (ROW_SPACE_MS + ROW_FADE_MS);
    const animation = row.animate(
      [
        { ...closed, opacity: 0, scale: ROW_POP_SCALE, easing: ROW_EASING },
        {
          ...open,
          opacity: 0,
          scale: ROW_POP_SCALE,
          offset: opened,
          easing: "ease-out",
        },
        { ...open, opacity: 1, scale: 1 },
      ],
      duration(),
    );
    return () => animation.cancel();
  }, []);

  useLayoutEffect(() => {
    const row = ref.current;
    if (!row || !leaving) return;
    const { open, closed } = space(row);
    const faded = ROW_FADE_MS / (ROW_SPACE_MS + ROW_FADE_MS);
    const animation = row.animate(
      [
        { ...open, opacity: 1, scale: 1, easing: "ease-in" },
        {
          ...open,
          opacity: 0,
          scale: ROW_POP_SCALE,
          offset: faded,
          easing: ROW_EASING,
        },
        { ...closed, opacity: 0, scale: ROW_POP_SCALE },
      ],
      { duration: duration(), fill: "forwards" },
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
 * The Volunteers tab's "Assign volunteers" section: a search to place
 * volunteers in the shift's rows, one row per preferred volunteer, then the
 * ones who turned it down.
 */
export default function VolunteerAssignments({
  draft,
  volunteers,
  state,
}: {
  draft: ShiftDraft;
  /** Every volunteer, alphabetically */
  volunteers: VolunteerOption[];
  state: ShiftAssignments;
}) {
  const id = useId();
  const searchId = `${id}-search`;
  const listId = `${id}-list`;
  const optionId = (index: number) => `${id}-option-${index}`;
  const searchRef = useRef<HTMLInputElement>(null);
  const searchRowRef = useRef<HTMLDivElement>(null);

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  // Spans the search and auto-assign row, like the design
  const listPosition = useAnchoredPosition(searchRowRef, open, {
    stretch: true,
  });

  const {
    active,
    inactive,
    placed,
    selected,
    selectedCount,
    loading,
    loadError,
    pending,
    changingStatus,
  } = state;
  const disabled = draft.isNew || loading || loadError;
  const emptyRows = Math.max(
    0,
    draft.volunteersNeeded - active.length - placed.length,
  );

  // The empty rows as last shown, to animate the ones the preferred number
  // adds (`entering`, the last ones) and takes away (`leaving`, still shown
  // after the others until they're gone). Placing a volunteer in a row, or
  // taking one out, swaps rows without animating.
  const [rows, setRows] = useState({
    needed: draft.volunteersNeeded,
    empty: emptyRows,
    entering: 0,
    leaving: 0,
  });
  if (rows.needed !== draft.volunteersNeeded || rows.empty !== emptyRows) {
    const added =
      rows.needed !== draft.volunteersNeeded ? emptyRows - rows.empty : 0;
    // Rows on their way out come back before any new ones are added
    const back = Math.min(rows.leaving, Math.max(0, added));
    setRows({
      needed: draft.volunteersNeeded,
      empty: emptyRows,
      entering: Math.max(0, added - back),
      leaving: rows.leaving - back + Math.max(0, -added),
    });
  }
  const rowLeft = useCallback(
    () =>
      setRows((current) => ({
        ...current,
        leaving: Math.max(0, current.leaving - 1),
      })),
    [],
  );

  // Only rebuilt when the shift's position, languages or times change
  const { position, requiredLanguages, start, end, allDay } = draft;
  const fitCheck = useMemo(
    () => fitCheckFor({ position, requiredLanguages, start, end, allDay }),
    [position, requiredLanguages, start, end, allDay],
  );

  // Worked out only while the list is open. Best match first, then
  // volunteers who fit the shift, then by name.
  let matches: Candidate[] = [];
  if (open) {
    const onShift = new Set([
      ...active.map(({ volunteerId }) => volunteerId),
      ...inactive.map(({ volunteerId }) => volunteerId),
      ...placed.map(({ id }) => id),
    ]);
    const candidates = volunteers
      .filter((volunteer) => !onShift.has(volunteer.id))
      .map((volunteer) => ({ volunteer, problem: fitCheck(volunteer) }));
    matches = searchByName(
      candidates,
      query,
      ({ volunteer }) => volunteer.name,
      (a, b) =>
        Number(a.problem !== null) - Number(b.problem !== null) ||
        a.volunteer.name.localeCompare(b.volunteer.name),
    );
  }
  const activeMatch = emptyRows > 0 ? matches[activeIndex] : undefined;

  // Keep the highlighted row in view while moving through a long list.
  useEffect(() => {
    if (!open) return;
    document
      .getElementById(`${id}-option-${activeIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [id, open, activeIndex]);

  function close() {
    setOpen(false);
    setQuery("");
  }

  function choose(volunteer: VolunteerOption) {
    if (emptyRows <= 0) return;
    state.place(volunteer);
    setQuery("");
    setActiveIndex(0);
    // The last empty row was just filled.
    if (emptyRows === 1) setOpen(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (!open) setOpen(true);
        else {
          setActiveIndex((index) =>
            Math.max(0, Math.min(index + 1, matches.length - 1)),
          );
        }
        break;
      case "ArrowUp":
        event.preventDefault();
        if (open) setActiveIndex((index) => Math.max(index - 1, 0));
        break;
      case "Enter":
        // Never submits the form (saving the shift) from the search.
        event.preventDefault();
        if (activeMatch) choose(activeMatch.volunteer);
        break;
      case "Escape":
        if (!open && !query) break;
        event.preventDefault();
        close();
        break;
    }
  }

  return (
    <section aria-labelledby={`${id}-label`} className="flex flex-col gap-2">
      <div className="flex h-8 items-end justify-between gap-2">
        <span
          id={`${id}-label`}
          className="text-overline text-navy-700 uppercase"
        >
          Assign volunteers
        </span>
        {selectedCount > 0 && (
          <button
            type="button"
            onClick={state.remove}
            disabled={pending !== null}
            className="cursor-pointer rounded px-2.5 py-1 text-[11px] leading-none tracking-[0.53px] text-red-700 transition-colors hover:bg-red-100 disabled:cursor-wait disabled:opacity-70"
          >
            {pending === "remove"
              ? "Removing…"
              : `Remove ${volunteerCount(selectedCount)}`}
          </button>
        )}
      </div>

      {draft.isNew && (
        <p className="flex items-center gap-2 rounded-lg bg-navy-200 px-3 py-2 text-body2 text-navy-800">
          <BsInfoCircle aria-hidden className="size-4 shrink-0" />
          Create the shift first to assign volunteers.
        </p>
      )}

      <div ref={searchRowRef} className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div
            className={`flex h-9.5 items-center gap-3 rounded-lg border border-sandstone-300 bg-white px-3 focus-within:border-navy-700 ${
              disabled ? "opacity-60" : ""
            }`}
          >
            <BsSearch
              aria-hidden
              className="size-5 shrink-0 text-sandstone-500"
            />
            <label className="sr-only" htmlFor={searchId}>
              Search volunteers
            </label>
            <input
              id={searchId}
              ref={searchRef}
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={
                activeMatch ? optionId(activeIndex) : undefined
              }
              autoComplete="off"
              disabled={disabled}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
                setOpen(true);
              }}
              onClick={() => setOpen(true)}
              onBlur={close}
              onKeyDown={handleKeyDown}
              placeholder="Search volunteers"
              className="min-w-0 flex-1 text-body1 text-navy-900 outline-none placeholder:text-sandstone-500 disabled:cursor-not-allowed"
            />
          </div>

          {open && listPosition && (
            <div
              style={listPosition}
              className="fixed z-20 flex flex-col overflow-clip rounded-lg border border-sandstone-300 bg-white py-1 shadow-[0_8px_20px_0_rgba(22,52,69,0.16)]"
            >
              {emptyRows <= 0 && (
                <p className="border-b border-sandstone-300 px-3 py-2 text-body2 text-sandstone-600">
                  Every row is filled. Use + above to add a row.
                </p>
              )}
              {matches.length ? (
                <ul
                  id={listId}
                  role="listbox"
                  aria-label="Volunteers"
                  className="max-h-56 min-h-0 overflow-y-auto"
                >
                  {matches.map(({ volunteer, problem }, index) => (
                    <li
                      key={volunteer.id}
                      id={optionId(index)}
                      role="option"
                      aria-selected={activeMatch === matches[index]}
                      aria-disabled={emptyRows <= 0 || undefined}
                      // mousedown would blur the field and close the list first.
                      onMouseDown={(event: MouseEvent) =>
                        event.preventDefault()
                      }
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => choose(volunteer)}
                      className={`flex min-h-9.5 items-center gap-3 px-3 py-1.5 ${
                        emptyRows <= 0
                          ? "cursor-not-allowed opacity-60"
                          : "cursor-pointer"
                      } ${activeMatch === matches[index] ? "bg-sandstone-200" : ""}`}
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-body1 text-navy-900">
                          {volunteer.name}
                        </span>
                        {problem && (
                          <span className="truncate text-[11px] leading-[13px] text-sandstone-600">
                            {problem}
                          </span>
                        )}
                      </span>
                      <BsPlus
                        aria-hidden
                        className="size-5 shrink-0 text-navy-900"
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="flex h-9.5 items-center px-3 py-2 text-body2 text-sandstone-600">
                  {query.trim()
                    ? "No volunteers match."
                    : "Every volunteer is on this shift."}
                </p>
              )}
            </div>
          )}
        </div>

        {/* TODO: fill the empty rows with the best-ranked volunteers. */}
        <button
          type="button"
          disabled
          aria-label="Auto-assign volunteers"
          title="Auto-assign volunteers (coming soon)"
          className="flex size-9.5 shrink-0 cursor-not-allowed items-center justify-center rounded-lg bg-navy-400 text-navy-900"
        >
          <FaMagic aria-hidden className="size-4.5" />
        </button>
      </div>

      {loadError ? (
        <p role="alert" className="text-body2 text-red-700">
          Couldn&apos;t load this shift&apos;s volunteers.
        </p>
      ) : loading ? (
        <p className="text-body2 text-sandstone-600">Loading volunteers…</p>
      ) : (
        <ul
          aria-label="Volunteers on this shift"
          className="flex flex-col gap-2"
        >
          {active.map((assignment) => (
            <VolunteerRow
              key={assignment.volunteerId}
              {...assignment}
              isSelected={selected.has(assignment.volunteerId)}
              onToggle={() => state.toggle(assignment.volunteerId)}
              onStatusChange={(status) =>
                state.changeStatus(assignment, status)
              }
              statusDisabled={changingStatus !== null}
            />
          ))}
          {placed.map(({ id: volunteerId, name, languages }) => (
            <VolunteerRow
              key={volunteerId}
              name={name}
              languages={languages}
              status={null}
              isSelected={selected.has(volunteerId)}
              onToggle={() => state.toggle(volunteerId)}
            />
          ))}
          {Array.from({ length: emptyRows + rows.leaving }, (_, index) => (
            <EmptyRow
              key={`empty-${index}`}
              entering={index >= emptyRows - rows.entering && index < emptyRows}
              leaving={index >= emptyRows}
              onLeft={rowLeft}
            >
              <button
                type="button"
                aria-label="Add a volunteer"
                disabled={disabled}
                onClick={() => {
                  searchRef.current?.focus();
                  setOpen(true);
                }}
                className="flex h-9 w-full cursor-pointer items-center justify-center rounded-lg border border-dashed border-sandstone-500 bg-sandstone-200 text-sandstone-600 transition-colors hover:bg-sandstone-300 disabled:cursor-not-allowed disabled:hover:bg-sandstone-200"
              >
                <BsPlus aria-hidden className="size-4" />
              </button>
            </EmptyRow>
          ))}
          {inactive.map((assignment) => (
            <VolunteerRow
              key={assignment.volunteerId}
              {...assignment}
              isSelected={false}
              onStatusChange={(status) =>
                state.changeStatus(assignment, status)
              }
              statusDisabled={changingStatus !== null}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
