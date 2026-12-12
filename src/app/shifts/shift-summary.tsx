"use client";

import type { ReactNode, Ref } from "react";
import {
  BsArrowRepeat,
  BsCardText,
  BsClock,
  BsGeoAlt,
  BsPerson,
  BsPersonFill,
  BsPlus,
} from "react-icons/bs";
import { LuCopy, LuPen, LuTrash2, LuX } from "react-icons/lu";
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
import { EMPTY_ROW } from "./volunteer-assignments";

// Keyboard focus shows the hover background, not an outline
const iconButtonClassName =
  "flex size-8 cursor-pointer items-center justify-center rounded-full text-navy-900 outline-none transition-colors hover:bg-sandstone-300 focus-visible:bg-sandstone-300 disabled:cursor-wait disabled:opacity-70";

// Keyboard focus shows the hover shade
const pillClassName =
  "flex max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-full border py-0.5 pl-0.5 whitespace-nowrap outline-none transition-[filter] hover:brightness-95 focus-visible:brightness-95";

const avatarClassName =
  "flex size-5.5 shrink-0 items-center justify-center rounded-full border border-sandstone-100";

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
  onOpenVolunteers,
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
  /** Opens the form on the Volunteers tab, at this volunteer or EMPTY_ROW */
  onOpenVolunteers: (row: string) => void;
  onDelete: () => void;
  /** Opens an unsaved copy of the shift on the next day */
  onDuplicate: () => void;
  onClose: () => void;
}) {
  const repeat = repeatOf(draft.recurrence);
  const openSpots = draft.volunteersNeeded - assignments.active.length;
  const addLabel = `Add a volunteer (${openSpots} ${openSpots === 1 ? "spot" : "spots"} open)`;

  return (
    <div className="flex min-h-0 flex-col gap-1 p-3">
      {/* The title shares the buttons' row (28px line + 2px either side = the
          32px buttons), widening the popup if it needs to. If it's too long
          for that even at the popup's widest, the buttons go on a row above
          it (wrap-reverse). Longer still, it wraps; it's never cut short. */}
      <div className="flex shrink-0 flex-wrap-reverse gap-x-8">
        <h2 className="max-w-full min-w-0 px-1 py-0.5 text-h5 font-normal! text-balance wrap-break-word text-navy-900">
          {titleOf(draft)}
        </h2>
        <div className="ml-auto flex shrink-0 gap-1">
          <button
            ref={editButtonRef}
            type="button"
            onClick={onEdit}
            aria-label="Edit shift"
            title="Edit shift"
            className={iconButtonClassName}
          >
            <LuPen aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            disabled={deleting}
            aria-label={deleting ? "Deleting shift" : "Delete shift"}
            title="Delete shift"
            className={iconButtonClassName}
          >
            <LuTrash2 aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            onClick={onDuplicate}
            aria-label="Duplicate shift"
            title="Duplicate to the next day"
            className={iconButtonClassName}
          >
            <LuCopy aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            title="Close"
            className={iconButtonClassName}
          >
            <LuX aria-hidden className="size-4.5" />
          </button>
        </div>
      </div>

      {/* The title and buttons stay put; the rest scrolls if a long list of
          volunteers makes it taller than the popup can be. Only the title sets
          the popup's width, so this takes what it's given (contain). */}
      <div className="flex min-h-0 flex-col gap-1 overflow-y-auto wrap-break-word contain-inline-size">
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
            ) : (
              <>
                {assignments.active.length === 0 && (
                  <span className="text-sandstone-600">
                    No one assigned yet
                  </span>
                )}
                <ul
                  aria-label="Volunteers on this shift"
                  // Wraps onto as many rows as it needs
                  className="flex flex-wrap gap-1.5 pt-1"
                >
                  {assignments.active.map(({ volunteerId, name, status }) => (
                    <li key={volunteerId} className="flex max-w-full min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenVolunteers(volunteerId)}
                        // The whole name, as only the first is shown
                        title={`${name} (${STATUS_STYLES[status].label})`}
                        // A name too long for one row is cut short rather than
                        // overflowing.
                        className={`${pillClassName} pr-2.5 ${STATUS_STYLES[status].pill}`}
                      >
                        <span
                          aria-hidden
                          className={`${avatarClassName} text-[11px] leading-none text-sandstone-900 ${STATUS_STYLES[status].avatar}`}
                        >
                          {initialsOf(name)}
                        </span>
                        <span
                          aria-hidden
                          className="truncate text-sandstone-900"
                        >
                          {name.split(/\s+/)[0]}
                        </span>
                        <span className="sr-only">
                          {name} ({STATUS_STYLES[status].label})
                        </span>
                      </button>
                    </li>
                  ))}
                  {/* Just one, however many volunteers are missing */}
                  {openSpots > 0 && (
                    <li className="flex">
                      <button
                        type="button"
                        onClick={() => onOpenVolunteers(EMPTY_ROW)}
                        aria-label={addLabel}
                        title={addLabel}
                        className={`${pillClassName} border-dashed border-sandstone-500 bg-sandstone-200 pr-1.5 text-sandstone-700`}
                      >
                        <span
                          aria-hidden
                          className={`${avatarClassName} bg-sandstone-400`}
                        >
                          <BsPerson className="size-3.5" />
                        </span>
                        <BsPlus aria-hidden className="size-4" />
                      </button>
                    </li>
                  )}
                </ul>
              </>
            )}
          </Row>

          {draft.notes.trim() && (
            <Row icon={BsCardText} label="Notes">
              <p className="whitespace-pre-line">{draft.notes}</p>
            </Row>
          )}
        </dl>
      </div>
    </div>
  );
}
