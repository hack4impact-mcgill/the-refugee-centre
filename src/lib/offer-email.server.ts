import "server-only";

import { DEFAULT_OFFER_TEMPLATE, type OfferTemplate } from "@/lib/offer-email";
import { prisma } from "@/lib/prisma";

/** The offer email's row in `email_templates` */
const OFFER = "shift_offer";

const select = { subject: true, body: true } as const;

/** The template admins last saved, or the default one */
export async function getOfferTemplate(): Promise<OfferTemplate> {
  const saved = await prisma.emailTemplate.findUnique({
    where: { key: OFFER },
    select,
  });
  return saved ?? DEFAULT_OFFER_TEMPLATE;
}

/** Saves the template every admin starts from */
export function saveOfferTemplate({
  subject,
  body,
}: OfferTemplate): Promise<OfferTemplate> {
  return prisma.emailTemplate.upsert({
    where: { key: OFFER },
    create: { key: OFFER, subject, body },
    update: { subject, body },
    select,
  });
}
