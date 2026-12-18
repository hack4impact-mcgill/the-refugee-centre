import { z } from "zod";
import { SHOWN_STATUSES } from "@/lib/assignments";
import {
  endBeforeStartError,
  endNotBeforeStart,
  MAX_VOLUNTEERS_NEEDED,
  shiftFields,
  volunteerIdsSchema,
} from "@/lib/schemas/shift";

export const volunteerIdParamSchema = z.uuid();

/** The body POST and DELETE /api/shifts/[id]/assignments accept */
export const assignmentChangeSchema = z.object({
  volunteerIds: volunteerIdsSchema.min(1),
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

/** The most shifts POST /api/auto-assign fills at once */
export const MAX_AUTO_ASSIGN_SHIFTS = 200;

/** The body POST /api/auto-assign accepts: the volunteers to assign to each shift */
export const acceptAutoAssignSchema = z.object({
  assignments: z
    .array(
      z.object({ shiftId: z.uuid(), volunteerIds: volunteerIdsSchema.min(1) }),
    )
    .min(1)
    .max(MAX_AUTO_ASSIGN_SHIFTS)
    .refine(
      (assignments) =>
        new Set(assignments.map(({ shiftId }) => shiftId)).size ===
        assignments.length,
      { message: "Each shift must appear once" },
    ),
});

export type AcceptAutoAssign = z.input<typeof acceptAutoAssignSchema>;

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
