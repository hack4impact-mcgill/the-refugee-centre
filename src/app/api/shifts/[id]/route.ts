import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  seriesScopeSchema,
  shiftIdSchema,
  updateShiftSchema,
} from "@/lib/schemas/shift";
import {
  ConfirmationRequiredError,
  deleteShift,
  InvalidShiftError,
  updateShift,
} from "@/lib/shift-series";
import { isSignedIn, unauthorized } from "@/lib/supabase/server";

const NOT_FOUND = { error: "Shift not found" };

/**
 * Body of the 409 PATCH and DELETE return when they need confirming (`confirm`
 * in the PATCH body, `?confirm=true` for DELETE).
 */
export type ConfirmationRequired = {
  error: string;
  code: "confirmation_required";
  /** Volunteers the shifts were offered to, whatever their response. */
  affectedVolunteers: number;
};

/**
 * Replaces a shift's fields with a `ShiftInput` body. For a shift in a series,
 * `scope` (this | following | all, default this) picks which shifts the edit
 * applies to, and `recurrence` changes how they repeat. Returns the edited
 * shift, or the series' new first shift when the rule changed with "all".
 * When a new rule would remove shifts that were offered to volunteers, nothing
 * is saved without `confirm: true`; responds 409 with a `ConfirmationRequired`
 * body instead.
 */
export async function PATCH(
  request: NextRequest,
  ctx: RouteContext<"/api/shifts/[id]">,
) {
  if (!(await isSignedIn())) return unauthorized();

  const { id } = await ctx.params;
  if (!shiftIdSchema.safeParse(id).success) {
    return Response.json(NOT_FOUND, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const input = updateShiftSchema.safeParse(body);
  if (!input.success) {
    return Response.json(
      { error: z.prettifyError(input.error) },
      { status: 400 },
    );
  }

  const { scope, recurrence, confirm, ...fields } = input.data;
  try {
    const shift = await updateShift(id, fields, scope, recurrence, {
      confirmed: confirm,
    });
    if (!shift) return Response.json(NOT_FOUND, { status: 404 });
    return Response.json(shift);
  } catch (err) {
    if (err instanceof InvalidShiftError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof ConfirmationRequiredError) {
      return Response.json(
        {
          error: err.message,
          code: "confirmation_required",
          affectedVolunteers: err.affectedVolunteers,
        } satisfies ConfirmationRequired,
        { status: 409 },
      );
    }
    throw err;
  }
}

/**
 * Deletes a shift, with its assignments. For a shift in a series,
 * `?scope=following` also deletes the shifts after it, and `?scope=all` the
 * whole series, past shifts included. When any of the shifts deleted has
 * started and was offered to anyone, it's only deleted with `?confirm=true`,
 * since that also removes it from their shift history and counts; without it,
 * responds 409 with a `ConfirmationRequired` body.
 */
export async function DELETE(
  request: NextRequest,
  ctx: RouteContext<"/api/shifts/[id]">,
) {
  if (!(await isSignedIn())) return unauthorized();

  const { id } = await ctx.params;
  if (!shiftIdSchema.safeParse(id).success) {
    return Response.json(NOT_FOUND, { status: 404 });
  }

  const params = request.nextUrl.searchParams;
  const scope = seriesScopeSchema.safeParse(params.get("scope") ?? "this");
  if (!scope.success) {
    return Response.json(
      { error: z.prettifyError(scope.error) },
      { status: 400 },
    );
  }

  const result = await deleteShift(id, scope.data, {
    confirmed: params.get("confirm") === "true",
  });
  if (result.status === "not_found") {
    return Response.json(NOT_FOUND, { status: 404 });
  }
  if (result.status === "confirmation_required") {
    return Response.json(
      {
        error:
          scope.data === "this"
            ? "This shift has started and was offered to volunteers."
            : "Some of these shifts have started and were offered to volunteers.",
        code: "confirmation_required",
        affectedVolunteers: result.affectedVolunteers,
      } satisfies ConfirmationRequired,
      { status: 409 },
    );
  }
  return new Response(null, { status: 204 });
}
