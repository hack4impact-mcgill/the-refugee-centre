import { z } from "zod";
import { Language } from "@/generated/prisma/enums";
import { SHOWN_STATUSES } from "@/lib/assignments";
import { isoDate, MAX_VOLUNTEERS_NEEDED } from "@/lib/schemas/shift";

export const volunteerIdParamSchema = z.uuid();

/** The body POST and DELETE /api/shifts/[id]/assignments accept */
export const assignmentChangeSchema = z.object({
  volunteerIds: z
    .array(z.uuid("volunteerIds must be volunteers' ids"))
    .min(1)
    .max(MAX_VOLUNTEERS_NEEDED)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "volunteerIds must not repeat",
    }),
});

export type AssignmentChange = z.input<typeof assignmentChangeSchema>;

/** The body PATCH /api/shifts/[id]/assignments/[volunteerId] accepts */
export const statusChangeSchema = z.object({
  status: z.enum(SHOWN_STATUSES),
});

export type StatusChange = z.input<typeof statusChangeSchema>;

/**
 * The query GET /api/shifts/[id]/suggestions accepts: how many volunteers to
 * suggest, and the shift as the popup shows it, unsaved edits included.
 * `languages` (the required ones) repeats, one per language.
 */
export const suggestionsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(MAX_VOLUNTEERS_NEEDED),
    start: isoDate,
    end: isoDate,
    allDay: z.stringbool(),
    positionId: z.uuid("positionId must be a position's id"),
    languages: z.array(z.enum(Language)),
  })
  .refine(({ start, end }) => end >= start, {
    message: "end must not be before start",
    path: ["end"],
  });

/** The most offers POST /api/offers marks sent at once */
export const MAX_OFFERS = 500;

/** The body POST /api/offers accepts: the ASSIGNED volunteers to mark sent */
export const sendOffersSchema = z.object({
  offers: z
    .array(z.object({ shiftId: z.uuid(), volunteerId: z.uuid() }))
    .min(1)
    .max(MAX_OFFERS),
});

export type SendOffers = z.input<typeof sendOffersSchema>;
