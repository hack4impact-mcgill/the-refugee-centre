import { z } from "zod";
import { MAX_VOLUNTEERS_NEEDED } from "@/lib/schemas/shift";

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
