"use client";

import { useId, useRef, useState } from "react";
import { LuCopy } from "react-icons/lu";
import { z } from "zod";
import Field from "@/components/field";
import { toast } from "@/components/toast";
import type { UnsentShift } from "@/lib/assignments";
import {
  fillOffer,
  OFFER_VARIABLES,
  type OfferTemplate,
  recipientList,
} from "@/lib/offer-email";
import { offerTemplateSchema } from "@/lib/schemas/offer-email";

type TemplateField = keyof OfferTemplate;

const inputClassName =
  "w-full rounded border border-sandstone-400 bg-white px-2 py-1.5 text-body2 text-navy-900 outline-none focus:border-navy-700 focus:ring-2 focus:ring-navy-300 aria-invalid:border-red-700";

export const smallButtonClassName =
  "flex cursor-pointer items-center gap-1.5 rounded border border-navy-900 px-2 py-1 text-body2 whitespace-nowrap text-navy-900 transition-colors hover:bg-sandstone-200 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";

async function copy(label: string, text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  } catch (err) {
    console.error(err);
    toast.error(`Couldn't copy the ${label.toLowerCase()}`);
  }
}

/** One part of the previewed email, with a button to copy it */
function PreviewPart({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex items-start gap-2 border-b border-sandstone-300 py-2 last:border-b-0">
      <dt className="w-16 shrink-0 text-body2 text-navy-700">{label}</dt>
      <dd className="min-w-0 flex-1 text-body2 wrap-break-word whitespace-pre-line text-navy-900">
        {text}
      </dd>
      <button
        type="button"
        onClick={() => copy(label, text)}
        aria-label={`Copy ${label.toLowerCase()}`}
        title={`Copy ${label.toLowerCase()}`}
        className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-navy-900 transition-colors hover:bg-sandstone-300"
      >
        <LuCopy aria-hidden className="size-3.5" />
      </button>
    </div>
  );
}

/** How the template reads for one shift */
function TemplatePreview({
  template,
  shift,
}: {
  template: OfferTemplate;
  shift: UnsentShift;
}) {
  const { subject, body } = fillOffer(template, shift);
  return (
    <section aria-label="Preview" className="flex flex-col gap-1">
      <h3 className="text-overline uppercase text-navy-700">
        Preview: {shift.position}
      </h3>
      <dl className="rounded border border-sandstone-300 bg-sandstone-100 px-3">
        {shift.volunteers.length > 0 && (
          <PreviewPart
            label="Bcc"
            text={recipientList(shift.volunteers.map(({ email }) => email))}
          />
        )}
        <PreviewPart label="Subject" text={subject} />
        <PreviewPart label="Message" text={body} />
      </dl>
    </section>
  );
}

/** The offer email's template beside a preview of it, in the "Send emails" dialog */
export default function TemplateEditor({
  template,
  savedTemplate,
  onChange,
  onSaved,
  previewShift,
}: {
  /** As edited for this send */
  template: OfferTemplate;
  /** The one every admin starts from */
  savedTemplate: OfferTemplate;
  onChange: (template: OfferTemplate) => void;
  onSaved: (template: OfferTemplate) => void;
  /** The shift to preview, if there is one */
  previewShift: UnsentShift | undefined;
}) {
  const id = useId();
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  // Where the variable buttons insert: the field last typed in
  const [lastField, setLastField] = useState<TemplateField>("body");
  const [saving, setSaving] = useState(false);

  const parsed = offerTemplateSchema.safeParse(template);
  const errors = parsed.success ? {} : z.flattenError(parsed.error).fieldErrors;
  const edited =
    template.subject !== savedTemplate.subject ||
    template.body !== savedTemplate.body;

  function insertVariable(name: string) {
    const field =
      lastField === "subject" ? subjectRef.current : bodyRef.current;
    if (!field) return;
    const text = `{{${name}}}`;
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    onChange({
      ...template,
      [lastField]: field.value.slice(0, start) + text + field.value.slice(end),
    });
    // Once React has put the new text in, carry on typing after the variable.
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(start + text.length, start + text.length);
    });
  }

  async function saveTemplate() {
    setSaving(true);
    try {
      const response = await fetch("/api/offers/template", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(template satisfies OfferTemplate),
      });
      if (!response.ok) throw new Error(await response.text());
      onSaved(await response.json());
      toast.success("Template saved", {
        description: "Everyone now starts from this template.",
      });
    } catch (err) {
      console.error(err);
      toast.error("Couldn't save the template", { description: "Try again." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={`grid gap-6 ${previewShift ? "lg:grid-cols-2" : ""}`}>
      <section aria-label="Template" className="flex flex-col gap-3">
        <Field label="Subject" htmlFor={`${id}-subject`}>
          <input
            ref={subjectRef}
            id={`${id}-subject`}
            type="text"
            autoComplete="off"
            value={template.subject}
            disabled={saving}
            onFocus={() => setLastField("subject")}
            onChange={(event) =>
              onChange({ ...template, subject: event.target.value })
            }
            aria-invalid={errors.subject ? true : undefined}
            aria-describedby={
              errors.subject ? `${id}-subject-error` : undefined
            }
            className={inputClassName}
          />
          {errors.subject && (
            <p id={`${id}-subject-error`} className="text-body2 text-red-700">
              {errors.subject[0]}
            </p>
          )}
        </Field>
        <Field label="Message" htmlFor={`${id}-body`}>
          <textarea
            ref={bodyRef}
            id={`${id}-body`}
            rows={14}
            value={template.body}
            disabled={saving}
            onFocus={() => setLastField("body")}
            onChange={(event) =>
              onChange({ ...template, body: event.target.value })
            }
            aria-invalid={errors.body ? true : undefined}
            aria-describedby={errors.body ? `${id}-body-error` : undefined}
            className={`resize-y ${inputClassName}`}
          />
          {errors.body && (
            <p id={`${id}-body-error`} className="text-body2 text-red-700">
              {errors.body[0]}
            </p>
          )}
        </Field>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-body2 text-navy-700">Insert</span>
          {OFFER_VARIABLES.map((name) => (
            <button
              key={name}
              type="button"
              disabled={saving}
              onClick={() => insertVariable(name)}
              className="cursor-pointer rounded border border-sandstone-400 bg-sandstone-200 px-1.5 py-0.5 text-body2 text-navy-900 transition-[filter] hover:brightness-95"
            >
              {`{{${name}}}`}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={saveTemplate}
            disabled={!edited || !parsed.success || saving}
            className={smallButtonClassName}
          >
            {saving ? "Saving…" : "Save as default"}
          </button>
          <button
            type="button"
            onClick={() => onChange(savedTemplate)}
            disabled={!edited || saving}
            className={smallButtonClassName}
          >
            Undo edits
          </button>
          <p className="text-body2 text-sandstone-700">
            {edited
              ? "Edits only apply to this send unless saved."
              : "Everyone starts from this template."}
          </p>
        </div>
      </section>

      {previewShift && (
        <TemplatePreview template={template} shift={previewShift} />
      )}
    </div>
  );
}
