"use client";

import { useEffect, useState } from "react";
import { toast } from "@/components/toast";
import {
  isActive,
  STATUS_STYLES,
  volunteerCount,
  type AssignmentRecord,
  type AssignmentsResult,
  type ShownStatus,
  type Suggestions,
  type VolunteerOption,
} from "@/lib/assignments";
import type { RequirementCount } from "@/lib/ranking/filters";
import type { RankingShift } from "@/lib/ranking/types";
import type { AssignmentChange, StatusChange } from "@/lib/schemas/assignment";

/** Auto-assign's toasts replace each other rather than stack */
const AUTO_ASSIGN_TOAST = "auto-assign";

/** Why auto-assign placed nobody, for the tab's dialog */
export type AutoAssignProblem =
  { kind: "noMatches"; requirements: RequirementCount[] } | { kind: "failed" };

/** Up to `limit` suggested volunteers for the shift as the popup shows it */
async function fetchSuggestions(
  shiftId: string,
  shift: Omit<RankingShift, "id">,
  limit: number,
): Promise<Suggestions> {
  const query = new URLSearchParams({
    limit: String(limit),
    startTime: shift.startTime.toISOString(),
    endTime: shift.endTime.toISOString(),
    allDay: String(shift.allDay),
    positionId: shift.positionId,
  });
  for (const language of shift.requiredLanguages) {
    query.append("requiredLanguages", language);
  }
  const response = await fetch(`/api/shifts/${shiftId}/suggestions?${query}`);
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

/** Sends a JSON change to the assignments API */
async function send(
  url: string,
  method: "POST" | "DELETE" | "PATCH",
  body: AssignmentChange | StatusChange,
): Promise<AssignmentsResult> {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

function changeAssignments(
  shiftId: string,
  method: "POST" | "DELETE",
  volunteerIds: string[],
) {
  return send(`/api/shifts/${shiftId}/assignments`, method, { volunteerIds });
}

/**
 * The Volunteers tab's state. Volunteers are first placed in the shift's
 * empty rows, which is only kept here (auto-assign fills rows the same way,
 * for an admin to check). Assigning is what saves everyone placed. Saved
 * volunteers can be selected to remove several at once.
 */
export function useShiftAssignments({
  shiftId,
  isNew,
  onSaved,
}: {
  shiftId: string;
  /**
   * A shift that isn't created yet has nothing to load. Its placed volunteers
   * are assigned by creating it, not by `assign`.
   */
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
  // Ids of saved volunteers holding a spot, to remove
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<"assign" | "remove" | null>(null);
  // The volunteer whose status is being changed
  const [changingStatus, setChangingStatus] = useState<string | null>(null);
  // Waiting for auto-assign's suggestions
  const [suggesting, setSuggesting] = useState(false);
  const [autoAssignProblem, setAutoAssignProblem] =
    useState<AutoAssignProblem | null>(null);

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

  /** Puts a volunteer picked from the search in a row, to assign */
  function place(volunteer: VolunteerOption) {
    setPlaced((current) => [...current, volunteer]);
  }

  /** Takes a placed volunteer back out of their row */
  function unplace(volunteerId: string) {
    setPlaced((current) => current.filter(({ id }) => id !== volunteerId));
  }

  /**
   * Fills up to `spots` empty rows with the best-ranked volunteers for
   * `shift`, as `place` does, skipping anyone already placed. Says so when
   * fewer are eligible than there are rows, and sets `autoAssignProblem` when
   * nobody is or the request fails. The tab keeps volunteers from being placed
   * by hand meanwhile (see `suggesting`).
   */
  async function autoAssign(
    shift: Omit<RankingShift, "id">,
    volunteers: VolunteerOption[],
    spots: number,
  ) {
    if (suggesting || spots <= 0) return;
    setSuggesting(true);
    setAutoAssignProblem(null);
    try {
      // Placed volunteers aren't saved, so may be suggested again: ask for
      // enough to fill every row without them.
      const { volunteerIds, requirements } = await fetchSuggestions(
        shiftId,
        shift,
        spots + placed.length,
      );
      if (requirements) {
        setAutoAssignProblem({ kind: "noMatches", requirements });
        return;
      }
      const placedIds = new Set(placed.map(({ id }) => id));
      const byId = new Map(
        volunteers.map((volunteer) => [volunteer.id, volunteer]),
      );
      const found = volunteerIds
        .filter((id) => !placedIds.has(id))
        .flatMap((id) => byId.get(id) ?? [])
        .slice(0, spots);

      setPlaced((current) => [...current, ...found]);

      const toastOptions = {
        id: AUTO_ASSIGN_TOAST,
        description: found.length
          ? "Review them, then assign."
          : "You can still add anyone from the search.",
      };
      if (found.length === spots) {
        toast.success(`${volunteerCount(found.length)} placed`, toastOptions);
      } else {
        toast.warning(
          found.length
            ? `Only ${found.length} eligible for ${spots} open ${spots === 1 ? "spot" : "spots"}`
            : // Everyone who fits is placed already
              "No more eligible volunteers for this shift",
          toastOptions,
        );
      }
    } catch (err) {
      console.error(err);
      setAutoAssignProblem({ kind: "failed" });
    } finally {
      setSuggesting(false);
    }
  }

  /** Drops placed volunteers from the bottom so the rows fit `spots` */
  function fitTo(spots: number) {
    const keep = Math.max(0, spots - active.length);
    if (placed.length <= keep) return;
    setPlaced(placed.slice(0, keep));
  }

  async function assign() {
    if (pending || !placed.length) return;
    const assigning = placed;
    const ids = assigning.map(({ id }) => id);
    setPending("assign");
    try {
      const result = await changeAssignments(shiftId, "POST", ids);
      setSaved(result.assignments);
      setPlaced((current) => current.filter(({ id }) => !ids.includes(id)));
      onSaved(result.volunteersNeeded);
      toast.success(`${volunteerCount(ids.length)} assigned`, {
        description: assigning.map(({ name }) => name).join(", "),
      });
    } catch (err) {
      console.error(err);
      toast.error("Couldn't assign volunteers", { description: "Try again." });
    } finally {
      setPending(null);
    }
  }

  async function remove() {
    const savedIds = selectedSaved.map(({ volunteerId }) => volunteerId);
    if (pending || !savedIds.length) return;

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

  /**
   * Sets a saved volunteer's status by hand. A spot it frees or takes moves
   * them between the shift's rows and the ones listed after them.
   */
  async function changeStatus(
    { volunteerId, name, status: from }: AssignmentRecord,
    status: ShownStatus,
  ) {
    if (changingStatus || status === from) return;
    setChangingStatus(volunteerId);
    try {
      const result = await send(
        `/api/shifts/${shiftId}/assignments/${volunteerId}`,
        "PATCH",
        { status },
      );
      setSaved(result.assignments);
      // Selection is only for volunteers holding a spot.
      if (!isActive(status)) deselect([volunteerId]);
      onSaved(result.volunteersNeeded);
    } catch (err) {
      console.error(err);
      toast.error(`Couldn't mark ${name} ${STATUS_STYLES[status].label}`, {
        description: "Try again.",
      });
    } finally {
      setChangingStatus(null);
    }
  }

  return {
    loading: saved === null && !loadError,
    loadError,
    active,
    inactive,
    placed,
    selected,
    selectedCount: selectedSaved.length,
    pending,
    changingStatus,
    suggesting,
    autoAssignProblem,
    dismissAutoAssignProblem: () => setAutoAssignProblem(null),
    toggle,
    place,
    unplace,
    autoAssign,
    fitTo,
    assign,
    remove,
    changeStatus,
  };
}

export type ShiftAssignments = ReturnType<typeof useShiftAssignments>;
