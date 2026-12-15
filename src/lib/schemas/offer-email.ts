import { z } from "zod";
import { variableError } from "@/lib/offer-email";

/** Text whose `{{variables}}` all exist */
const templateText = (text: z.ZodString) =>
  text.superRefine((value, ctx) => {
    const message = variableError(value);
    if (message) ctx.addIssue({ code: "custom", message });
  });

/** The body PUT /api/offers/template accepts */
export const offerTemplateSchema = z.object({
  subject: templateText(
    z
      .string()
      .trim()
      .min(1, "Enter a subject.")
      .max(200, "Keep the subject under 200 characters.")
      .regex(/^[^\r\n]*$/, "The subject must be on one line."),
  ),
  body: templateText(
    z
      .string()
      .trim()
      .min(1, "Enter a message.")
      .max(5000, "Keep the message under 5,000 characters."),
  ),
});
