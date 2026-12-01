import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  assignVolunteers,
  getShiftAssignments,
  InvalidAssignmentError,
  removeVolunteers,
} from "@/lib/assignments.server";
import { assignmentChangeSchema } from "@/lib/schemas/assignment";
import { shiftIdSchema } from "@/lib/schemas/shift";
import { isSignedIn, unauthorized } from "@/lib/supabase/server";

const NOT_FOUND = { error: "Shift not found" };

type Context = RouteContext<"/api/shifts/[id]/assignments">;

/** The shift id from the URL, or null when it can't be one */
async function shiftIdOf(ctx: Context) {
  const { id } = await ctx.params;
  return shiftIdSchema.safeParse(id).success ? id : null;
}

/** Lists the volunteers on a shift (`AssignmentRecord[]`), withdrawn ones aside. */
export async function GET(_request: NextRequest, ctx: Context) {
  if (!(await isSignedIn())) return unauthorized();

  const id = await shiftIdOf(ctx);
  const assignments = id && (await getShiftAssignments(id));
  if (!assignments) return Response.json(NOT_FOUND, { status: 404 });
  return Response.json(assignments);
}

/**
 * Applies an `{ volunteerIds }` body with `change`, answering with an
 * `AssignmentsResult`.
 */
async function applyChange(
  request: NextRequest,
  ctx: Context,
  change: typeof assignVolunteers,
) {
  if (!(await isSignedIn())) return unauthorized();

  const id = await shiftIdOf(ctx);
  if (!id) return Response.json(NOT_FOUND, { status: 404 });

  const body = await request.json().catch(() => null);
  const input = assignmentChangeSchema.safeParse(body);
  if (!input.success) {
    return Response.json(
      { error: z.prettifyError(input.error) },
      { status: 400 },
    );
  }

  try {
    const result = await change(id, input.data.volunteerIds);
    if (!result) return Response.json(NOT_FOUND, { status: 404 });
    return Response.json(result);
  } catch (err) {
    if (err instanceof InvalidAssignmentError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    throw err;
  }
}

/**
 * Assigns the `volunteerIds` to the shift, as ASSIGNED (no offer email sent
 * yet). Raises the shift's preferred number of volunteers if they outnumber it.
 */
export function POST(request: NextRequest, ctx: Context) {
  return applyChange(request, ctx, assignVolunteers);
}

/**
 * Takes the `volunteerIds` off the shift: deletes ASSIGNED ones, and marks
 * ones already sent the offer WITHDRAWN.
 */
export function DELETE(request: NextRequest, ctx: Context) {
  return applyChange(request, ctx, removeVolunteers);
}
