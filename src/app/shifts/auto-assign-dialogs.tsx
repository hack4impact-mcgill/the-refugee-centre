"use client";

import { useEffect, useId, type ReactNode } from "react";
import { BsCheck, BsExclamationCircle, BsX } from "react-icons/bs";
import type { Language } from "@/generated/prisma/enums";
import { RANKING_CONFIG } from "@/lib/ranking/config";
import type { RequirementCount } from "@/lib/ranking/filters";
import { formatShiftWhen } from "@/lib/shift-history";

export const outlineButtonClassName =
  "h-9.5 cursor-pointer rounded-lg border border-navy-900 px-3 text-body1 text-navy-900 transition-colors hover:bg-sandstone-300";
export const primaryButtonClassName =
  "h-9.5 cursor-pointer rounded-lg bg-navy-900 px-3 text-body1 text-white transition-colors hover:bg-navy-800";

const languageList = new Intl.ListFormat("en", { type: "conjunction" });

/** The shift a dialog is about */
type DialogShift = {
  positionName: string;
  start: Date;
  end: Date;
  allDay: boolean;
  requiredLanguages: Language[];
};

/**
 * "Tue, Jan 27, 2026 · 9:15 AM – 10:15 AM", as the Send emails dialog says
 * it, in the time zone the ranking checks availability in
 */
function when({ start, end, allDay }: DialogShift) {
  return formatShiftWhen({ startTime: start, endTime: end, allDay });
}

/**
 * A dialog over the page, closed by Escape. What it's over should ignore
 * Escape while it's open (the shift popup's `suspended`).
 */
function Dialog({
  role = "alertdialog",
  labelledBy,
  describedBy,
  onClose,
  className = "max-w-168 gap-4",
  children,
}: {
  role?: "alertdialog" | "dialog";
  labelledBy: string;
  describedBy?: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        className={`flex w-full flex-col rounded-lg border border-sandstone-400 bg-white p-6 shadow-[0_4px_10px_0_#0000001A] ${className}`}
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
      return "Active volunteers";
    case "position":
      return `Approved for ${shift.positionName}`;
    case "languages":
      return `Speak ${languageList.format(shift.requiredLanguages)} (required)`;
    case "availability":
      return `Available ${when(shift)}`;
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

/** How many volunteers meet each requirement in turn, up to the first nobody meets */
export function RequirementList({
  requirements,
  shift,
  id,
}: {
  requirements: RequirementCount[];
  shift: DialogShift;
  id?: string;
}) {
  return (
    <ul
      id={id}
      className="flex flex-col gap-2 rounded-lg border border-sandstone-300 bg-sandstone-100 px-4 py-3"
    >
      {shownRequirements(requirements, shift).map(({ requirement, count }) => {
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
  );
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
  const unmet = shownRequirements(requirements, shift).find(
    ({ count }) => count === 0,
  );

  return (
    <Dialog labelledBy={titleId} describedBy={messageId} onClose={onClose}>
      <h2 id={titleId} className="text-h6 font-semibold text-navy-900">
        No volunteers could be auto-assigned
      </h2>
      <p id={messageId} className="text-body1 text-navy-900">
        Nobody matches every requirement for {shift.positionName} on{" "}
        {when(shift)}.
      </p>
      <RequirementList requirements={requirements} shift={shift} />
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
  title = "Couldn't auto-assign volunteers",
  hint = "If this keeps happening, you can still add volunteers from the search.",
  onCancel,
  onRetry,
}: {
  title?: string;
  /** What to do instead */
  hint?: string;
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
        {title}
      </h2>
      <div id={messageId} className="flex flex-col gap-3">
        <p className="text-body1 text-navy-900">
          We couldn&apos;t complete this action, and nothing was changed.
        </p>
        <p className="text-body2 text-sandstone-600">{hint}</p>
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

/** While the schedule-wide auto-assign works out who goes where */
export function AutoAssignLoadingDialog({
  onCancel,
}: {
  onCancel: () => void;
}) {
  const titleId = useId();

  return (
    <Dialog
      role="dialog"
      labelledBy={titleId}
      onClose={onCancel}
      className="max-w-120 items-center gap-5"
    >
      <h2 id={titleId} className="text-h6 font-semibold text-navy-900">
        Assigning shifts
      </h2>
      <div role="status" aria-label="Loading" className="flex gap-3">
        {[0, 1, 2].map((dot) => (
          <span
            key={dot}
            className="size-4 rounded-full bg-navy-900 motion-safe:animate-pulse"
            style={{ animationDelay: `${dot * 200}ms` }}
          />
        ))}
      </div>
      <button
        type="button"
        autoFocus
        onClick={onCancel}
        className={`${outlineButtonClassName} w-50`}
      >
        Cancel
      </button>
    </Dialog>
  );
}
