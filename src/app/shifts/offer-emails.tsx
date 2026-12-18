"use client";

import { useState } from "react";
import { BsBoxArrowUpRight } from "react-icons/bs";
import { volunteerCount, type UnsentShift } from "@/lib/assignments";
import {
  fillOffer,
  mailtoLink,
  MAX_MAILTO_LENGTH,
  type OfferTemplate,
} from "@/lib/offer-email";
import { offerTemplateSchema } from "@/lib/schemas/offer-email";
import { formatShiftWhen } from "@/lib/shift-history";
import TemplateEditor, { smallButtonClassName } from "./template-editor";

export const footerButtonClassName =
  "flex cursor-pointer items-center justify-center gap-3 rounded-lg border px-2.5 py-2 text-body1 leading-5.5 disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-wait";
export const primaryClassName =
  "border-navy-900 bg-navy-900 text-white transition-opacity hover:opacity-90";
export const secondaryClassName =
  "border-navy-900 text-navy-900 transition-colors hover:bg-sandstone-200";

/**
 * Opens an email in the default email app. A browser only opens one per
 * click, so there's no opening them all at once. It's in a new tab because
 * when that app is a website (e.g. Gmail), it would replace this page.
 */
function EmailLink({
  href,
  onOpen,
  disabled,
  className,
  children,
}: {
  href: string | undefined;
  onOpen: () => void;
  disabled: boolean;
  className: string;
  children: React.ReactNode;
}) {
  const content = (
    <>
      {children}
      <BsBoxArrowUpRight aria-hidden className="size-[1.2em]" />
    </>
  );
  if (disabled || !href) {
    return (
      <button type="button" disabled className={className}>
        {content}
      </button>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener"
      // Opening an email can point this link at the next one. React would do
      // that before the browser follows the link, opening the wrong email, so
      // wait until it has.
      onClick={() => setTimeout(onOpen)}
      className={className}
    >
      {content}
    </a>
  );
}

/**
 * The second step of the "Send emails" dialog: the template, how it reads for
 * one shift, and a button per shift to open its email. The app can't tell
 * whether an opened email was sent, so opening one only ticks it, and "Mark as
 * sent" is what moves the ticked shifts' volunteers to Pending.
 */
export default function OfferEmails({
  shifts,
  template,
  savedTemplate,
  onTemplateChange,
  onTemplateSaved,
  opened,
  onOpenedChange,
  onBack,
  onMarkSent,
  sending,
}: {
  /** Each with at least one volunteer to email */
  shifts: UnsentShift[];
  /** As edited for this send */
  template: OfferTemplate;
  /** The one every admin starts from */
  savedTemplate: OfferTemplate;
  onTemplateChange: (template: OfferTemplate) => void;
  onTemplateSaved: (template: OfferTemplate) => void;
  /** Ids of the shifts whose email was opened */
  opened: ReadonlySet<string>;
  onOpenedChange: (opened: ReadonlySet<string>) => void;
  onBack: () => void;
  onMarkSent: () => void;
  sending: boolean;
}) {
  const [previewId, setPreviewId] = useState<string | null>(null);
  const isValid = offerTemplateSchema.safeParse(template).success;
  const emails = shifts.map((shift) => {
    const recipients = shift.volunteers.map(({ email }) => email);
    return {
      shift,
      href: mailtoLink(recipients, fillOffer(template, shift)),
      when: formatShiftWhen({
        startTime: new Date(shift.start),
        endTime: new Date(shift.end),
        allDay: shift.allDay,
      }),
    };
  });
  const preview =
    emails.find(({ shift }) => shift.id === previewId) ?? emails[0];
  const next = emails.find(({ shift }) => !opened.has(shift.id));
  const openedVolunteers = shifts
    .filter((shift) => opened.has(shift.id))
    .reduce((total, shift) => total + shift.volunteers.length, 0);

  function setOpened(shiftId: string, isOpened: boolean) {
    const changed = new Set(opened);
    if (isOpened) changed.add(shiftId);
    else changed.delete(shiftId);
    onOpenedChange(changed);
  }

  function open(shiftId: string) {
    setPreviewId(shiftId);
    setOpened(shiftId, true);
  }

  return (
    <>
      <div className="flex min-h-0 flex-col gap-6 overflow-y-auto pr-1">
        <TemplateEditor
          template={template}
          savedTemplate={savedTemplate}
          onChange={onTemplateChange}
          onSaved={onTemplateSaved}
          previewShift={preview.shift}
        />
        {emails.some(({ href }) => href.length > MAX_MAILTO_LENGTH) && (
          <p className="text-body2 text-orange-800">
            Some email apps cut off emails this long. Check each one before
            sending, or copy the text from the preview.
          </p>
        )}

        <section className="flex flex-col gap-2">
          <h3 className="text-h6 text-black">Emails</h3>
          <ul className="flex flex-col">
            {emails.map(({ shift, href, when }) => {
              const isOpened = opened.has(shift.id);
              const isPreviewed = shift.id === preview.shift.id;
              return (
                <li
                  key={shift.id}
                  className={`flex items-center gap-3 border-b border-sandstone-300 px-2 py-1.5 last:border-b-0 ${
                    isPreviewed ? "bg-sandstone-200" : ""
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isOpened}
                    disabled={sending}
                    onChange={(event) =>
                      setOpened(shift.id, event.target.checked)
                    }
                    aria-label={`Sent the email for ${shift.position}, ${when}`}
                    title="Untick if you didn't send it"
                    className="size-4 shrink-0 cursor-pointer accent-navy-800"
                  />
                  <button
                    type="button"
                    onClick={() => setPreviewId(shift.id)}
                    aria-pressed={isPreviewed}
                    title="Preview this email"
                    className="flex min-w-0 flex-1 cursor-pointer flex-col items-start text-left"
                  >
                    <span className="max-w-full truncate text-body1 text-black">
                      {shift.position}
                    </span>
                    <span className="max-w-full truncate text-body2 text-sandstone-700">
                      {when} ·{" "}
                      {shift.volunteers.map(({ name }) => name).join(", ")}
                    </span>
                  </button>
                  <EmailLink
                    href={href}
                    onOpen={() => open(shift.id)}
                    disabled={!isValid || sending}
                    className={smallButtonClassName}
                  >
                    {isOpened ? "Open again" : "Open email"}
                  </EmailLink>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <div className="flex flex-col gap-2 pt-2">
        <p className="text-body2 text-sandstone-700">
          Opening an email ticks it. Once you&apos;ve sent the ticked emails
          from your email app, mark them as sent.
        </p>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            // Going back could change who an opened email was for.
            disabled={sending || opened.size > 0}
            title={
              opened.size > 0
                ? "Mark the ticked emails as sent, or untick them, to go back"
                : undefined
            }
            autoFocus
            className={`${footerButtonClassName} ${secondaryClassName}`}
          >
            Back
          </button>
          <EmailLink
            href={next?.href}
            onOpen={() => next && open(next.shift.id)}
            disabled={!next || !isValid || sending}
            className={`flex-1 ${footerButtonClassName} ${next ? primaryClassName : secondaryClassName}`}
          >
            {next
              ? `Open next email (${opened.size + 1} of ${emails.length})`
              : "All emails opened"}
          </EmailLink>
          <button
            type="button"
            onClick={onMarkSent}
            disabled={sending || !opened.size}
            aria-busy={sending || undefined}
            className={`flex-1 ${footerButtonClassName} ${next ? secondaryClassName : primaryClassName}`}
          >
            {sending
              ? "Marking…"
              : opened.size
                ? `Mark ${volunteerCount(openedVolunteers)} as sent`
                : "Mark as sent"}
          </button>
        </div>
      </div>
    </>
  );
}
