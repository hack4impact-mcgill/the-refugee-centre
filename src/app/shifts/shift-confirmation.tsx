"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { BsBoxArrowUpRight, BsXCircleFill } from "react-icons/bs";
import Avatar from "@/components/avatar";
import { EmptySlotIcon, emptySlotClassName } from "@/components/empty-slot";
import { toast } from "@/components/toast";
import {
  initialsOf,
  volunteerCount,
  type UnsentShift,
} from "@/lib/assignments";
import type { SendOffers } from "@/lib/schemas/assignment";
import { EMPTY_ROW } from "./volunteer-assignments";

/** One volunteer's offer on one shift */
const offerKey = (shiftId: string, volunteerId: string) =>
  `${shiftId}:${volunteerId}`;

const dateFormat = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
});

/** "Tuesday, January 27 2026" */
function dayLabel(date: Date) {
  return `${dateFormat.format(date)} ${date.getFullYear()}`;
}

/** "9:15", "13:00" */
function timeLabel(date: Date) {
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** The shifts grouped by the day they start on, in order */
function byDay(shifts: UnsentShift[]) {
  const days = new Map<string, { label: string; shifts: UnsentShift[] }>();
  for (const shift of shifts) {
    const start = new Date(shift.start);
    const key = start.toDateString();
    const day = days.get(key) ?? { label: dayLabel(start), shifts: [] };
    day.shifts.push(shift);
    days.set(key, day);
  }
  return [...days.values()];
}

function RecipientChip({
  name,
  onOpen,
  onRemove,
  disabled,
}: {
  name: string;
  onOpen: () => void;
  onRemove: () => void;
  disabled: boolean;
}) {
  return (
    <li className="flex items-center rounded-3xl border border-yellow-500 bg-yellow-200 pr-2 text-yellow-900 transition-[filter] hover:brightness-95">
      <button
        type="button"
        onClick={onOpen}
        disabled={disabled}
        // The whole name, as only the first is shown
        title={name}
        aria-label={`Show ${name} on the shift`}
        className="flex cursor-pointer items-center gap-1.5 rounded-l-3xl py-1 pr-1.5 pl-1 disabled:cursor-not-allowed"
      >
        <Avatar className="bg-yellow-400">{initialsOf(name)}</Avatar>
        <span className="text-body2">{name.split(/\s+/)[0]}</span>
      </button>
      <button
        type="button"
        aria-label={`Don't email ${name}`}
        onClick={onRemove}
        disabled={disabled}
        className="flex cursor-pointer items-center rounded-full text-orange-500 transition-opacity hover:opacity-70 disabled:cursor-not-allowed"
      >
        <BsXCircleFill aria-hidden className="size-3.5" />
      </button>
    </li>
  );
}

/** A spot on the shift that nobody has been assigned */
function EmptySlotChip({
  onOpen,
  disabled,
}: {
  onOpen: () => void;
  disabled: boolean;
}) {
  return (
    <li className="flex">
      <button
        type="button"
        onClick={onOpen}
        disabled={disabled}
        title="Add a volunteer"
        aria-label="Add a volunteer"
        className={`flex cursor-pointer items-center gap-1.5 rounded-3xl border py-1 pr-2 pl-1 transition-[filter] hover:brightness-95 disabled:cursor-not-allowed ${emptySlotClassName}`}
      >
        <EmptySlotIcon />
      </button>
    </li>
  );
}

/**
 * The "Send emails" confirmation: lists the shifts in `range` (the dates the
 * calendar shows) that haven't ended, with volunteers still Assigned (their
 * offer email not sent) or open spots, and on confirming marks those
 * volunteers Pending. Volunteers can be left out of this send with their
 * chip's ×. Clicking a volunteer or open spot opens the shift there instead.
 * No email is sent yet.
 */
export default function ShiftConfirmation({
  range,
  onClose,
  onSent,
  onOpenShift,
}: {
  range: { start: Date; end: Date };
  onClose: () => void;
  /** After the offers were marked sent */
  onSent: () => void;
  /** Opens a shift's Volunteers tab, at this volunteer or EMPTY_ROW */
  onOpenShift: (shiftId: string, row: string) => void;
}) {
  const titleId = useId();
  // Null while loading
  const [shifts, setShifts] = useState<UnsentShift[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  // Offers left out of this send
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      start: range.start.toISOString(),
      end: range.end.toISOString(),
    });
    fetch(`/api/offers?${params}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(await response.text());
        setShifts(await response.json());
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error(err);
        setLoadError(true);
      });
    return () => controller.abort();
  }, [range]);

  // Escape closes, except while sending.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !sending) onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [sending, onClose]);

  // Full shifts whose volunteers were all left out drop from the list.
  const shown = useMemo(
    () =>
      (shifts ?? [])
        .map((shift) => ({
          ...shift,
          volunteers: shift.volunteers.filter(
            ({ id }) => !excluded.has(offerKey(shift.id, id)),
          ),
        }))
        .filter(({ volunteers, openSpots }) => volunteers.length || openSpots),
    [shifts, excluded],
  );
  const offers: SendOffers["offers"] = shown.flatMap((shift) =>
    shift.volunteers.map(({ id }) => ({ shiftId: shift.id, volunteerId: id })),
  );

  async function send() {
    if (sending || !offers.length) return;
    setSending(true);
    try {
      const response = await fetch("/api/offers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offers } satisfies SendOffers),
      });
      if (!response.ok) throw new Error(await response.text());
      const { sent }: { sent: number } = await response.json();
      toast.success("Shifts assigned", {
        description: `${volunteerCount(sent)} marked Pending`,
      });
      onSent();
      onClose();
    } catch (err) {
      console.error(err);
      toast.error("Couldn't assign shifts", { description: "Try again." });
      setSending(false);
    }
  }

  let body;
  if (loadError) {
    body = (
      <p className="text-body1 text-red-700">Couldn&apos;t load shifts.</p>
    );
  } else if (!shifts) {
    body = <p className="text-body1 text-sandstone-700">Loading…</p>;
  } else if (!shown.length) {
    body = (
      <p className="text-body1 text-sandstone-700">
        There are no assigned shifts to send.
      </p>
    );
  } else {
    body = (
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3 text-h6 text-black">
          <span className="w-100 shrink-0">Shift</span>
          <span>Recipients</span>
        </div>
        <div className="flex flex-col gap-2">
          {byDay(shown).map((day) => (
            <section key={day.label} className="flex flex-col gap-3">
              <h3 className="text-body1 font-black text-black">{day.label}</h3>
              <ul className="flex flex-col gap-2">
                {day.shifts.map((shift) => (
                  <li key={shift.id} className="flex items-start gap-3">
                    <p className="flex w-100 shrink-0 gap-2 text-body1 whitespace-nowrap text-black">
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
                    <ul
                      aria-label={`Recipients for ${shift.position}`}
                      className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
                    >
                      {shift.volunteers.map((volunteer) => (
                        <RecipientChip
                          key={volunteer.id}
                          name={volunteer.name}
                          disabled={sending}
                          onOpen={() => onOpenShift(shift.id, volunteer.id)}
                          onRemove={() =>
                            setExcluded((current) =>
                              new Set(current).add(
                                offerKey(shift.id, volunteer.id),
                              ),
                            )
                          }
                        />
                      ))}
                      {Array.from({ length: shift.openSpots }, (_, index) => (
                        <EmptySlotChip
                          key={`open-${index}`}
                          disabled={sending}
                          onOpen={() => onOpenShift(shift.id, EMPTY_ROW)}
                        />
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !sending) onClose();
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

        <div className="min-h-0 overflow-y-auto">{body}</div>

        <div className="flex items-center gap-2.5 pt-5">
          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            autoFocus
            className="flex cursor-pointer items-center rounded-lg border border-navy-900 px-2.5 py-2 text-body1 leading-5.5 text-navy-900 transition-colors hover:bg-sandstone-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={send}
            disabled={sending || !offers.length}
            aria-busy={sending || undefined}
            className="flex flex-1 cursor-pointer items-center justify-center gap-3 rounded-lg bg-navy-900 px-2.5 py-2 text-body1 leading-5.5 text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-wait"
          >
            {sending ? "Sending…" : `Email ${volunteerCount(offers.length)}`}
            <BsBoxArrowUpRight aria-hidden className="size-5.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
