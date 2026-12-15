import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { z } from "zod";
import { DayOfWeek, Language } from "@/generated/prisma/enums";
import type { AvailabilityWindow } from "@/lib/ranking/types";
import { addMissingPlus, DEFAULT_PHONE_COUNTRY } from "@/lib/phone";

const MINUTES_PER_DAY = 24 * 60;

export const volunteerIdSchema = z.uuid();

const optionalText = z
  .string()
  .trim()
  .transform((value) => value || null);

const optionalBoolean = z
  .enum(["", "true", "false", "on", "off", "yes", "no"])
  .transform((value) => {
    if (value === "true" || value === "on" || value === "yes") return true;
    if (value === "false" || value === "off" || value === "no") return false;
    return null;
  });

/**
 * Accepts a phone number in any common format and stores it in E.164, e.g.
 * `+15145550101`; `formatPhone` turns it back into something readable. Numbers
 * without a country code are read as North American, unless they only make
 * sense with one (see `addMissingPlus`). Extensions are rejected, since E.164
 * has no room for them.
 */
const phoneSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    if (!value) return null;
    const phone = toE164(value);
    if (!phone) {
      ctx.addIssue({
        code: "custom",
        message:
          "Enter a valid phone number, e.g. (514) 555-0101, with the country code if it's not Canadian.",
      });
      return z.NEVER;
    }
    return phone;
  });

function toE164(value: string): string | null {
  if (/[^\d\s()+.\-]/.test(value)) return null;
  const phone = parsePhoneNumberFromString(
    addMissingPlus(value),
    DEFAULT_PHONE_COUNTRY,
  );
  return phone?.isValid() && !phone.ext ? phone.number : null;
}

const availabilityWindowSchema = z
  .object({
    day: z.enum(DayOfWeek),
    startMinute: z
      .int()
      .min(0)
      .max(MINUTES_PER_DAY - 1),
    endMinute: z.int().min(1).max(MINUTES_PER_DAY),
  })
  .refine((window) => window.endMinute > window.startMinute, {
    message: "Each availability must end after it starts.",
  });

export const volunteerInputSchema = z.object({
  name: z.string().trim().min(1, "Enter the volunteer's name."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Enter the volunteer's email address.")
    .pipe(z.email("Enter a valid email address.")),
  phone: phoneSchema,
  status: z
    .string()
    .trim()
    .transform((value) => value || null),
  languages: z
    .array(z.enum(Language))
    .transform((languages) => [...new Set(languages)]),
  gender: z
    .string()
    .trim()
    .transform((value) => value || null),
  frequency: z
    .string()
    .trim()
    .transform((value) => value || null),
  license: optionalBoolean,
  car: optionalBoolean,
  positionIds: z
    .array(z.uuid())
    .transform((positionIds) => [...new Set(positionIds)]),
  availability: z
    .array(availabilityWindowSchema)
    .refine((windows) => !hasOverlap(windows), {
      message: "Availabilities on the same day can't overlap.",
    }),
  notes: optionalText,
});

export type VolunteerInput = z.output<typeof volunteerInputSchema>;

export type VolunteerField = keyof z.input<typeof volunteerInputSchema>;

/** A volunteer as the table, profile and edit pages show it. */
export type VolunteerRecord = {
  id: string;
  createdAt: Date;
  name: string;
  email: string | null;
  phone: string | null;
  status: string | null;
  gender: string | null;
  languages: Language[];
  positions: { id: string; name: string }[];
  /** Accepted shifts the volunteer showed up to, over all time. */
  frequency: string | null;
  attendedShifts: number;
  /** Accepted shifts the volunteer didn't show up to, over all time. */
  noShows: number;
  /**
   * Offers the volunteer didn't accept (declined, expired, withdrawn or
   * cancelled, or left pending until the shift started), over all time.
   */
  notAcceptedShifts: number;
  /** Weekly windows; minutes are counted from midnight. */
  availability: AvailabilityWindow[];
  license: boolean | null;
  car: boolean | null;
  notes: string | null;
};

function hasOverlap(windows: z.output<typeof availabilityWindowSchema>[]) {
  const sorted = [...windows].sort(
    (a, b) => a.day.localeCompare(b.day) || a.startMinute - b.startMinute,
  );
  return sorted.some(
    (window, index) =>
      index > 0 &&
      sorted[index - 1].day === window.day &&
      window.startMinute < sorted[index - 1].endMinute,
  );
}
