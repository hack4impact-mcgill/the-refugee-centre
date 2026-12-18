"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { BsXCircleFill } from "react-icons/bs";
import { LuPen, LuRotateCcw, LuX } from "react-icons/lu";
import Avatar from "@/components/avatar";
import ConfirmDialog from "@/components/confirm-dialog";
import { EmptySlotIcon, emptySlotClassName } from "@/components/empty-slot";
import { toast } from "@/components/toast";
import {
  initialsOf,
  volunteerCount,
  type UnsentShift,
} from "@/lib/assignments";
import { DEFAULT_OFFER_TEMPLATE, type OfferTemplate } from "@/lib/offer-email";
import type { SendOffers } from "@/lib/schemas/assignment";
import OfferEmails from "./offer-emails";
import TemplateEditor, { smallButtonClassName } from "./template-editor";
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
export function timeLabel(date: Date) {
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** The shifts grouped by the day they start on, in order */
export function byDay<T extends { start: string }>(shifts: T[]) {
  const days = new Map<string, { label: string; shifts: T[] }>();
  for (const shift of shifts) {
    const start = new Date(shift.start);
    const key = start.toDateString();
    const day = days.get(key) ?? { label: dayLabel(start), shifts: [] };
    day.shifts.push(shift);
    days.set(key, day);
  }
  return [...days.values()];
}

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

/** A volunteer on a shift, as a chip: their name opens it, × removes them */
export function RecipientChip({
  name,
  onOpen,
  openLabel = `Show ${name} on the shift`,
  onRemove,
  removeLabel = `Don't email ${name}`,
}: {
  name: string;
  onOpen: () => void;
  openLabel?: string;
  onRemove: () => void;
  removeLabel?: string;
}) {
  return (
    <li className="flex items-center rounded-3xl border border-yellow-500 bg-yellow-200 pr-2 text-yellow-900 transition-[filter] hover:brightness-95">
      <button
        type="button"
        onClick={onOpen}
        // The whole name, as only the first is shown
        title={name}
        aria-label={openLabel}
        className="flex cursor-pointer items-center gap-1.5 rounded-l-3xl py-1 pr-1.5 pl-1"
      >
        <Avatar className="bg-yellow-400">{initialsOf(name)}</Avatar>
        <span className="text-body2">{name.split(/\s+/)[0]}</span>
      </button>
      <button
        type="button"
        aria-label={removeLabel}
        onClick={onRemove}
        className="flex cursor-pointer items-center rounded-full text-orange-500 transition-opacity hover:opacity-70"
      >
        <BsXCircleFill aria-hidden className="size-3.5" />
      </button>
    </li>
  );
}

/** A spot on the shift that nobody has been assigned, labelled `text` or not */
export function EmptySlotChip({
  onOpen,
  label = "Add a volunteer",
  text,
}: {
  onOpen: () => void;
  label?: string;
  text?: string;
}) {
  return (
    <li className="flex">
      <button
        type="button"
        onClick={onOpen}
        title={label}
        aria-label={label}
        className={`flex cursor-pointer items-center gap-1.5 rounded-3xl border py-1 pr-2 pl-1 transition-[filter] hover:brightness-95 ${emptySlotClassName}`}
      >
        <EmptySlotIcon />
        {text && <span className="text-body2">{text}</span>}
      </button>
    </li>
  );
}

/**
 * The "Send emails" dialog. First it lists the shifts in `range` (the dates
 * the calendar shows) that haven't ended, with volunteers still Assigned
 * (their offer email not sent) or open spots. Volunteers can be left out of
 * this send with their chip's ×. Clicking a volunteer or open spot opens the
 * shift there instead. The email template can be edited from here too. Then
 * `OfferEmails` opens one email per shift, and marking them as sent moves
 * their volunteers to Pending.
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
  const [step, setStep] = useState<"recipients" | "template" | "emails">(
    "recipients",
  );
  // The template every admin starts from, and the one edited for this send.
  // Both are null while loading.
  const [savedTemplate, setSavedTemplate] = useState<OfferTemplate | null>(
    null,
  );
  const [template, setTemplate] = useState<OfferTemplate | null>(null);
  // What Cancel on the template step goes back to
  const [templateBefore, setTemplateBefore] = useState<OfferTemplate | null>(
    null,
  );
  // Shifts whose email was opened but not marked as sent yet
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  // What to do once losing unsaved changes is confirmed, while asking
  const [leaving, setLeaving] = useState<{ proceed: () => void } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      start: range.start.toISOString(),
      end: range.end.toISOString(),
    });
    Promise.all([
      getJson<UnsentShift[]>(`/api/offers?${params}`, controller.signal),
      getJson<OfferTemplate>("/api/offers/template", controller.signal),
    ])
      .then(([loadedShifts, loadedTemplate]) => {
        setSavedTemplate(loadedTemplate);
        setTemplate(loadedTemplate);
        setShifts(loadedShifts);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error(err);
        setLoadError(true);
      });
    return () => controller.abort();
  }, [range]);

  const templateEdited =
    template?.subject !== savedTemplate?.subject ||
    template?.body !== savedTemplate?.body;

  /** Leaves the dialog with `proceed`, asking first if that loses something */
  const leave = useCallback(
    (proceed: () => void) => {
      if (sending) return;
      if (opened.size || templateEdited) setLeaving({ proceed });
      else proceed();
    },
    [sending, opened, templateEdited],
  );

  // Escape closes, or goes back from the template. The confirmation handles
  // its own.
  useEffect(() => {
    if (leaving) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (step === "template") setStep("recipients");
      else leave(onClose);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [leaving, leave, step, onClose]);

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
  // One email each
  const toEmail = shown.filter(({ volunteers }) => volunteers.length);

  /** Marks the opened emails as sent, then closes unless some are left */
  async function markSent() {
    const sentShifts = toEmail.filter(({ id }) => opened.has(id));
    if (sending || !sentShifts.length) return;
    const offers = sentShifts.flatMap((shift) =>
      shift.volunteers.map(({ id }) => ({
        shiftId: shift.id,
        volunteerId: id,
      })),
    );
    setSending(true);
    try {
      const response = await fetch("/api/offers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offers } satisfies SendOffers),
      });
      if (!response.ok) throw new Error(await response.text());
      const { sent }: { sent: number } = await response.json();
      toast.success("Emails marked as sent", {
        description: `${volunteerCount(sent)} marked Pending`,
      });
      onSent();
      if (sentShifts.length === toEmail.length) {
        onClose();
        return;
      }
      setShifts(
        (current) => current?.filter(({ id }) => !opened.has(id)) ?? null,
      );
      setOpened(new Set());
    } catch (err) {
      console.error(err);
      toast.error("Couldn't mark the emails as sent", {
        description: "Try again.",
      });
    }
    setSending(false);
  }

  function handleTemplateSaved(saved: OfferTemplate) {
    setSavedTemplate(saved);
    setTemplate(saved);
    setTemplateBefore(saved);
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
                          onOpen={() =>
                            leave(() => onOpenShift(shift.id, volunteer.id))
                          }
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
                          onOpen={() =>
                            leave(() => onOpenShift(shift.id, EMPTY_ROW))
                          }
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
        if (event.target === event.currentTarget) leave(onClose);
      }}
    >
      <div
        // Each step starts afresh, so its autoFocus applies
        key={step}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`flex max-h-full max-w-full flex-col gap-5 rounded-lg border border-sandstone-500 bg-white p-8 shadow-[0_4px_10px_0_rgba(0,0,0,0.1)] ${
          step === "recipients" ? "w-202.5" : "w-260"
        }`}
      >
        {step === "emails" && template && savedTemplate ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <h2 id={titleId} className="text-body1 text-black">
                Write and send one email per shift:
              </h2>
              <button
                type="button"
                onClick={() => leave(onClose)}
                disabled={sending}
                aria-label="Close"
                title="Close"
                className="flex size-8 cursor-pointer items-center justify-center rounded-full text-navy-900 transition-colors hover:bg-sandstone-300 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <LuX aria-hidden className="size-5" />
              </button>
            </div>
            <OfferEmails
              shifts={toEmail}
              template={template}
              savedTemplate={savedTemplate}
              onTemplateChange={setTemplate}
              onTemplateSaved={handleTemplateSaved}
              opened={opened}
              onOpenedChange={setOpened}
              onBack={() => setStep("recipients")}
              onMarkSent={markSent}
              sending={sending}
            />
          </>
        ) : step === "template" && template && savedTemplate ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <h2 id={titleId} className="text-body1 text-black">
                Edit the email template:
              </h2>
              {/* Only an edit, like typing: others keep the saved template
                  until this one is saved. */}
              <button
                type="button"
                onClick={() => setTemplate(DEFAULT_OFFER_TEMPLATE)}
                disabled={
                  template.subject === DEFAULT_OFFER_TEMPLATE.subject &&
                  template.body === DEFAULT_OFFER_TEMPLATE.body
                }
                className={smallButtonClassName}
              >
                <LuRotateCcw aria-hidden className="size-3.5" />
                Reset to original
              </button>
            </div>
            <div className="min-h-0 overflow-y-auto pr-1">
              <TemplateEditor
                template={template}
                savedTemplate={savedTemplate}
                onChange={setTemplate}
                onSaved={handleTemplateSaved}
                previewShift={toEmail[0] ?? shown[0]}
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setTemplate(templateBefore);
                  setStep("recipients");
                }}
                className="flex cursor-pointer items-center rounded-lg border border-navy-900 px-2.5 py-2 text-body1 leading-5.5 text-navy-900 transition-colors hover:bg-sandstone-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setStep("recipients")}
                autoFocus
                className="flex cursor-pointer items-center rounded-lg bg-navy-900 px-5 py-2 text-body1 leading-5.5 text-white transition-opacity hover:opacity-90"
              >
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <h2 id={titleId} className="text-body1 text-black">
                The following shift assignments will be made:
              </h2>
              <button
                type="button"
                onClick={() => {
                  setTemplateBefore(template);
                  setStep("template");
                }}
                disabled={!template}
                className={smallButtonClassName}
              >
                <LuPen aria-hidden className="size-3.5" />
                Edit template
              </button>
            </div>

            <div className="min-h-0 overflow-y-auto">{body}</div>

            <div className="flex items-center gap-2.5 pt-5">
              <button
                type="button"
                onClick={() => leave(onClose)}
                autoFocus
                className="flex cursor-pointer items-center rounded-lg border border-navy-900 px-2.5 py-2 text-body1 leading-5.5 text-navy-900 transition-colors hover:bg-sandstone-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setStep("emails")}
                disabled={!toEmail.length}
                className="flex flex-1 cursor-pointer items-center justify-center gap-3 rounded-lg bg-navy-900 px-2.5 py-2 text-body1 leading-5.5 text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Continue
              </button>
            </div>
          </>
        )}
      </div>

      <ConfirmDialog
        isOpen={leaving !== null}
        title="Close anyway?"
        message={
          opened.size
            ? "The emails you opened aren't marked as sent, so their volunteers will stay Assigned."
            : "Your changes to the template aren't saved."
        }
        confirmLabel="Close"
        cancelLabel="Keep open"
        onConfirm={() => {
          setLeaving(null);
          leaving?.proceed();
        }}
        onCancel={() => setLeaving(null)}
      />
    </div>
  );
}
