import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSuggestions } from "@/lib/assignments.server";
import { suggestionsQuerySchema } from "@/lib/schemas/assignment";
import { shiftIdSchema } from "@/lib/schemas/shift";
import { isSignedIn, unauthorized } from "@/lib/supabase/server";

const NOT_FOUND = { error: "Shift not found" };

/**
 * Suggests volunteers for the shift's open spots (`Suggestions`), ranked for
 * the shift as the query describes it (`suggestionsQuerySchema`). Fewer than
 * `limit` come back when fewer are eligible, and when none are, how many
 * volunteers meet each requirement. The shift needn't be created yet: a new
 * one's id is its draft's.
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
    requiredLanguages: params.getAll("requiredLanguages"),
  });
  if (!query.success) {
    return Response.json(
      { error: z.prettifyError(query.error) },
      { status: 400 },
    );
  }

  const { limit, ...shift } = query.data;
  return Response.json(await getSuggestions(id, shift, limit));
}
