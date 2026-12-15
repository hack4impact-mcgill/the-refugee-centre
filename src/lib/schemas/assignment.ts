import { z } from "zod";
import { SHOWN_STATUSES } from "@/lib/assignments";
import { MAX_VOLUNTEERS_NEEDED } from "@/lib/schemas/shift";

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
