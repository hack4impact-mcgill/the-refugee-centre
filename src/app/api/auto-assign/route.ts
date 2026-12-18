import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  acceptAutoAssign,
  getAutoAssignPlan,
  InvalidAssignmentError,
} from "@/lib/assignments.server";
import { acceptAutoAssignSchema } from "@/lib/schemas/assignment";
import { shiftRangeSchema } from "@/lib/schemas/shift";
import { isSignedIn, unauthorized } from "@/lib/supabase/server";

/**
 * What auto-assign would put on the shifts starting in `?start=…&end=…` (ISO
 * dates) with open spots (`AutoAssignShift[]`). Nothing is saved.
 */
export async function GET(request: NextRequest) {
  if (!(await isSignedIn())) return unauthorized();

  const range = shiftRangeSchema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams),
  );
  if (!range.success) {
    return Response.json(
      { error: z.prettifyError(range.error) },
      { status: 400 },
    );
  }

  return Response.json(await getAutoAssignPlan(range.data));
}

/**
 * Assigns the volunteers in an `{ assignments: [{ shiftId, volunteerIds }] }`
 * body, as ASSIGNED, all or nothing. Answers `{ assigned }`, how many were.
 */
export async function POST(request: NextRequest) {
  if (!(await isSignedIn())) return unauthorized();

  const body = await request.json().catch(() => null);
  const input = acceptAutoAssignSchema.safeParse(body);
  if (!input.success) {
    return Response.json(
      { error: z.prettifyError(input.error) },
      { status: 400 },
    );
  }

  try {
    const assigned = await acceptAutoAssign(input.data.assignments);
    return Response.json({ assigned });
  } catch (err) {
    if (err instanceof InvalidAssignmentError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    throw err;
  }
}
