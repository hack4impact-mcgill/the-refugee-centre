"use client";

import { useEffect, useState } from "react";
import { toast } from "@/components/toast";
import {
  isActive,
  volunteerCount,
  type AssignmentRecord,
  type AssignmentsResult,
  type VolunteerOption,
} from "@/lib/assignments";
import type { AssignmentChange } from "@/lib/schemas/assignment";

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
