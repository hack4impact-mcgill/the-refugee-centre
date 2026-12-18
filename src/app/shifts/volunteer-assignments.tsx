"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { BsInfoCircle, BsPlus, BsSearch, BsX } from "react-icons/bs";
import Avatar from "@/components/avatar";
import StatusMenu from "@/components/status-menu";
import { useAnchoredPosition } from "@/components/use-anchored-position";
import {
  fitCheckFor,
  initialsOf,
  STATUS_STYLES,
  volunteerCount,
  type ShownStatus,
  type VolunteerOption,
} from "@/lib/assignments";
import type { RequirementCount } from "@/lib/ranking/filters";
import { searchByName } from "@/lib/search";
import type { ShiftDraft } from "@/lib/shifts";
import { AutoAssignErrorDialog, NoMatchesDialog } from "./auto-assign-dialogs";
import EmptyRow, { useEmptyRows } from "./empty-row";
import { reducedMotion } from "./popup-motion";
import type { ShiftAssignments } from "./use-shift-assignments";

/** `highlightedRow` for the first empty row, rather than a volunteer's */
export const EMPTY_ROW = "empty";

/**
 * Arriving from a volunteer or open spot clicked in the summary or the "Send
 * emails" dialog: scrolls their row into view, focuses it, and flashes it so
 * it's easy to spot. Returns a function that ends the flash.
 */
function highlight(row: HTMLElement) {
  // Scrolls just the Volunteers panel: scrollIntoView (or focusing without
  // preventScroll) would also scroll the page and calendar behind the popup.
  const panel = row.closest<HTMLElement>('[role="tabpanel"]');
  if (panel) {
    const rowBox = row.getBoundingClientRect();
    const panelBox = panel.getBoundingClientRect();
    const padding = parseFloat(getComputedStyle(panel).paddingBottom) || 0;
    const below = rowBox.bottom + padding - panelBox.bottom;
    if (below > 0) panel.scrollTop += below;
  }
  // An empty row is a button itself. In a volunteer's, its first control: the
  // button covering the row to select it, or else the status menu. No focus
  // ring, as when the summary focuses its Edit button.
  const isButton = row.matches("button");
  const control = isButton ? row : row.querySelector("button");
  control?.focus({ focusVisible: false, preventScroll: true });
  if (reducedMotion()) return;
  // Empty rows are already shaded, so they flash darker
  const shade = isButton ? 400 : 300;
  const animation = row.animate(
    [
      { backgroundColor: `var(--color-sandstone-${shade})` },
      { backgroundColor: getComputedStyle(row).backgroundColor },
    ],
    { duration: 1200, delay: 150, easing: "ease-in", fill: "backwards" },
  );
  return () => animation.cancel();
}

/** Not yet assigned to the shift, with why they don't fit it, if they don't */
type Candidate = { volunteer: VolunteerOption; problem: string | null };

function VolunteerRow({
  name,
  languages,
  status,
  isSelected,
  onToggle,
  onUnplace,
  onStatusChange,
  statusDisabled = false,
  highlighted = false,
}: {
  name: string;
  languages: string[];
  /** Null for a volunteer placed in the row but not assigned yet */
  status: ShownStatus | null;
  isSelected: boolean;
  /**
   * Selects a saved volunteer to remove, by clicking their row. Absent when
   * they can't be.
   */
  onToggle?: () => void;
  /** Takes a placed volunteer back out of the row */
  onUnplace?: () => void;
  onStatusChange?: (status: ShownStatus) => void;
  /** E.g. while a status change is being saved */
  statusDisabled?: boolean;
  /** Marks the row to `highlight` when the tab opens */
  highlighted?: boolean;
}) {
  return (
    <li
      data-highlighted={highlighted || undefined}
      className={`relative flex min-h-9 items-center justify-between gap-3 rounded-lg px-2 py-0.5 transition-colors ${
        // Selecting is only for removing, so the whole row turns red.
        isSelected
          ? "bg-red-200 ring-1 ring-red-400 ring-inset"
          : onToggle
            ? "has-[>button:hover]:bg-sandstone-200"
            : ""
      }`}
    >
      {onToggle && (
        // Covers the row, under its controls (which come later, so they're
        // drawn on top without a z-index trapping the status menu's list).
        <button
          type="button"
          aria-pressed={isSelected}
          aria-label={`${isSelected ? "Deselect" : "Select"} ${name} to remove`}
          onClick={onToggle}
          className="absolute inset-0 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-navy-700"
        />
      )}
      <div className="flex min-w-0 items-center gap-2.5">
        <Avatar
          className={`text-sandstone-900 ${
            status
              ? STATUS_STYLES[status].avatar
              : // Placed, not assigned yet: hasn't taken the spot
                "bg-sandstone-400 motion-safe:animate-tentative motion-reduce:opacity-75"
          }`}
        >
          {initialsOf(name)}
        </Avatar>
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-body2 text-sandstone-900">{name}</span>
          {languages.length > 0 && (
            <span className="truncate text-[11px] leading-[13px] text-sandstone-900">
              {languages.join(" · ")}
            </span>
          )}
        </div>
      </div>
      {/* A plain status pill lets clicks through to select the row */}
      <div className="pointer-events-none relative flex shrink-0 items-center gap-3 [&_[role=menu]]:pointer-events-auto [&_button]:pointer-events-auto">
        {status && onStatusChange && (
          <StatusMenu
            name={name}
            status={status}
            disabled={statusDisabled}
            onChange={onStatusChange}
          />
        )}
        {onUnplace && (
          <button
            type="button"
            aria-label={`Take ${name} out of this row`}
            title="Take out of this row"
            onClick={onUnplace}
            className="flex size-6 cursor-pointer items-center justify-center rounded-full text-navy-900 transition-colors hover:bg-sandstone-300"
          >
            <BsX aria-hidden className="size-5" />
          </button>
        )}
      </div>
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
  highlightedRow = null,
  onShowShiftInfo,
}: {
  draft: ShiftDraft;
  /** Every volunteer, alphabetically */
  volunteers: VolunteerOption[];
  state: ShiftAssignments;
  /** A volunteer's id or EMPTY_ROW, to `highlight` when the tab opens */
  highlightedRow?: string | null;
  /** Switches to the Shift information tab, to change the time or position */
  onShowShiftInfo: () => void;
}) {
  const id = useId();
  const searchId = `${id}-search`;
  const listId = `${id}-list`;
  const optionId = (index: number) => `${id}-option-${index}`;
  const sectionRef = useRef<HTMLElement>(null);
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
    suggesting,
    autoAssignProblem,
  } = state;
  const disabled = loading || loadError;
  // Nobody is placed by hand while auto-assign's suggestions are on their way.
  const placingDisabled = disabled || suggesting;
  const emptyRows = Math.max(
    0,
    draft.volunteersNeeded - active.length - placed.length,
  );
  // A past shift has nobody left to auto-assign, as in the design.
  const [openedAt] = useState(() => new Date());
  const ended = draft.end <= openedAt;
  // Why auto-assign can't run, if it can't
  const autoAssignBlocker = !draft.position
    ? "Pick a position first"
    : emptyRows <= 0
      ? "Every row is filled"
      : null;

  // Includes rows still animating out
  const emptyRowList = useEmptyRows(emptyRows, draft.volunteersNeeded);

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

  // Only when the tab opens (or once its rows have loaded), not if the row is
  // later removed and comes back
  useEffect(() => {
    if (loading) return;
    const row =
      sectionRef.current?.querySelector<HTMLElement>("[data-highlighted]");
    if (row) return highlight(row);
  }, [loading]);

  // Keep the active option in view while moving through a long list.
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
    if (emptyRows <= 0 || suggesting) return;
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

  function runAutoAssign() {
    if (!position) return;
    state.autoAssign(
      {
        startTime: start,
        endTime: end,
        allDay,
        positionId: position.id,
        requiredLanguages,
      },
      volunteers,
      emptyRows,
    );
  }

  /** From the no-matches dialog: to the field behind the unmet requirement */
  function changeRequirements(requirement: RequirementCount["requirement"]) {
    state.dismissAutoAssignProblem();
    if (requirement === "languages") {
      document.getElementById("shift-required-languages")?.focus();
    } else {
      onShowShiftInfo();
    }
  }

  function chooseManually() {
    state.dismissAutoAssignProblem();
    searchRef.current?.focus();
    setOpen(true);
  }

  return (
    <section
      ref={sectionRef}
      aria-labelledby={`${id}-label`}
      className="flex flex-col gap-2"
    >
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

      {draft.isNew && draft.repeat && (
        <p className="flex items-center gap-2 rounded-lg bg-navy-200 px-3 py-2 text-body2 text-navy-800">
          <BsInfoCircle aria-hidden className="size-4 shrink-0" />
          Volunteers are assigned to every shift in the series.
        </p>
      )}

      <div ref={searchRowRef} className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div
            className={`flex h-9.5 items-center gap-3 rounded-lg border border-sandstone-300 bg-white px-3 focus-within:border-navy-700 ${
              placingDisabled ? "opacity-60" : ""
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
              disabled={placingDisabled}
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

        {!ended && (
          <button
            type="button"
            disabled={disabled || autoAssignBlocker !== null}
            aria-busy={suggesting || undefined}
            title={autoAssignBlocker ?? undefined}
            onClick={runAutoAssign}
            className="h-9.5 shrink-0 cursor-pointer rounded-lg bg-navy-900 px-3 text-body1 text-white transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:bg-navy-400 disabled:text-navy-900 aria-busy:cursor-wait aria-busy:opacity-70"
          >
            {suggesting ? "Auto-assigning…" : "Auto-assign volunteers"}
          </button>
        )}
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
              highlighted={assignment.volunteerId === highlightedRow}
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
              isSelected={false}
              onUnplace={() => state.unplace(volunteerId)}
            />
          ))}
          {emptyRowList.map(({ key, ...motion }, index) => (
            <EmptyRow key={key} {...motion}>
              <button
                type="button"
                aria-label="Add a volunteer"
                data-highlighted={
                  (index === 0 && highlightedRow === EMPTY_ROW) || undefined
                }
                disabled={placingDisabled}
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

      {autoAssignProblem?.kind === "noMatches" && position && (
        <NoMatchesDialog
          requirements={autoAssignProblem.requirements}
          shift={{
            positionName: position.name,
            start,
            end,
            allDay,
            requiredLanguages,
          }}
          onClose={state.dismissAutoAssignProblem}
          onChangeRequirements={changeRequirements}
          onChooseManually={chooseManually}
        />
      )}
      {autoAssignProblem?.kind === "failed" && (
        <AutoAssignErrorDialog
          onCancel={state.dismissAutoAssignProblem}
          onRetry={runAutoAssign}
        />
      )}
    </section>
  );
}
