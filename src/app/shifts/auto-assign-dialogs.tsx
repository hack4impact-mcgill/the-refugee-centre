"use client";

import { useEffect, useId, type ReactNode } from "react";
import { BsCheck, BsExclamationCircle, BsX } from "react-icons/bs";
import type { Language } from "@/generated/prisma/enums";
import { RANKING_CONFIG } from "@/lib/ranking/config";
import type { RequirementCount } from "@/lib/ranking/filters";
import { formatWhen } from "@/lib/shifts";

const outlineButtonClassName =
  "h-9.5 cursor-pointer rounded-lg border border-navy-900 px-3 text-body1 text-navy-900 transition-colors hover:bg-sandstone-300";
const primaryButtonClassName =
  "h-9.5 cursor-pointer rounded-lg bg-navy-900 px-3 text-body1 text-white transition-colors hover:bg-navy-800";

const languageList = new Intl.ListFormat("en", { type: "conjunction" });

/** The shift a dialog is about, as the popup shows it */
type DialogShift = {
  positionName: string;
  start: Date;
  end: Date;
  allDay: boolean;
  requiredLanguages: Language[];
};

/**
 * A dialog over the page. Render it inside the shift popup: a click outside
 * the popup closes it. Escape closes the dialog rather than the popup.
 */
function Dialog({
  labelledBy,
  describedBy,
  onClose,
  children,
}: {
  labelledBy: string;
  describedBy: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      // The popup leaves a handled Escape alone (shift-popup.tsx).
      event.preventDefault();
      onClose();
    }
    // Before the popup's own listener
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 p-4">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        className="flex w-full max-w-168 flex-col gap-4 rounded-lg border border-sandstone-400 bg-white p-6 shadow-[0_4px_10px_0_#0000001A]"
      >
        {children}
      </div>
    </div>
  );
}

/** What each requirement in a breakdown says */
function requirementLabel(
  requirement: RequirementCount["requirement"],
  shift: DialogShift,
) {
  switch (requirement) {
    case "volunteers":
      return "Volunteers";
    case "position":
      return `Approved for ${shift.positionName}`;
    case "languages":
      return `Speak ${languageList.format(shift.requiredLanguages)} (required)`;
    case "availability":
      return `Available ${formatWhen(shift)}`;
    case "noShows":
      return `Fewer than ${RANKING_CONFIG.maxNoShows} no-shows`;
    case "notOnShift":
      return "Not on this shift before";
    case "noOverlap":
      return "Not already on a shift at this time";
    case "noPendingOffer":
      return "No other offer waiting";
    case "weeklyCap":
      return `Fewer than ${RANKING_CONFIG.weeklyCap} shifts that week`;
  }
}

/**
 * The requirements to list, up to the first nobody meets. Ones every
 * volunteer meets here are left out: no languages required, or an all-day
 * shift, which needs no availability.
 */
function shownRequirements(
  requirements: RequirementCount[],
  shift: DialogShift,
) {
  const shown = requirements.filter(
    ({ requirement }) =>
      !(requirement === "languages" && !shift.requiredLanguages.length) &&
      !(requirement === "availability" && shift.allDay),
  );
  const firstUnmet = shown.findIndex(({ count }) => count === 0);
  return firstUnmet === -1 ? shown : shown.slice(0, firstUnmet + 1);
}

/** Says why auto-assign found nobody: how many meet each requirement */
export function NoMatchesDialog({
  requirements,
  shift,
  onClose,
  onChangeRequirements,
  onChooseManually,
}: {
  requirements: RequirementCount[];
  shift: DialogShift;
  onClose: () => void;
  /** Given the first requirement nobody meets */
  onChangeRequirements: (requirement: RequirementCount["requirement"]) => void;
  onChooseManually: () => void;
}) {
  const titleId = useId();
  const messageId = useId();
  const rows = shownRequirements(requirements, shift);
  const unmet = rows.find(({ count }) => count === 0);

  return (
    <Dialog labelledBy={titleId} describedBy={messageId} onClose={onClose}>
      <h2 id={titleId} className="text-h6 font-semibold text-navy-900">
        No volunteers could be auto-assigned
      </h2>
      <p id={messageId} className="text-body1 text-navy-900">
        Nobody matches every requirement for {shift.positionName} on{" "}
        {formatWhen(shift)}.
      </p>
      <ul className="flex flex-col gap-2 rounded-lg border border-sandstone-300 bg-sandstone-100 px-4 py-3">
        {rows.map(({ requirement, count }) => {
          const met = count > 0;
          return (
            <li
              key={requirement}
              className={`flex items-center gap-2 text-body2 ${
                met ? "text-navy-900" : "text-red-700"
              }`}
            >
              {met ? (
                <BsCheck aria-hidden className="size-5 text-green-600" />
              ) : (
                <BsX aria-hidden className="size-5" />
              )}
              <span className="flex-1">
                {requirementLabel(requirement, shift)}
              </span>
              <span className="font-semibold">{count}</span>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onClose}
          className="mr-auto cursor-pointer rounded-lg px-2 py-2 text-body1 text-navy-900 hover:bg-sandstone-200"
        >
          Close
        </button>
        <button
          type="button"
          onClick={() =>
            onChangeRequirements(unmet?.requirement ?? "volunteers")
          }
          className={outlineButtonClassName}
        >
          Change requirements
        </button>
        <button
          type="button"
          autoFocus
          onClick={onChooseManually}
          className={primaryButtonClassName}
        >
          Choose manually
        </button>
      </div>
    </Dialog>
  );
}

/** Says auto-assign's request failed, with nothing changed */
export function AutoAssignErrorDialog({
  onCancel,
  onRetry,
}: {
  onCancel: () => void;
  onRetry: () => void;
}) {
  const titleId = useId();
  const messageId = useId();

  return (
    <Dialog labelledBy={titleId} describedBy={messageId} onClose={onCancel}>
      <h2
        id={titleId}
        className="flex items-center gap-2 text-h6 font-semibold text-navy-900"
      >
        <BsExclamationCircle aria-hidden className="size-6 text-red-700" />
        Couldn&apos;t auto-assign volunteers
      </h2>
      <div id={messageId} className="flex flex-col gap-3">
        <p className="text-body1 text-navy-900">
          We couldn&apos;t complete this action, and nothing was changed.
        </p>
        <p className="text-body2 text-sandstone-600">
          If this keeps happening, you can still add volunteers from the search.
        </p>
      </div>
      <div className="flex items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          className={outlineButtonClassName}
        >
          Cancel
        </button>
        <button
          type="button"
          autoFocus
          onClick={onRetry}
          className={primaryButtonClassName}
        >
          Try again
        </button>
      </div>
    </Dialog>
  );
}
