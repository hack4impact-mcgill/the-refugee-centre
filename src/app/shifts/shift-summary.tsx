"use client";

import type { ReactNode, Ref } from "react";
import {
  BsArrowRepeat,
  BsCardText,
  BsClock,
  BsFiles,
  BsGeoAlt,
  BsPencil,
  BsPersonFill,
  BsTrash,
  BsX,
} from "react-icons/bs";
import { initialsOf, STATUS_STYLES, volunteerCount } from "@/lib/assignments";
import { TRC_ADDRESS } from "@/lib/schemas/shift";
import {
  describeRepeat,
  formatDateLine,
  formatTimeLine,
  repeatOf,
  titleOf,
  type ShiftDraft,
} from "@/lib/shifts";
import type { ShiftAssignments } from "./use-shift-assignments";

// Keyboard focus shows the hover background, not an outline
const iconButtonClassName =
  "flex size-8 cursor-pointer items-center justify-center rounded-full text-navy-900 outline-none transition-colors hover:bg-sandstone-300 focus-visible:bg-sandstone-300 disabled:cursor-wait disabled:opacity-70";

/**
 * One line each: "The Refugee Centre" then its address at TRC, just the
 * address for Offsite ("Offsite" if none was given), or "Remote"
 */
function locationLines({ location, address }: ShiftDraft) {
  if (location === "TRC") return ["The Refugee Centre", TRC_ADDRESS];
  if (location === "Offsite") return [address.trim() || "Offsite"];
  return ["Remote"];
}

/** "1 volunteer · French required · Arabic preferred" */
function volunteersLine(draft: ShiftDraft) {
  const parts = [volunteerCount(draft.volunteersNeeded)];
  if (draft.requiredLanguages.length) {
    parts.push(`${draft.requiredLanguages.join(", ")} required`);
  }
  if (draft.preferredLanguages.length) {
    parts.push(`${draft.preferredLanguages.join(", ")} preferred`);
  }
  return parts.join(" · ");
}

function Row({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof BsClock;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-3">
      <dt className="pt-0.5">
        <Icon aria-label={label} className="size-4 shrink-0 text-navy-900" />
      </dt>
      <dd className="flex min-w-0 flex-1 flex-col gap-1">{children}</dd>
    </div>
  );
}

/**
 * A saved shift at a glance, shown when it's clicked on the calendar, before
 * any of its fields can be edited.
 */
export default function ShiftSummary({
  draft,
  assignments,
  deleting,
  editButtonRef,
  onEdit,
  onDelete,
  onDuplicate,
  onClose,
}: {
  draft: ShiftDraft;
  assignments: ShiftAssignments;
  /** While the shift is being deleted */
  deleting: boolean;
  /** Focused when the summary opens */
  editButtonRef: Ref<HTMLButtonElement>;
  onEdit: () => void;
  onDelete: () => void;
  /** Opens an unsaved copy of the shift on the next day */
  onDuplicate: () => void;
  onClose: () => void;
}) {
  const repeat = repeatOf(draft.recurrence);

  return (
    <div className="flex flex-col gap-1 p-3">
      <div className="flex justify-end gap-1">
        <button
          ref={editButtonRef}
          type="button"
          onClick={onEdit}
          aria-label="Edit shift"
          title="Edit shift"
          className={iconButtonClassName}
        >
          <BsPencil aria-hidden className="size-4" />
        </button>
        <button
          type="button"
          onClick={onDelete}
          disabled={deleting}
          aria-label={deleting ? "Deleting shift" : "Delete shift"}
          title="Delete shift"
          className={iconButtonClassName}
        >
          <BsTrash aria-hidden className="size-4" />
        </button>
        <button
          type="button"
          onClick={onDuplicate}
          aria-label="Duplicate shift"
          title="Duplicate to the next day"
          className={iconButtonClassName}
        >
          <BsFiles aria-hidden className="size-4" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          title="Close"
          className={iconButtonClassName}
        >
          <BsX aria-hidden className="size-6" />
        </button>
      </div>

      <h2 className="px-1 text-h5 font-normal! text-navy-900">
        {titleOf(draft)}
      </h2>

      <dl className="flex flex-col gap-3 px-1 pt-2 text-body2 text-navy-900">
        <Row icon={BsClock} label="When">
          <span>{formatDateLine(draft)}</span>
          <span>{formatTimeLine(draft)}</span>
        </Row>

        {repeat && (
          <Row icon={BsArrowRepeat} label="Repeats">
            {describeRepeat(repeat, draft.start)}
          </Row>
        )}

        <Row icon={BsGeoAlt} label="Location">
          {locationLines(draft).map((line) => (
            <span key={line}>{line}</span>
          ))}
        </Row>

        <Row icon={BsPersonFill} label="Volunteers">
          <span>{volunteersLine(draft)}</span>
          {assignments.loadError ? (
            <span className="text-red-700">
              Couldn&apos;t load this shift&apos;s volunteers.
            </span>
          ) : assignments.loading ? (
            <span className="text-sandstone-600">Loading volunteers…</span>
          ) : assignments.active.length === 0 ? (
            <span className="text-sandstone-600">No one assigned yet</span>
          ) : (
            <ul
              aria-label="Volunteers on this shift"
              // One row that runs off the right edge when there are too
              // many, scrollable sideways (trackpad or Shift + wheel) with
              // the scrollbar hidden.
              className="flex gap-1.5 overflow-x-auto overflow-y-hidden pt-1 [scrollbar-width:none]"
            >
              {assignments.active.map(({ volunteerId, name, status }) => (
                <li
                  key={volunteerId}
                  title={STATUS_STYLES[status].label}
                  className={`flex shrink-0 items-center gap-1.5 rounded-full border py-0.5 pr-2.5 pl-0.5 whitespace-nowrap ${STATUS_STYLES[status].pill}`}
                >
                  <span
                    aria-hidden
                    className={`flex size-5.5 shrink-0 items-center justify-center rounded-full border border-sandstone-100 text-[11px] leading-none text-sandstone-900 ${STATUS_STYLES[status].avatar}`}
                  >
                    {initialsOf(name)}
                  </span>
                  <span className="text-sandstone-900">{name}</span>
                  <span className="sr-only">
                    ({STATUS_STYLES[status].label})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Row>

        {draft.notes.trim() && (
          <Row icon={BsCardText} label="Notes">
            <p className="whitespace-pre-line">{draft.notes}</p>
          </Row>
        )}
      </dl>
    </div>
  );
}
