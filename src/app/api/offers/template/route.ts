import type { NextRequest } from "next/server";
import { z } from "zod";
import { getOfferTemplate, saveOfferTemplate } from "@/lib/offer-email.server";
import { offerTemplateSchema } from "@/lib/schemas/offer-email";
import { isSignedIn, unauthorized } from "@/lib/supabase/server";

/** The offer email's template, shared by every admin (`OfferTemplate`) */
export async function GET() {
  if (!(await isSignedIn())) return unauthorized();

  return Response.json(await getOfferTemplate());
}

/**
 * Saves a `{ subject, body }` body as the template for every admin, answering
 * with what was saved.
 */
export async function PUT(request: NextRequest) {
  if (!(await isSignedIn())) return unauthorized();

  const body = await request.json().catch(() => null);
  const input = offerTemplateSchema.safeParse(body);
  if (!input.success) {
    return Response.json(
      { error: z.prettifyError(input.error) },
      { status: 400 },
    );
  }

  return Response.json(await saveOfferTemplate(input.data));
}
