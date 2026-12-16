import type { NextRequest } from "next/server";
import { z } from "zod";
import type { Suggestions } from "@/lib/assignments";
import { getSuggestedVolunteerIds } from "@/lib/assignments.server";
import { suggestionsQuerySchema } from "@/lib/schemas/assignment";
import { shiftIdSchema } from "@/lib/schemas/shift";
import { isSignedIn, unauthorized } from "@/lib/supabase/server";

const NOT_FOUND = { error: "Shift not found" };

/**
 * Suggests up to `?limit=` volunteers for the shift's open spots, best first
 * (`Suggestions`). They're ranked for the shift as the query describes it
 * (`start`, `end`, `allDay`, `positionId` and each required language in
 * `languages`), so unsaved edits count. Fewer come back when fewer are
 * eligible.
 */
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/shifts/[id]/suggestions">,
) {
  if (!(await isSignedIn())) return unauthorized();

  const { id } = await ctx.params;
  if (!shiftIdSchema.safeParse(id).success) {
    return Response.json(NOT_FOUND, { status: 404 });
  }

  const params = request.nextUrl.searchParams;
  const query = suggestionsQuerySchema.safeParse({
    ...Object.fromEntries(params),
    languages: params.getAll("languages"),
  });
  if (!query.success) {
    return Response.json(
      { error: z.prettifyError(query.error) },
      { status: 400 },
    );
  }

  const { limit, start, end, allDay, positionId, languages } = query.data;
  const volunteerIds = await getSuggestedVolunteerIds(
    id,
    {
      startTime: start,
      endTime: end,
      allDay,
      positionId,
      requiredLanguages: languages,
    },
    limit,
  );
  if (!volunteerIds) return Response.json(NOT_FOUND, { status: 404 });
  return Response.json({ volunteerIds } satisfies Suggestions);
}
