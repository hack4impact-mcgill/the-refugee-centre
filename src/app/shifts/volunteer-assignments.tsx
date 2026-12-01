"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import {
  BsCheckCircleFill,
  BsInfoCircle,
  BsPlus,
  BsPlusCircle,
  BsSearch,
} from "react-icons/bs";
import { toast } from "@/components/toast";
import {
  fitProblem,
  initialsOf,
  isActive,
  STATUS_STYLES,
  type AssignmentRecord,
  type AssignmentsResult,
  type ShownStatus,
  type VolunteerOption,
} from "@/lib/assignments";
import type { AssignmentChange } from "@/lib/schemas/assignment";
import type { ShiftDraft } from "@/lib/shifts";

/** "1 volunteer", "3 volunteers" */
export function volunteerCount(count: number) {
  return `${count} ${count === 1 ? "volunteer" : "volunteers"}`;
}

async function changeAssignments(
  shiftId: string,
  method: "POST" | "DELETE",
  volunteerIds: string[],
): Promise<AssignmentsResult> {
  const response = await fetch(`/api/shifts/${shiftId}/assignments`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ volunteerIds } satisfies AssignmentChange),
  });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

/**
 * The Volunteers tab's state. Volunteers are first placed in the shift's
 * empty rows, which is only kept here (auto-assign will fill rows the same
 * way, for an admin to check). Assigning the selected ones is what saves them.
 */
export function useShiftAssignments({
  shiftId,
  isNew,
  onSaved,
}: {
  shiftId: string;
  /** A shift that isn't created yet has nothing to load or assign to */
  isNew: boolean;
  /** After assigning or removing, with the shift's saved preferred number */
  onSaved: (volunteersNeeded: number) => void;
}) {
  // Null while loading
  const [saved, setSaved] = useState<AssignmentRecord[] | null>(
    isNew ? [] : null,
  );
  const [loadError, setLoadError] = useState(false);
  // Placed in a row, not assigned yet
  const [placed, setPlaced] = useState<VolunteerOption[]>([]);
  // Volunteer ids, placed or saved
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<"assign" | "remove" | null>(null);

  useEffect(() => {
    if (isNew) return;
    const controller = new AbortController();
    fetch(`/api/shifts/${shiftId}/assignments`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(await response.text());
        setSaved(await response.json());
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error(err);
        setLoadError(true);
      });
    return () => controller.abort();
  }, [shiftId, isNew]);

  /** Holding one of the shift's spots: assigned, offered or accepted */
  const active = (saved ?? []).filter(({ status }) => isActive(status));
  /** Turned it down or let it lapse, listed after the spots */
  const inactive = (saved ?? []).filter(({ status }) => !isActive(status));
  const selectedPlaced = placed.filter(({ id }) => selected.has(id));
  const selectedSaved = active.filter(({ volunteerId }) =>
    selected.has(volunteerId),
  );

  function deselect(ids: string[]) {
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) next.delete(id);
      return next;
    });
  }

  function toggle(volunteerId: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(volunteerId)) next.add(volunteerId);
      return next;
    });
  }

  function place(volunteer: VolunteerOption) {
    setPlaced((current) => [...current, volunteer]);
  }

  /** Drops placed volunteers from the bottom so the rows fit `spots` */
  function fitTo(spots: number) {
    const keep = Math.max(0, spots - active.length);
    if (placed.length <= keep) return;
    deselect(placed.slice(keep).map(({ id }) => id));
    setPlaced(placed.slice(0, keep));
  }

  async function assign() {
    if (pending || !selectedPlaced.length) return;
    const ids = selectedPlaced.map(({ id }) => id);
    setPending("assign");
    try {
      const result = await changeAssignments(shiftId, "POST", ids);
      setSaved(result.assignments);
      setPlaced((current) => current.filter(({ id }) => !ids.includes(id)));
      deselect(ids);
      onSaved(result.volunteersNeeded);
      toast.success(`${volunteerCount(ids.length)} assigned`, {
        description: selectedPlaced.map(({ name }) => name).join(", "),
      });
    } catch (err) {
      console.error(err);
      toast.error("Couldn't assign volunteers", { description: "Try again." });
    } finally {
      setPending(null);
    }
  }

  async function remove() {
    if (pending) return;
    const placedIds = selectedPlaced.map(({ id }) => id);
    const savedIds = selectedSaved.map(({ volunteerId }) => volunteerId);
    setPlaced((current) => current.filter(({ id }) => !placedIds.includes(id)));
    deselect(placedIds);
    if (!savedIds.length) return;

    setPending("remove");
    try {
      const result = await changeAssignments(shiftId, "DELETE", savedIds);
      setSaved(result.assignments);
      deselect(savedIds);
      onSaved(result.volunteersNeeded);
      toast.success(`${volunteerCount(savedIds.length)} removed`, {
        description: selectedSaved.map(({ name }) => name).join(", "),
      });
    } catch (err) {
      console.error(err);
      toast.error("Couldn't remove volunteers", { description: "Try again." });
    } finally {
      setPending(null);
    }
  }

  return {
    loading: saved === null && !loadError,
    loadError,
    active,
    inactive,
    placed,
    selected,
    selectedPlaced,
    selectedCount: selectedPlaced.length + selectedSaved.length,
    pending,
    toggle,
    place,
    fitTo,
    assign,
    remove,
  };
}

export type ShiftAssignments = ReturnType<typeof useShiftAssignments>;

/** The volunteers matching what was typed, ones who fit the shift first */
function matchVolunteers(
  candidates: { volunteer: VolunteerOption; problem: string | null }[],
  query: string,
) {
  const typed = query.trim().toLowerCase();
  return candidates
    .map((candidate) => {
      const name = candidate.volunteer.name.toLowerCase();
      const rank = !typed
        ? 0
        : name.startsWith(typed)
          ? 0
          : name.split(/\s+/).some((word) => word.startsWith(typed))
            ? 1
            : name.includes(typed)
              ? 2
              : null;
      return { ...candidate, rank };
    })
    .filter((candidate) => candidate.rank !== null)
    .sort(
      (a, b) =>
        Number(a.problem !== null) - Number(b.problem !== null) ||
        a.rank! - b.rank! ||
        a.volunteer.name.localeCompare(b.volunteer.name),
    );
}

function StatusPill({ status }: { status: ShownStatus }) {
  const { label, pill } = STATUS_STYLES[status];
  return (
    <span
      className={`shrink-0 rounded border px-1 py-0.5 text-[11px] leading-none tracking-[0.53px] uppercase ${pill}`}
    >
      {label}
    </span>
  );
}

function VolunteerRow({
  name,
  languages,
  status,
  isSelected,
  onToggle,
}: {
  name: string;
  languages: string[];
  /** Null for a volunteer placed in the row but not assigned yet */
  status: ShownStatus | null;
  isSelected: boolean;
  /** Absent when the row can't be selected */
  onToggle?: () => void;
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
        {status && <StatusPill status={status} />}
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
  const [listPosition, setListPosition] = useState<CSSProperties | null>(null);

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const {
    active,
    inactive,
    placed,
    selected,
    selectedCount,
    loading,
    loadError,
    pending,
  } = state;
  const disabled = draft.isNew || loading || loadError;
  const emptyRows = Math.max(
    0,
    draft.volunteersNeeded - active.length - placed.length,
  );

  const onShift = new Set([
    ...active.map(({ volunteerId }) => volunteerId),
    ...inactive.map(({ volunteerId }) => volunteerId),
    ...placed.map(({ id }) => id),
  ]);
  const matches = matchVolunteers(
    volunteers
      .filter((volunteer) => !onShift.has(volunteer.id))
      .map((volunteer) => ({
        volunteer,
        problem: fitProblem(volunteer, draft),
      })),
    query,
  );
  const activeMatch = open && emptyRows > 0 ? matches[activeIndex] : undefined;

  // Keep the highlighted row in view while moving through a long list.
  useEffect(() => {
    if (!open) return;
    document
      .getElementById(`${id}-option-${activeIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [id, open, activeIndex]);

  // The list is fixed rather than absolute, so the tab's scrolling panel
  // doesn't clip it. It spans the search and auto-assign row, like the design,
  // and follows the row when the panel scrolls.
  useLayoutEffect(() => {
    const row = searchRowRef.current;
    if (!open || !row) return;
    function measure(row: HTMLDivElement) {
      const { left, bottom, width } = row.getBoundingClientRect();
      const top = bottom + 4;
      // Stops short of the bottom of the window; the list scrolls inside.
      setListPosition({
        left,
        top,
        width,
        maxHeight: Math.max(120, window.innerHeight - top - 8),
      });
    }
    measure(row);
    const remeasure = () => measure(row);
    window.addEventListener("scroll", remeasure, true);
    window.addEventListener("resize", remeasure);
    return () => {
      window.removeEventListener("scroll", remeasure, true);
      window.removeEventListener("resize", remeasure);
    };
  }, [open]);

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
        else setActiveIndex((index) => Math.min(index + 1, matches.length - 1));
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
          Create the shift first, then you can assign volunteers to it.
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
          title="Coming soon"
          className="h-9.5 shrink-0 cursor-not-allowed rounded-lg bg-navy-400 px-2.5 text-body2 text-navy-900"
        >
          Auto-assign volunteers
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
          {active.map(({ volunteerId, name, languages, status }) => (
            <VolunteerRow
              key={volunteerId}
              name={name}
              languages={languages}
              status={status}
              isSelected={selected.has(volunteerId)}
              onToggle={() => state.toggle(volunteerId)}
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
          {Array.from({ length: emptyRows }, (_, index) => (
            <li key={`empty-${index}`}>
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
            </li>
          ))}
          {inactive.map(({ volunteerId, name, languages, status }) => (
            <VolunteerRow
              key={volunteerId}
              name={name}
              languages={languages}
              status={status}
              isSelected={false}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
