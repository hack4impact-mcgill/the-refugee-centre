import type { UnsentShift } from "@/lib/assignments";
import { RANKING_CONFIG } from "@/lib/ranking/config";
import { locationLines } from "@/lib/shifts";

/**
 * The subject and body of the email offering a shift, with `{{variables}}`
 * filled in from each shift (see `OFFER_VARIABLES`)
 */
export type OfferTemplate = { subject: string; body: string };

/** Used until an admin saves their own */
export const DEFAULT_OFFER_TEMPLATE: OfferTemplate = {
  subject: "Volunteer shift: {{position}}, {{date}}",
  body: `Hello,

We'd like to offer you the following shift at The Refugee Centre:

Position: {{position}}
Date: {{date}}
Time: {{time}}
Location: {{location}}

Please reply to this email to let us know if you can make it.

Thank you,
The Refugee Centre`,
};

export const OFFER_VARIABLES = [
  "position",
  "date",
  "time",
  "location",
] as const;

type OfferVariable = (typeof OFFER_VARIABLES)[number];

// Emails always give the centre's time, whatever the sender's time zone.
const { timeZone } = RANKING_CONFIG;

const dateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone,
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone,
  hour: "numeric",
  minute: "2-digit",
});

/**
 * "3:00 PM". Intl puts a narrow no-break space before PM, which some email
 * apps show as a stray character.
 */
function formatTime(date: Date) {
  return timeFormat.format(date).replace(/\s/g, " ");
}

/** What each variable becomes in a shift's email */
function valuesOf(shift: UnsentShift): Record<OfferVariable, string> {
  const start = new Date(shift.start);
  const end = new Date(shift.end);
  const firstDay = dateFormat.format(start);
  // An all-day shift ends at midnight, after its last day.
  const lastDay = dateFormat.format(
    shift.allDay ? Math.max(start.getTime(), end.getTime() - 1) : end,
  );

  let date = firstDay;
  let time = "All day";
  if (shift.allDay) {
    if (lastDay !== firstDay) date = `${firstDay} – ${lastDay}`;
  } else {
    time = `${formatTime(start)} – ${formatTime(end)}`;
    // Ends on another day, e.g. past midnight
    if (lastDay !== firstDay) time += ` (${lastDay})`;
  }

  return {
    position: shift.position,
    date,
    time,
    location: locationLines(shift).join(", "),
  };
}

const VARIABLE = /\{\{([^{}]*)\}\}/g;

function isOfferVariable(name: string): name is OfferVariable {
  return (OFFER_VARIABLES as readonly string[]).includes(name);
}

/** "{{ Date }}" is read as `date` */
const variableName = (typed: string) => typed.trim().toLowerCase();

/** What's wrong with one field's `{{variables}}`, or null when they're fine */
export function variableError(text: string): string | null {
  for (const [match, typed] of text.matchAll(VARIABLE)) {
    if (!isOfferVariable(variableName(typed))) {
      return `${match} isn't a variable. Use one of the buttons to insert one.`;
    }
  }
  if (/\{\{|\}\}/.test(text.replace(VARIABLE, ""))) {
    return "A variable needs two braces on each side, like {{date}}.";
  }
  return null;
}

/** The template with its variables filled in for one shift */
export function fillOffer(
  template: OfferTemplate,
  shift: UnsentShift,
): OfferTemplate {
  const values = valuesOf(shift);
  const fill = (text: string) =>
    text.replace(VARIABLE, (match, typed: string) => {
      const name = variableName(typed);
      return isOfferVariable(name) ? values[name] : match;
    });
  return { subject: fill(template.subject), body: fill(template.body) };
}

/**
 * The addresses as one line for an email app's Bcc field. Commas are the
 * standard, but Outlook on Windows reads "a@x.com,b@x.com" as a single invalid
 * address unless an option is turned on, so Windows gets semicolons. Only call
 * this in the browser, as it depends on the admin's computer.
 */
export function recipientList(emails: string[]) {
  const isWindows = navigator.userAgent.includes("Windows");
  return emails.join(isWindows ? "; " : ", ");
}

/** Some email apps cut off or ignore longer mailto: links */
export const MAX_MAILTO_LENGTH = 2000;

/**
 * A link that opens the email in the default email app. Recipients are in
 * BCC, so volunteers don't see each other's addresses.
 */
export function mailtoLink(emails: string[], { subject, body }: OfferTemplate) {
  const bcc = encodeURIComponent(recipientList(emails));
  // mailto: line breaks are CRLF (RFC 6068).
  const lines = body.replace(/\r?\n/g, "\r\n");
  return `mailto:?bcc=${bcc}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines)}`;
}
