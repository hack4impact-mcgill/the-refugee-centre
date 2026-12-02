import type { NextRequest } from "next/server";
import { z } from "zod";
import { getUnsentOffers, markOffersSent } from "@/lib/assignments.server";
import { sendOffersSchema } from "@/lib/schemas/assignment";
import { isSignedIn, unauthorized } from "@/lib/supabase/server";

/**
 * Lists upcoming shifts with volunteers whose offer email isn't sent yet
 * (`UnsentShift[]`).
 */
export async function GET() {
  if (!(await isSignedIn())) return unauthorized();
  return Response.json(await getUnsentOffers());
}

/**
 * Sends the offers in an `{ offers: [{ shiftId, volunteerId }] }` body,
 * moving those volunteers from ASSIGNED to PENDING. Answers `{ sent }`, how
 * many were. No email goes out yet.
 */
export async function POST(request: NextRequest) {
  if (!(await isSignedIn())) return unauthorized();

  const body = await request.json().catch(() => null);
  const input = sendOffersSchema.safeParse(body);
  if (!input.success) {
    return Response.json(
      { error: z.prettifyError(input.error) },
      { status: 400 },
    );
  }

  const sent = await markOffersSent(input.data.offers);
  return Response.json({ sent });
}
