import type { NextRequest } from "next/server";
import { z } from "zod";
import { getUnsentOffers, markOffersSent } from "@/lib/assignments.server";
import { sendOffersSchema } from "@/lib/schemas/assignment";
import { shiftRangeSchema } from "@/lib/schemas/shift";
import { isSignedIn, unauthorized } from "@/lib/supabase/server";

/**
 * Lists the shifts overlapping `?start=…&end=…` (ISO dates) that haven't
 * ended, with volunteers whose offer email isn't sent yet or open spots
 * (`UnsentShift[]`).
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

  return Response.json(await getUnsentOffers(range.data));
}

/**
 * Marks the offers in an `{ offers: [{ shiftId, volunteerId }] }` body as
 * sent, moving those volunteers from ASSIGNED to PENDING. Answers `{ sent }`,
 * how many were. The admin sends the emails from their own email app.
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
