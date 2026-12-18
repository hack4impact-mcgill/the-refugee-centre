import { z } from "zod";
import type { RecurringShift, Shift } from "@/generated/prisma/browser";
import {
  Language,
  RecurrenceFrequency,
  ShiftLocation,
} from "@/generated/prisma/enums";
import type { PositionOption } from "@/lib/schemas/position";

/** An ISO date string with a timezone (e.g. from `toISOString()`), as a Date. */
const isoDate = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value));

/** Shifts at TRC always take place here, so the address isn't editable. */
export const TRC_ADDRESS = "2107 Rue Sainte-Catherine Ouest, Montréal, QC";

/**
 * The address stored for a shift: fixed at TRC, typed in for Offsite, and
 * none for Remote (it has a video call instead).
 */
export function addressFor(location: ShiftLocation, address: string | null) {
  if (location === ShiftLocation.TRC) return TRC_ADDRESS;
  if (location === ShiftLocation.Remote) return null;
  return address;
}

export const shiftIdSchema = z.uuid();

/** The `?start=…&end=…` range GET /api/shifts filters by */
export const shiftRangeSchema = z.object({ start: isoDate, end: isoDate });

export const MAX_VOLUNTEERS_NEEDED = 50;

export const MAX_NOTES_LENGTH = 2000;

/** Volunteers' ids, to assign to a shift */
export const volunteerIdsSchema = z
  .array(z.uuid("volunteerIds must be volunteers' ids"))
  .max(MAX_VOLUNTEERS_NEEDED)
  .refine((ids) => new Set(ids).size === ids.length, {
    message: "volunteerIds must not repeat",
  });

/** A shift's own columns, as POST and PATCH accept them */
export const shiftFields = z.object({
  // The position is also the shift's title.
  positionId: z.uuid("positionId must be a position's id"),
  startTime: isoDate,
  endTime: isoDate,
  allDay: z.boolean(),
  location: z.enum(ShiftLocation),
  // Blank or missing is stored as null.
  address: z
    .string()
    .trim()
    .optional()
    .transform((address) => address || null),
  requiredLanguages: z.array(z.enum(Language)),
  preferredLanguages: z.array(z.enum(Language)),
  volunteersNeeded: z.int().min(1).max(MAX_VOLUNTEERS_NEEDED).default(1),
  // Blank or missing is stored as null.
  notes: z
    .string()
    .trim()
    .max(MAX_NOTES_LENGTH)
    .optional()
    .transform((notes) => notes || null),
});

/** How a new or changed series repeats */
export const recurrenceInputSchema = z.object({
  frequency: z.enum(RecurrenceFrequency),
  interval: z.int().min(1).max(12).default(1),
  // ISO weekdays, 1 = Monday … 7 = Sunday. Only used by Weekly.
  byWeekday: z.array(z.int().min(1).max(7)).max(7).default([]),
  // Inclusive, as YYYY-MM-DD
  endDate: z.iso.date(),
});

/** Which shifts of a series a change or delete applies to */
export const seriesScopeSchema = z.enum(["this", "following", "all"]);

export function endNotBeforeStart(shift: { startTime: Date; endTime: Date }) {
  return shift.endTime >= shift.startTime;
}
export const endBeforeStartError = {
  message: "endTime must not be before startTime",
  path: ["endTime"],
};

/** Stores the address its location calls for (see `addressFor`) */
function withLocationAddress<
  T extends { location: ShiftLocation; address: string | null },
>(shift: T): T {
  return { ...shift, address: addressFor(shift.location, shift.address) };
}

/**
 * The body POST /api/shifts accepts. Without `recurrence` it's a one-off shift.
 * `volunteerIds` are assigned to it, or to every shift of its series.
 */
export const createShiftSchema = shiftFields
  .extend({
    recurrence: recurrenceInputSchema.optional(),
    volunteerIds: volunteerIdsSchema.default([]),
  })
  .refine(endNotBeforeStart, endBeforeStartError)
  .transform(withLocationAddress);

/**
 * The body PATCH /api/shifts/[id] accepts. `recurrence` is only sent when the
 * repeat rule changes: a rule starts or replaces the series, null stops it.
 */
export const updateShiftSchema = shiftFields
  .extend({
    scope: seriesScopeSchema.default("this"),
    recurrence: recurrenceInputSchema.nullable().optional(),
    // Go ahead even if the change removes shifts volunteers were offered.
    confirm: z.boolean().default(false),
  })
  .refine(endNotBeforeStart, endBeforeStartError)
  .transform(withLocationAddress);

/** A shift's own columns, parsed */
export type ShiftFields = z.output<typeof shiftFields>;

/** The request bodies, before parsing (dates as ISO strings) */
export type ShiftInput = z.input<typeof shiftFields>;
export type RecurrenceInput = z.input<typeof recurrenceInputSchema>;
export type Recurrence = z.output<typeof recurrenceInputSchema>;
export type SeriesScope = z.infer<typeof seriesScopeSchema>;

/** JSON turns Dates into ISO strings */
type Serialized<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] };

/**
 * A shift as the API returns it (dates as ISO strings), with its position and
 * its series' rule
 */
export type ShiftRecord = Serialized<Shift> & {
  position: PositionOption;
  recurrence: Serialized<RecurringShift> | null;
};
