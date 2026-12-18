"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { BsX } from "react-icons/bs";
import { toast } from "@/components/toast";
import { volunteerCount, type AutoAssignShift } from "@/lib/assignments";
import type { AcceptAutoAssign } from "@/lib/schemas/assignment";
import {
  AutoAssignErrorDialog,
  AutoAssignLoadingDialog,
  RequirementList,
} from "./auto-assign-dialogs";
import {
  byDay,
  EmptySlotChip,
  RecipientChip,
  timeLabel,
} from "./shift-confirmation";

type Person = { id: string; name: string };

/** Each shift's spots in this batch: a volunteer, or null for an open one */
type Slots = Record<string, (Person | null)[]>;

/** The slot a picker is open for: an index past the last adds a volunteer */
type Picking = { shiftId: string; index: number };

const ONE_SHIFT_AT_A_TIME =
  "If this keeps happening, you can still assign volunteers one shift at a time.";

function overlaps(a: AutoAssignShift, b: AutoAssignShift) {
  return a.start < b.end && b.start < a.end;
}

/** Lists who can take a spot; closes on Escape or a click outside it */
function VolunteerPicker({
  options,
  onPick,
  onClose,
}: {
  options: Person[];
  onPick: (person: Person) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      // The confirmation leaves a handled Escape alone.
      event.preventDefault();
      onClose();
    }
    function handlePointerDown(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) onClose();
    }
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="absolute top-full left-0 z-10 mt-1 w-64 rounded-lg border border-sandstone-300 bg-white py-1 shadow-[0_4px_10px_0_#0000001A]"
    >
      {options.length ? (
        <ul aria-label="Volunteers who fit">
          {options.map((person, index) => (
            <li key={person.id}>
              <button
                type="button"
                autoFocus={index === 0}
                onClick={() => onPick(person)}
                className="w-full cursor-pointer px-3 py-1.5 text-left text-body2 text-navy-900 hover:bg-sandstone-200 focus-visible:bg-sandstone-200 focus-visible:outline-none"
              >
                {person.name}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-3 py-1.5 text-body2 text-sandstone-700">
          Nobody else fits this shift.
        </p>
      )}
    </div>
  );
}

/**
 * The schedule-wide "Auto-assign vacancies" flow for `range` (the dates the
 * calendar shows): while the ranking runs, an "Assigning shifts" dialog;
 * then each shift with open spots and who would fill them. A volunteer's ×
 * leaves their spot open; an open spot, a name or + picks someone else who
 * fits. Accepting assigns them all as Assigned, or nothing if any fails.
 */
export default function AutoAssignConfirmation({
  range,
  onClose,
  onAccepted,
}: {
  range: { start: Date; end: Date };
  onClose: () => void;
  /** After the assignments were saved */
  onAccepted: () => void;
}) {
  const titleId = useId();
  // Null while loading
  const [plan, setPlan] = useState<AutoAssignShift[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  // Bumped to load again
  const [attempt, setAttempt] = useState(0);
  const [slots, setSlots] = useState<Slots>({});
  const [picking, setPicking] = useState<Picking | null>(null);
  // Shifts whose requirement breakdown is shown
  const [explained, setExplained] = useState<ReadonlySet<string>>(new Set());
  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      start: range.start.toISOString(),
      end: range.end.toISOString(),
    });
    fetch(`/api/auto-assign?${params}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(await response.text());
        return response.json() as Promise<AutoAssignShift[]>;
      })
      .then((loaded) => {
        if (!loaded.length) {
          toast.info("No open spots to fill", {
            description:
              "Every shift shown has all its volunteers, or has started.",
          });
          onClose();
          return;
        }
        setSlots(
          Object.fromEntries(
            loaded.map((shift) => [
              shift.id,
              [
                ...shift.volunteers,
                ...Array<null>(
                  Math.max(0, shift.openSpots - shift.volunteers.length),
                ).fill(null),
              ],
            ]),
          ),
        );
        setPlan(loaded);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error(err);
        setLoadError(true);
      });
    return () => controller.abort();
    // onClose only matters once loaded; a new one needn't load again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, attempt]);

  // Escape closes, unless a picker or dialog over it handled it
  useEffect(() => {
    if (!plan) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || accepting) return;
      onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [plan, accepting, onClose]);

  const toAssign = useMemo(
    () =>
      (plan ?? []).flatMap((shift) => {
        const volunteerIds = (slots[shift.id] ?? []).flatMap((person) =>
          person ? [person.id] : [],
        );
        return volunteerIds.length ? [{ shiftId: shift.id, volunteerIds }] : [];
      }),
    [plan, slots],
  );
  const assignmentCount = toAssign.reduce(
    (count, { volunteerIds }) => count + volunteerIds.length,
    0,
  );

  /**
   * Who can take a spot on `shift`: the ones the ranking picked or offered
   * as alternates, unless they're on it already or on a shift at the same
   * time in this batch.
   */
  function optionsFor(shift: AutoAssignShift) {
    const taken = new Set(
      (plan ?? [])
        .filter((other) => other.id === shift.id || overlaps(other, shift))
        .flatMap((other) => slots[other.id] ?? [])
        .flatMap((person) => (person ? [person.id] : [])),
    );
    const seen = new Set<string>();
    return [...shift.volunteers, ...shift.alternates].filter(({ id }) => {
      if (taken.has(id) || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }

  function setSlot(shiftId: string, index: number, person: Person | null) {
    setSlots((current) => {
      const next = [...(current[shiftId] ?? [])];
      next[index] = person;
      return { ...current, [shiftId]: next };
    });
  }

  async function accept() {
    if (accepting || !toAssign.length) return;
    setAccepting(true);
    setAcceptError(false);
    try {
      const response = await fetch("/api/auto-assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assignments: toAssign,
        } satisfies AcceptAutoAssign),
      });
      if (!response.ok) throw new Error(await response.text());
      const { assigned }: { assigned: number } = await response.json();
      toast.success(`${volunteerCount(assigned)} assigned`, {
        description: "Send their offer emails when you're ready.",
      });
      onAccepted();
      onClose();
    } catch (err) {
      console.error(err);
      setAcceptError(true);
      setAccepting(false);
    }
  }

  if (loadError) {
    return (
      <AutoAssignErrorDialog
        title="Couldn't assign shifts"
        hint={ONE_SHIFT_AT_A_TIME}
        onCancel={onClose}
        onRetry={() => {
          setLoadError(false);
          setAttempt((current) => current + 1);
        }}
      />
    );
  }
  if (!plan) return <AutoAssignLoadingDialog onCancel={onClose} />;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !accepting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-full w-202.5 max-w-full flex-col gap-5 rounded-lg border border-sandstone-500 bg-white p-8 shadow-[0_4px_10px_0_rgba(0,0,0,0.1)]"
      >
        <h2 id={titleId} className="text-body1 text-black">
          The following shift assignments will be made:
        </h2>

        <div className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1 pb-1">
          <div className="flex items-center gap-3 text-h6 text-black">
            <span className="w-100 shrink-0">Shift</span>
            <span>Volunteers Assigned</span>
          </div>
          <div className="flex flex-col gap-2">
            {byDay(plan).map((day) => (
              <section key={day.label} className="flex flex-col gap-3">
                <h3 className="text-body1 font-black text-black">
                  {day.label}
                </h3>
                <ul className="flex flex-col gap-3">
                  {day.shifts.map((shift) => {
                    const shiftSlots = slots[shift.id] ?? [];
                    const open = shiftSlots.filter((slot) => !slot).length;
                    const breakdownId = `${titleId}-${shift.id}`;
                    const isExplained = explained.has(shift.id);
                    const pickingIndex =
                      picking?.shiftId === shift.id ? picking.index : null;
                    const pick = (index: number) =>
                      setPicking({ shiftId: shift.id, index });
                    return (
                      <li key={shift.id} className="flex items-start gap-3">
                        <p className="flex w-100 shrink-0 gap-2 py-1 text-body1 whitespace-nowrap text-black">
                          {!shift.allDay && (
                            <>
                              <span>
                                {timeLabel(new Date(shift.start))}
                                {"  –  "}
                                {timeLabel(new Date(shift.end))}
                              </span>
                              <span
                                aria-hidden
                                className="text-body2 font-black text-navy-900"
                              >
                                ·
                              </span>
                            </>
                          )}
                          <span className="truncate">{shift.position}</span>
                        </p>
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                          <div className="relative">
                            <ul
                              aria-label={`Volunteers for ${shift.position}`}
                              className="flex flex-wrap items-center gap-2"
                            >
                              {shiftSlots.map((person, index) =>
                                person ? (
                                  <RecipientChip
                                    key={person.id}
                                    name={person.name}
                                    onOpen={() => pick(index)}
                                    openLabel={`Pick someone instead of ${person.name}`}
                                    onRemove={() =>
                                      setSlot(shift.id, index, null)
                                    }
                                    removeLabel={`Don't assign ${person.name}`}
                                  />
                                ) : (
                                  <EmptySlotChip
                                    key={`open-${index}`}
                                    text="Open"
                                    label="Pick a volunteer"
                                    onOpen={() => pick(index)}
                                  />
                                ),
                              )}
                              <EmptySlotChip
                                label="Add a volunteer"
                                onOpen={() => pick(shiftSlots.length)}
                              />
                            </ul>
                            {pickingIndex !== null && (
                              <VolunteerPicker
                                options={optionsFor(shift)}
                                onPick={(person) => {
                                  setSlot(shift.id, pickingIndex, person);
                                  setPicking(null);
                                }}
                                onClose={() => setPicking(null)}
                              />
                            )}
                          </div>
                          {open > 0 && (
                            <p className="flex items-center gap-1 rounded bg-red-100 px-1.5 py-0.5 text-body2 text-red-700">
                              <BsX aria-hidden className="size-4 shrink-0" />
                              {open} more needed
                              {shift.requirements && (
                                <>
                                  {" · "}
                                  <button
                                    type="button"
                                    aria-expanded={isExplained}
                                    aria-controls={breakdownId}
                                    onClick={() =>
                                      setExplained((current) => {
                                        const next = new Set(current);
                                        if (isExplained) next.delete(shift.id);
                                        else next.add(shift.id);
                                        return next;
                                      })
                                    }
                                    className="cursor-pointer underline-offset-2 hover:underline"
                                  >
                                    missing requirements
                                  </button>
                                </>
                              )}
                            </p>
                          )}
                          {open > 0 && shift.requirements && isExplained && (
                            <RequirementList
                              id={breakdownId}
                              requirements={shift.requirements}
                              shift={{
                                positionName: shift.position,
                                start: new Date(shift.start),
                                end: new Date(shift.end),
                                allDay: shift.allDay,
                                requiredLanguages: shift.requiredLanguages,
                              }}
                            />
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5 pt-5">
          <button
            type="button"
            onClick={onClose}
            disabled={accepting}
            className="flex cursor-pointer items-center rounded-lg border border-navy-900 px-2.5 py-2 text-body1 leading-5.5 text-navy-900 transition-colors hover:bg-sandstone-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            autoFocus
            onClick={accept}
            disabled={!assignmentCount || accepting}
            aria-busy={accepting || undefined}
            className="flex flex-1 cursor-pointer items-center justify-center rounded-lg bg-navy-900 px-2.5 py-2 text-body1 leading-5.5 text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-wait"
          >
            {accepting
              ? "Assigning…"
              : `Accept ${assignmentCount} assignment${assignmentCount === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>

      {acceptError && (
        <AutoAssignErrorDialog
          title="Couldn't assign shifts"
          hint={ONE_SHIFT_AT_A_TIME}
          onCancel={() => setAcceptError(false)}
          onRetry={accept}
        />
      )}
    </div>
  );
}
