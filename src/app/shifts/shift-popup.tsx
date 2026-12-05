"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
} from "react";
import { flushSync } from "react-dom";
import Image from "next/image";
import {
  BsArrowRepeat,
  BsCalendarEvent,
  BsClock,
  BsGeoAlt,
} from "react-icons/bs";
import Field, { fieldClassName } from "@/components/field";
import MultiSelect from "@/components/multi-select";
import NumberStepper from "@/components/number-stepper";
import { toast } from "@/components/toast";
import { Language, ShiftLocation } from "@/generated/prisma/enums";
import { volunteerCount, type VolunteerOption } from "@/lib/assignments";
import {
  MAX_NOTES_LENGTH,
  MAX_VOLUNTEERS_NEEDED,
  TRC_ADDRESS,
  type SeriesScope,
} from "@/lib/schemas/shift";
import type { PositionOption } from "@/lib/schemas/position";
import {
  editScopes,
  formatDateLine,
  formatTimeLine,
  shiftEventClass,
  type ShiftDraft,
} from "@/lib/shifts";
import PositionCombobox from "./position-combobox";
import RepeatPicker from "./repeat-picker";
import SeriesScopeChoice from "./series-scope-choice";
import ShiftSummary from "./shift-summary";
import { useShiftAssignments } from "./use-shift-assignments";
import VolunteerAssignments from "./volunteer-assignments";

const POPUP_GAP = 8;

/** Deleting can always apply to any of a series' shifts */
const ALL_SCOPES: SeriesScope[] = ["this", "following", "all"];

const LANGUAGE_OPTIONS = Object.values(Language)
  .sort((a, b) => a.localeCompare(b))
  .map((language) => ({ value: language, label: language }));

/** Keeps a popup coordinate at least POPUP_GAP inside the viewport. */
function clampToViewport(value: number, max: number) {
  return Math.min(
    Math.max(POPUP_GAP, value),
    Math.max(POPUP_GAP, max - POPUP_GAP),
  );
}

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * A still copy of the popup as it looks now, to animate out of the way while
 * the popup itself changes or goes. It's inert and hidden from assistive tech,
 * and drops its ids so they stay unique; it isn't on the page until appended.
 */
function copyOf(popup: HTMLElement) {
  const ghost = popup.cloneNode(true) as HTMLElement;
  // A copy carries attributes, not what was typed or ticked since
  const fields = popup.querySelectorAll("input, textarea");
  ghost.querySelectorAll("input, textarea").forEach((field, i) => {
    const original = fields[i] as HTMLInputElement;
    (field as HTMLInputElement).value = original.value;
    (field as HTMLInputElement).checked = original.checked;
  });
  ghost.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  // Not to replay the popup's appearing
  ghost.classList.remove("shift-popup-enter");
  // Nor how far its panels are scrolled, which only takes once on the page
  const scrolled = [...popup.querySelectorAll("*")].flatMap((el, i) =>
    el.scrollTop > 0 ? [[i, el.scrollTop] as const] : [],
  );
  return {
    ghost,
    /** Puts the copy on the page with `insert`, scrolled as the popup was */
    show(insert: (ghost: HTMLElement) => void) {
      insert(ghost);
      const copies = ghost.querySelectorAll("*");
      for (const [i, top] of scrolled) copies[i].scrollTop = top;
    },
  };
}

type PopupCopy = ReturnType<typeof copyOf>;

/** The popup's top and height as laid out, without any animation's effects */
function layoutBox(popup: HTMLElement) {
  return {
    top: parseFloat(getComputedStyle(popup).top),
    height: popup.offsetHeight,
  };
}

/**
 * Growing or shrinking keeps the popup where it is, so the button just
 * clicked stays under the pointer, and only moves it up as far as it needs to
 * stay on screen.
 */
function keepOnScreen(
  popup: HTMLElement,
  setPosition: Dispatch<SetStateAction<CSSProperties>>,
) {
  const { top, height } = layoutBox(popup);
  const fitted = clampToViewport(top, window.innerHeight - height);
  if (fitted !== top) {
    setPosition((current) => ({ ...current, top: fitted }));
  }
}

/** How long (ms) the popup takes to morph to a new size */
const MORPH_MS = 220;

/** A clip-path for the popup, cutting `cut` px off its bottom */
const clipBottom = (cut: number) => `inset(0 0 ${cut}px 0 round 8px)`;

/**
 * Switching view (Edit, the tabs, the scope choice) changes the popup's
 * height, and may move it. Rather than
 * jump, its frame moves and grows or shrinks from where it was (`before`) to
 * where it is now, while the old view (a copy) and the new one cross-fade.
 * Clipped rather than scaled, so nothing is ever squashed:
 * - Growing, the popup's bottom is cut off at first and uncovered, while the
 *   copy fades out over it.
 * - Shrinking, the copy lies underneath and its bottom is cut away down to
 *   the new size, while the popup fades in over it.
 *
 * Returns a function that ends it at once.
 */
function morph(
  popup: HTMLElement,
  before: { top: number; height: number; copy: PopupCopy },
) {
  const after = layoutBox(popup);
  const motion = { duration: MORPH_MS, easing: "cubic-bezier(0.2, 0, 0, 1)" };
  const fade = { duration: MORPH_MS * 0.6, easing: "ease-out" };
  const { ghost } = before.copy;
  let animations: Animation[];

  if (after.height >= before.height) {
    before.copy.show((ghost) => popup.after(ghost));
    animations = [
      popup.animate(
        [
          {
            translate: `0 ${before.top - after.top}px`,
            clipPath: clipBottom(after.height - before.height),
          },
          { translate: "0 0", clipPath: clipBottom(0) },
        ],
        motion,
      ),
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
        ...fade,
        fill: "forwards",
      }),
    ];
  } else {
    before.copy.show((ghost) => popup.before(ghost));
    animations = [
      popup.animate(
        [{ translate: `0 ${before.top - after.top}px` }, { translate: "0 0" }],
        motion,
      ),
      popup.animate([{ opacity: 0 }, { opacity: 1 }], fade),
      ghost.animate(
        [
          { translate: "0 0", clipPath: clipBottom(0) },
          {
            translate: `0 ${after.top - before.top}px`,
            clipPath: clipBottom(before.height - after.height),
          },
        ],
        { ...motion, fill: "forwards" },
      ),
    ];
  }

  function end() {
    clearTimeout(timeout);
    for (const animation of animations) animation.cancel();
    ghost.remove();
  }
  // (Rejected when cut short, which is ended already)
  Promise.all(animations.map(({ finished }) => finished)).then(end, () => {});
  // In case the animations never end (e.g. the tab is hidden)
  const timeout = setTimeout(end, 1000);
  return end;
}

/**
 * React removes a closed popup at once, so to animate it out, a copy of it is
 * left in its place, playing the appearing animation backwards
 * (.shift-popup-exit in calendar-palette.css), then removed.
 *
 * It's taken while the popup is still on the page, but only shown once React
 * has actually removed the popup: in development, Strict Mode runs the
 * unmount cleanup once on a popup that stays.
 */
function animateOut(popup: HTMLElement) {
  if (reducedMotion()) return;

  const copy = copyOf(popup);
  const { ghost } = copy;
  ghost.classList.add("shift-popup-exit");

  queueMicrotask(() => {
    if (popup.isConnected) return;
    copy.show((ghost) => document.body.append(ghost));
    ghost.addEventListener("animationend", (event) => {
      if (event.target === ghost) ghost.remove();
    });
    // In case the animation never ends (e.g. the tab is hidden)
    setTimeout(() => ghost.remove(), 1000);
  });
}

const TABS = [
  { id: "info", label: "Shift information" },
  { id: "volunteers", label: "Volunteers" },
] as const;

type Tab = (typeof TABS)[number]["id"];

type ShiftPopupProps = {
  draft: ShiftDraft;
  /** Every position, alphabetically, for the position picker */
  positions: PositionOption[];
  /** Every volunteer, alphabetically, for assigning */
  volunteers: VolunteerOption[];
  pending: "save" | "delete" | null;
  onChange: (patch: Partial<ShiftDraft>) => void;
  /**
   * After volunteers are assigned or removed, with the shift's preferred
   * number as saved (assigning past it raises it)
   */
  onAssignmentsSaved: (volunteersNeeded: number) => void;
  /** `scope` is which shifts of its series the edit applies to */
  onSave: (scope: SeriesScope) => void;
  onDelete: (scope: SeriesScope) => void;
  /** Closes the popup, throwing away any unsaved changes */
  onDiscard: () => void;
  /** Opens an unsaved copy of the shift on the next day, to edit and create */
  onDuplicate: () => void;
  /** Whenever the popup switches between the summary and the form */
  onEditingChange: (editing: boolean) => void;
  /**
   * While true (e.g. a confirmation dialog is open over the popup), Escape and
   * outside clicks don't discard the draft, so they reach the dialog instead.
   */
  suspended?: boolean;
};

export default function ShiftPopup({
  draft,
  positions,
  volunteers,
  pending,
  onChange,
  onAssignmentsSaved,
  onSave,
  onDelete,
  onDiscard,
  onDuplicate,
  onEditingChange,
  suspended = false,
}: ShiftPopupProps) {
  const popupRef = useRef<HTMLDivElement>(null);
  // The position picker, which is also the popup's title
  const titleRef = useRef<HTMLInputElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  // Hidden for the first paint: the popup has to be measured before it can be
  // placed next to the shift without running off screen.
  const [position, setPosition] = useState<CSSProperties>({
    top: 0,
    left: 0,
    visibility: "hidden",
  });

  const [tab, setTab] = useState<Tab>("info");
  // For a shift in a series, saving or deleting first asks which shifts of
  // the series it applies to.
  const [confirming, setConfirming] = useState<"save" | "delete" | null>(null);

  // A saved shift opens as a read-only summary until Edit is clicked. A new
  // one, or one just dragged or resized (it has unsaved changes), opens
  // straight into the form.
  const [editRequested, setEditRequested] = useState(draft.isNew);
  const editing = editRequested || draft.revert !== null;

  // Ends the popup's morph to a new size, if it's still going
  const endMorph = useRef<(() => void) | null>(null);

  /**
   * Makes a change (`change` sets the state for it) that may resize the
   * popup, and morphs the popup from how it looks now to how the change
   * leaves it.
   */
  function resizing(change: () => void) {
    const popup = popupRef.current;
    if (popup && !reducedMotion()) {
      endMorph.current?.();
      const before = { ...layoutBox(popup), copy: copyOf(popup) };
      // By the next frame React has rendered the change, and the popup is
      // re-placed if it switched view, but nothing is painted yet.
      const frame = requestAnimationFrame(() => {
        // The ResizeObserver would move it up to stay on screen too, but
        // only after this frame is painted.
        flushSync(() => keepOnScreen(popup, setPosition));
        endMorph.current = morph(popup, before);
      });
      endMorph.current = () => cancelAnimationFrame(frame);
    }
    change();
  }

  // The shift on the calendar only gets its moving outline while editing.
  // Before paint, so a shift opened on its summary never flashes it.
  useLayoutEffect(() => {
    onEditingChange(editing);
  }, [editing, onEditingChange]);

  const { id, start, end, isNew } = draft;
  const inSeries = !draft.isNew && draft.recurrence !== null;

  const assignments = useShiftAssignments({
    shiftId: id,
    isNew: draft.isNew,
    onSaved: onAssignmentsSaved,
  });
  const assigned = assignments.active.length;
  // The Volunteers tab's main button assigns once volunteers placed in rows
  // are selected, and saves the shift otherwise.
  const assigning =
    tab === "volunteers" && assignments.selectedPlaced.length > 0;

  // Adds or removes rows, which animate themselves (volunteer-assignments.tsx)
  function changeVolunteersNeeded(volunteersNeeded: number) {
    assignments.fitTo(volunteersNeeded);
    onChange({ volunteersNeeded });
  }

  function explainVolunteersNeededMin() {
    toast.error(
      `${volunteerCount(assigned)} ${assigned === 1 ? "is" : "are"} assigned`,
      {
        // One toast however often − is pressed
        id: "volunteers-needed-min",
        description: "Remove a volunteer to lower this number.",
      },
    );
  }

  function save() {
    if (inSeries) resizing(() => setConfirming("save"));
    else onSave("this");
  }

  function remove() {
    if (inSeries) resizing(() => setConfirming("delete"));
    else onDelete("this");
  }

  // Re-measures whenever the shift moves (a drag hands us new start/end
  // dates) or the popup changes size by switching view (another tab, the
  // scope choice). Typing in the fields keeps the same ones.
  useLayoutEffect(() => {
    const popup = popupRef.current;
    if (!popup) return;

    function place(popup: HTMLDivElement) {
      // Measure the shift on the calendar so the popup sits beside it rather
      // than on top of it. It is drawn by now in both cases: a new shift
      // renders from the draft, an edited one has already moved. Centre on
      // screen if not.
      const anchor =
        document
          .querySelector(`.${shiftEventClass(id)}`)
          ?.getBoundingClientRect() ??
        new DOMRect(window.innerWidth / 2, window.innerHeight / 2);

      // Its layout size: the bounding rect would be shrunk by the scale it
      // grows from as it appears.
      const width = popup.offsetWidth;
      const height = popup.offsetHeight;

      // Prefer the right of the shift, flip to the left when it doesn't fit.
      let left = anchor.right + POPUP_GAP;
      const flipped = left + width > window.innerWidth - POPUP_GAP;
      if (flipped) left = anchor.left - width - POPUP_GAP;

      const anchorMiddle = anchor.top + anchor.height / 2;
      const top = clampToViewport(
        anchorMiddle - height / 2,
        window.innerHeight - height,
      );

      setPosition({
        left: clampToViewport(left, window.innerWidth - width),
        top,
        // The popup grows out of the shift as it appears: from its edge
        // facing the shift, level with the shift's middle, and slides away
        // from it (.shift-popup-enter in calendar-palette.css).
        transformOrigin: `${flipped ? "right" : "left"} ${anchorMiddle - top}px`,
        "--popup-enter-x": `${flipped ? 8 : -8}px`,
      } as CSSProperties);
    }

    place(popup);

    // Growing or shrinking otherwise (rows of volunteers added). Applied
    // before the frame is painted, so a popup growing row by row past the
    // bottom of the screen rises smoothly with it rather than a frame late.
    const observer = new ResizeObserver(() =>
      flushSync(() => keepOnScreen(popup, setPosition)),
    );
    observer.observe(popup);
    return () => observer.disconnect();
  }, [id, start, end, tab, confirming, editing]);

  // Closing (by any means, including switching to another shift, which
  // remounts the popup) animates it out. A layout effect, so its cleanup runs
  // while the popup is still on the page to be copied.
  useLayoutEffect(() => {
    const popup = popupRef.current;
    return () => {
      endMorph.current?.();
      if (popup) animateOut(popup);
    };
  }, []);

  // FullCalendar's drag cleanup blurs the page right after the drop, so wait a
  // frame before taking focus, otherwise the title field loses it again.
  // schedule.tsx remounts the popup for each shift, so this only reruns when
  // switching from the summary to the form.
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      (editing ? titleRef : editButtonRef).current?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [editing]);

  // Escape or a click anywhere else closes the popup (discarding any edits),
  // like Google Calendar.
  useEffect(() => {
    if (suspended) return;
    function handleKeyDown(event: KeyboardEvent) {
      // Already handled by a field, e.g. closing the position picker's list
      if (event.defaultPrevented) return;
      if (event.key === "Escape") onDiscard();
    }
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Element;
      if (popupRef.current?.contains(target)) return;
      // A new shift can be moved and resized on the calendar before it's
      // created, so pressing on it isn't a click outside.
      if (isNew && target.closest(`.${shiftEventClass(id)}`)) return;
      onDiscard();
    }

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [onDiscard, suspended, isNew, id]);

  const cardClassName =
    "flex min-h-0 flex-col rounded-lg border border-sandstone-400 bg-white shadow-[-4px_4px_10px_0_rgba(0,0,0,0.05)]";

  return (
    <div
      ref={popupRef}
      role="dialog"
      aria-modal="false"
      aria-label={
        draft.isNew ? "New shift" : editing ? "Edit shift" : "Shift details"
      }
      style={position}
      className="shift-popup-enter fixed z-50 flex max-h-[calc(100vh-2rem)] w-100 flex-col"
    >
      {confirming ? (
        <div className={cardClassName}>
          <SeriesScopeChoice
            title={
              confirming === "save"
                ? "Edit recurring shift"
                : "Delete recurring shift"
            }
            confirmLabel={confirming === "save" ? "Save" : "Delete"}
            pendingLabel={confirming === "save" ? "Saving…" : "Deleting…"}
            {...(confirming === "save"
              ? editScopes(draft)
              : { allowed: ALL_SCOPES, note: null })}
            pending={pending !== null}
            onConfirm={confirming === "save" ? onSave : onDelete}
            onCancel={() => resizing(() => setConfirming(null))}
          />
        </div>
      ) : !editing ? (
        <div className={cardClassName}>
          <ShiftSummary
            draft={draft}
            assignments={assignments}
            deleting={pending === "delete"}
            editButtonRef={editButtonRef}
            onEdit={() => resizing(() => setEditRequested(true))}
            onDelete={remove}
            onDuplicate={onDuplicate}
            onClose={onDiscard}
          />
        </div>
      ) : (
        <>
          <div role="tablist" aria-label="Shift details" className="flex">
            {TABS.map((option) => {
              const isActive = tab === option.id;
              return (
                <button
                  key={option.id}
                  id={`shift-tab-${option.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`shift-panel-${option.id}`}
                  onClick={() => {
                    if (!isActive) resizing(() => setTab(option.id));
                  }}
                  className={`-mb-px cursor-pointer rounded-t-lg border border-sandstone-400 px-2.5 py-1.5 text-body2 font-bold transition-colors not-first:-ml-px ${
                    isActive
                      ? "relative z-10 border-b-white bg-white text-navy-900"
                      : "bg-sandstone-200 text-navy-800 hover:bg-sandstone-300"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <form
            className={`${cardClassName} rounded-tl-none`}
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            {tab === "info" ? (
              <div
                id="shift-panel-info"
                role="tabpanel"
                aria-labelledby="shift-tab-info"
                className="flex min-h-0 flex-1 flex-col"
              >
                {/* The position doubles as the popup's heading: it reads as
                    a title and is picked in place, underlined by the rule
                    from the design. */}
                <PositionCombobox
                  inputRef={titleRef}
                  positions={positions}
                  value={draft.position}
                  onChange={(position) => onChange({ position })}
                />

                <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-3">
                  <dl className="flex flex-col gap-2 text-body2">
                    <div className="flex items-center gap-3">
                      <dt>
                        <BsCalendarEvent
                          aria-label="Date"
                          className="size-4 shrink-0 text-sandstone-600"
                        />
                      </dt>
                      <dd>{formatDateLine(draft)}</dd>
                    </div>
                    <div className="flex items-center gap-3">
                      <dt>
                        <BsClock
                          aria-label="Time"
                          className="size-4 shrink-0 text-sandstone-600"
                        />
                      </dt>
                      <dd>{formatTimeLine(draft)}</dd>
                    </div>
                    <div className="flex items-center gap-3">
                      <dt>
                        <BsArrowRepeat
                          aria-label="Repeats"
                          className="size-4 shrink-0 text-sandstone-600"
                        />
                      </dt>
                      <dd>
                        <RepeatPicker draft={draft} onChange={onChange} />
                      </dd>
                    </div>
                  </dl>

                  <Field label="Location">
                    <div
                      role="group"
                      aria-label="Location"
                      className="flex overflow-clip rounded border border-sandstone-400"
                    >
                      {Object.values(ShiftLocation).map((location) => {
                        const isActive = draft.location === location;
                        return (
                          <button
                            key={location}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => onChange({ location })}
                            className={`flex-1 cursor-pointer px-2.5 py-2 text-caption leading-none transition-colors not-last:border-r not-last:border-sandstone-400 ${
                              isActive
                                ? "bg-sandstone-800 text-white"
                                : "bg-white text-sandstone-900 hover:bg-sandstone-200"
                            }`}
                          >
                            {location}
                          </button>
                        );
                      })}
                    </div>
                  </Field>

                  {draft.location === ShiftLocation.Remote ? (
                    // TODO: create a Google Meet link for the shift. Visual only for now.
                    <button
                      type="button"
                      className={`${fieldClassName} cursor-pointer justify-start! text-left text-body1 text-navy-900 transition-colors hover:bg-sandstone-200`}
                    >
                      <Image
                        src="/google-meet.svg"
                        alt=""
                        width={88}
                        height={72}
                        className="h-auto w-4 shrink-0"
                      />
                      Add Google Meet video conferencing
                    </button>
                  ) : (
                    <div
                      className={`${fieldClassName} ${
                        draft.location === ShiftLocation.TRC
                          ? "bg-sandstone-200!"
                          : ""
                      }`}
                    >
                      <BsGeoAlt
                        aria-hidden
                        className="size-4 shrink-0 text-sandstone-600"
                      />
                      {draft.location === ShiftLocation.TRC ? (
                        // Fixed, so plain text rather than a read-only input. A
                        // size down from the inputs keeps it on one line in the
                        // popup.
                        <p
                          aria-label="Address"
                          title="TRC shifts are always at this address"
                          className="min-w-0 flex-1 truncate text-body2 text-sandstone-700"
                        >
                          {TRC_ADDRESS}
                        </p>
                      ) : (
                        <>
                          <label className="sr-only" htmlFor="shift-address">
                            Address
                          </label>
                          <input
                            id="shift-address"
                            value={draft.address}
                            onChange={(event) =>
                              onChange({ address: event.target.value })
                            }
                            placeholder="Enter address"
                            className="min-w-0 flex-1 text-body1 outline-none placeholder:text-sandstone-500"
                          />
                        </>
                      )}
                    </div>
                  )}

                  <Field label="Notes" htmlFor="shift-notes">
                    <textarea
                      id="shift-notes"
                      value={draft.notes}
                      onChange={(event) =>
                        onChange({ notes: event.target.value })
                      }
                      rows={2}
                      maxLength={MAX_NOTES_LENGTH}
                      className={`${fieldClassName} h-19 shrink-0 resize-none text-body1 text-navy-900 outline-none focus:border-navy-700`}
                    />
                  </Field>
                </div>
              </div>
            ) : (
              <div
                id="shift-panel-volunteers"
                role="tabpanel"
                aria-labelledby="shift-tab-volunteers"
                className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3"
              >
                <Field
                  label="Required languages"
                  htmlFor="shift-required-languages"
                >
                  <MultiSelect
                    id="shift-required-languages"
                    label="Required languages"
                    placeholder="Add a language"
                    options={LANGUAGE_OPTIONS}
                    values={draft.requiredLanguages}
                    onChange={(requiredLanguages) =>
                      onChange({ requiredLanguages })
                    }
                  />
                </Field>

                <Field
                  label="Preferred languages"
                  htmlFor="shift-preferred-languages"
                >
                  <MultiSelect
                    id="shift-preferred-languages"
                    label="Preferred languages"
                    placeholder="Add a language"
                    options={LANGUAGE_OPTIONS}
                    values={draft.preferredLanguages}
                    onChange={(preferredLanguages) =>
                      onChange({ preferredLanguages })
                    }
                  />
                </Field>

                <Field
                  label="Preferred number of volunteers"
                  htmlFor="shift-volunteers-needed"
                >
                  {/* Can't go below the volunteers already on the shift */}
                  <NumberStepper
                    id="shift-volunteers-needed"
                    label="volunteer"
                    value={draft.volunteersNeeded}
                    min={Math.max(1, assigned)}
                    max={MAX_VOLUNTEERS_NEEDED}
                    onChange={changeVolunteersNeeded}
                    onBelowMin={
                      assigned > 0 ? explainVolunteersNeededMin : undefined
                    }
                  />
                </Field>

                <VolunteerAssignments
                  draft={draft}
                  volunteers={volunteers}
                  state={assignments}
                />
              </div>
            )}

            <div className="flex items-center gap-2.5 p-3">
              {assigning ? (
                <button
                  type="button"
                  onClick={assignments.assign}
                  disabled={assignments.pending !== null}
                  className="h-9.5 flex-1 cursor-pointer rounded-lg bg-navy-900 px-3 py-2 text-body1 leading-5.5 text-white transition-colors hover:bg-navy-800 disabled:cursor-wait disabled:opacity-70"
                >
                  {assignments.pending === "assign"
                    ? "Assigning…"
                    : `Assign ${volunteerCount(assignments.selectedPlaced.length)}`}
                </button>
              ) : (
                /* Disabled until the shift has a position, as in the design */
                <button
                  type="submit"
                  disabled={!draft.position || pending !== null}
                  className={`h-9.5 flex-1 rounded-lg px-3 py-2 text-body1 leading-5.5 transition-colors ${
                    !draft.position
                      ? "cursor-not-allowed bg-navy-400 text-navy-900"
                      : pending !== null
                        ? "cursor-wait bg-navy-900 text-white opacity-70"
                        : "cursor-pointer bg-navy-900 text-white hover:bg-navy-800"
                  }`}
                >
                  {pending === "save"
                    ? "Saving…"
                    : draft.isNew
                      ? "Create shift"
                      : "Save shift"}
                </button>
              )}
              <button
                type="button"
                onClick={onDiscard}
                className="h-9.5 cursor-pointer rounded-lg border border-navy-900 px-3 py-2 text-body1 leading-5.5 text-navy-900 transition-colors hover:bg-sandstone-300"
              >
                Cancel
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
