import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  InvalidAssignmentError,
  setAssignmentStatus,
} from "@/lib/assignments.server";
import {
  statusChangeSchema,
  volunteerIdParamSchema,
} from "@/lib/schemas/assignment";
import { shiftIdSchema } from "@/lib/schemas/shift";
import { isSignedIn, unauthorized } from "@/lib/supabase/server";

const NOT_FOUND = { error: "That volunteer isn't on this shift" };

/**
 * Sets the volunteer's status on the shift from a `{ status }` body, answering
 * with an `AssignmentsResult`. An ASSIGNED volunteer's status can't be
 * changed here, nor set back to ASSIGNED (a 400): only sending the offer
 * email (POST /api/offers) moves them on.
 */
export async function PATCH(
  request: NextRequest,
  ctx: RouteContext<"/api/shifts/[id]/assignments/[volunteerId]">,
) {
  if (!(await isSignedIn())) return unauthorized();

  const { id, volunteerId } = await ctx.params;
  if (
    !shiftIdSchema.safeParse(id).success ||
    !volunteerIdParamSchema.safeParse(volunteerId).success
  ) {
    return Response.json(NOT_FOUND, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const input = statusChangeSchema.safeParse(body);
  if (!input.success) {
    return Response.json(
      { error: z.prettifyError(input.error) },
      { status: 400 },
    );
  }

  try {
    const result = await setAssignmentStatus(
      id,
      volunteerId,
      input.data.status,
    );
    if (!result) return Response.json(NOT_FOUND, { status: 404 });
    return Response.json(result);
  } catch (err) {
    if (err instanceof InvalidAssignmentError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    throw err;
  }
}
