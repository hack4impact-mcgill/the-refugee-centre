import { z } from "zod";
import { SHOWN_STATUSES } from "@/lib/assignments";
import {
  endBeforeStartError,
  endNotBeforeStart,
  MAX_VOLUNTEERS_NEEDED,
  shiftFields,
} from "@/lib/schemas/shift";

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
 * suggest, and the shift as the popup shows it, unsaved edits included, with
 * the shift's own field rules. `requiredLanguages` repeats, one per language.
 */
export const suggestionsQuerySchema = shiftFields
  .pick({
    positionId: true,
    startTime: true,
    endTime: true,
    requiredLanguages: true,
  })
  .extend({
    // A query string's "true" or "false"
    allDay: z.stringbool(),
    limit: z.coerce.number().int().min(1).max(MAX_VOLUNTEERS_NEEDED),
  })
  .refine(endNotBeforeStart, endBeforeStartError);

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
