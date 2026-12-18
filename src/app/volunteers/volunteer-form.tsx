"use client";

import {
  startTransition,
  useActionState,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BsSaveFill } from "react-icons/bs";
import { Language } from "@/generated/prisma/enums";
import { toast } from "@/components/toast";
import MultiSelect from "@/components/multi-select";
import PhoneInput from "@/components/phone-input";
import type { VolunteerRecord } from "@/lib/schemas/volunteer";
import {
  createVolunteer,
  updateVolunteer,
  type VolunteerFormState,
} from "./actions";
import AvailabilityEditor, {
  fromAvailabilityWindows,
  toAvailabilityWindows,
} from "./availability-editor";

const initialState: VolunteerFormState = {
  status: "idle",
  message: "",
  fieldErrors: {},
};

const LANGUAGE_OPTIONS = Object.values(Language)
  .sort((a, b) => a.localeCompare(b))
  .map((language) => ({ value: language, label: language }));

const saveButtonClassName =
  "flex h-9.5 shrink-0 cursor-pointer items-center gap-3 rounded-lg bg-navy-900 px-2.5 py-2 text-body1 text-white transition-colors hover:bg-navy-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-700 disabled:cursor-wait disabled:opacity-70";

/** Leaves without saving */
const cancelLinkClassName =
  "flex h-9.5 shrink-0 items-center rounded-lg border border-navy-900 px-2.5 py-2 text-body1 text-navy-900 transition-colors hover:bg-navy-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-700";

const inputClassName =
  "w-full max-w-90 rounded border border-sandstone-400 bg-white px-2 py-1.5 text-body2 text-navy-900 outline-none placeholder:text-sandstone-500 focus:border-navy-700 focus:ring-2 focus:ring-navy-300 aria-invalid:border-red-700";

function FormField({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-body2 text-navy-900">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-body2 text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function TextField({
  id,
  label,
  error,
  ...props
}: ComponentProps<"input"> & { id: string; label: string; error?: string }) {
  return (
    <FormField id={id} label={label} error={error}>
      <input
        id={id}
        name={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={inputClassName}
        {...props}
      />
    </FormField>
  );
}

function YesNoField({
  id,
  label,
  defaultValue,
  error,
}: {
  id: string;
  label: string;
  defaultValue: boolean | null;
  error?: string;
}) {
  return (
    <FormField id={id} label={label} error={error}>
      <select
        id={id}
        name={id}
        defaultValue={defaultValue === null ? "" : String(defaultValue)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={inputClassName}
      >
        <option value="">Not specified</option>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
    </FormField>
  );
}

/**
 * The add-volunteer form, or with `volunteer`, the edit form for that
 * volunteer, filled in with their current details.
 */
export default function VolunteerForm({
  positions,
  volunteer,
}: {
  positions: { id: string; name: string }[];
  volunteer?: VolunteerRecord;
}) {
  const router = useRouter();
  // Where saving or cancelling leads: the profile being edited, or the list
  // when adding a volunteer.
  const exitHref = volunteer ? `/volunteers/${volunteer.id}` : "/volunteers";
  const [name, setName] = useState(volunteer?.name ?? "");
  const [languages, setLanguages] = useState<Language[]>(
    volunteer?.languages ?? [],
  );
  const [positionIds, setPositionIds] = useState<string[]>(
    volunteer?.positions.map(({ id }) => id) ?? [],
  );
  const [availability, setAvailability] = useState(() =>
    fromAvailabilityWindows(volunteer?.availability ?? []),
  );
  const [availabilityError, setAvailabilityError] = useState<string>();

  const [state, formAction, pending] = useActionState(
    async (prevState: VolunteerFormState, formData: FormData) => {
      const result = volunteer
        ? await updateVolunteer(volunteer.id, prevState, formData)
        : await createVolunteer(prevState, formData);
      if (result.status === "success") {
        toast.success(result.message);
        router.push(exitHref);
      }
      return result;
    },
    initialState,
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // Submit by hand so React doesn't reset the form, keeping the entries
    // when the server rejects them.
    event.preventDefault();

    const windows = toAvailabilityWindows(availability);
    if (!windows) {
      setAvailabilityError("Enter a start and end time for each availability.");
      return;
    }
    setAvailabilityError(undefined);

    const formData = new FormData(event.currentTarget);
    for (const language of languages) formData.append("languages", language);
    for (const positionId of positionIds) {
      formData.append("positionIds", positionId);
    }
    formData.set("availability", JSON.stringify(windows));
    startTransition(() => formAction(formData));
  }

  const { fieldErrors } = state;

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-labelledby="volunteer-form-heading"
      className="flex flex-col"
    >
      <div className="flex items-center justify-between gap-4 border-b border-[#b2b2b2] px-8 py-4">
        <h2 id="volunteer-form-heading" className="truncate text-h5">
          {name.trim() || volunteer?.name || "New volunteer"}
        </h2>
        <div className="flex shrink-0 items-center gap-3">
          <Link href={exitHref} className={cancelLinkClassName}>
            Cancel
          </Link>
          <button
            type="submit"
            disabled={pending || state.status === "success"}
            className={saveButtonClassName}
          >
            <BsSaveFill aria-hidden className="size-5" />
            {pending ? "Saving…" : "Save profile"}
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-5 px-8 py-6">
        {state.status === "error" && (
          <p role="alert" className="text-body2 text-red-700">
            {state.message}
          </p>
        )}

        <TextField
          id="name"
          label="Name"
          required
          autoComplete="off"
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={fieldErrors.name}
        />
        <TextField
          id="email"
          label="Email"
          type="email"
          required
          autoComplete="off"
          defaultValue={volunteer?.email ?? ""}
          error={fieldErrors.email}
        />
        <FormField id="phone" label="Phone Number" error={fieldErrors.phone}>
          <PhoneInput
            id="phone"
            name="phone"
            autoComplete="off"
            placeholder="(514) 555-0101"
            defaultValue={volunteer?.phone}
            aria-invalid={fieldErrors.phone ? true : undefined}
            aria-describedby={fieldErrors.phone ? "phone-error" : undefined}
            className={inputClassName}
          />
        </FormField>
        <TextField
          id="status"
          label="Status"
          autoComplete="off"
          defaultValue={volunteer?.status ?? ""}
          error={fieldErrors.status}
        />
        <TextField
          id="gender"
          label="Gender"
          autoComplete="off"
          defaultValue={volunteer?.gender ?? ""}
          error={fieldErrors.gender}
        />
        <TextField
          id="frequency"
          label="Frequency"
          autoComplete="off"
          defaultValue={volunteer?.frequency ?? ""}
          error={fieldErrors.frequency}
        />
        <YesNoField
          id="license"
          label="Driver's License"
          defaultValue={volunteer?.license ?? null}
          error={fieldErrors.license}
        />
        <YesNoField
          id="car"
          label="Car"
          defaultValue={volunteer?.car ?? null}
          error={fieldErrors.car}
        />

        <FormField id="languages" label="Spoken Languages">
          <div className="w-full max-w-90">
            <MultiSelect
              id="languages"
              label="Spoken Languages"
              placeholder="Add a language"
              options={LANGUAGE_OPTIONS}
              values={languages}
              onChange={setLanguages}
            />
          </div>
        </FormField>
        <FormField id="positions" label="Positions">
          <div className="w-full max-w-90">
            <MultiSelect
              id="positions"
              label="Positions"
              placeholder={
                positions.length ? "Add a position" : "No positions yet"
              }
              options={positions.map(({ id, name }) => ({
                value: id,
                label: name,
              }))}
              values={positionIds}
              onChange={setPositionIds}
            />
          </div>
        </FormField>

        <AvailabilityEditor
          value={availability}
          onChange={setAvailability}
          error={availabilityError ?? fieldErrors.availability}
        />

        <FormField id="notes" label="Notes">
          <textarea
            id="notes"
            name="notes"
            rows={3}
            placeholder="Enter a note here..."
            defaultValue={volunteer?.notes ?? ""}
            className={`${inputClassName} resize-y`}
          />
        </FormField>
      </div>
    </form>
  );
}
