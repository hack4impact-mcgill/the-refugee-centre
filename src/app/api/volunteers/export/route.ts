import { getVolunteerTableData } from "@/lib/volunteers.server";
import { formatAvailabilityWindow, formatPhone } from "@/lib/volunteers";
import { z } from "zod";
import { isSignedIn, unauthorized } from "@/lib/supabase/server";

// quote csv values, protect against formulas, and escape internal quotation makrs
function csvCell(value: string | number | null): string {
  const text = String(value ?? "");

  // phone numbers (from formatPhone) don't need the apostrophe: a `+` followed
  // only by digits, spaces, brackets and hyphens can't call a function
  const isPhoneNumber = /^\+[\d ()-]+$/.test(text);

  // protect other values that could be interpreted as spreadsheet formulas.
  const safeText =
    !isPhoneNumber && /^[\s]*[=+\-@\t\r\n]/.test(text) ? `'${text}` : text;

  return `"${safeText.replace(/"/g, '""')}"`;
}

/** Export all volunteers or only the volunteers specified by their IDs. */
export async function POST(request: Request) {
  if (!(await isSignedIn())) return unauthorized();

  const body = await request.json().catch(() => null);

  // validate the request
  const input = z
    // volunteerIds must be UUIDs and exportAll a boolean
    .object({
      volunteerIds: z.array(z.uuid()),
      exportAll: z.boolean(),
    })
    // when exporting everyone, the list of IDs must be empty
    .refine((data) => !data.exportAll || data.volunteerIds.length === 0)
    .safeParse(body);
  if (!input.success) {
    return Response.json({ error: "Invalid export request" }, { status: 400 });
  }

  const { volunteers } = await getVolunteerTableData();
  const { volunteerIds, exportAll } = input.data;

  const ids = new Set(volunteerIds);
  const volunteersToExport = exportAll
    ? volunteers
    : volunteers.filter((volunteer) => ids.has(volunteer.id));

  const headers = [
    "Name",
    "Email",
    "Phone Number",
    "Spoken Languages",
    "Positions",
    "# Attended",
    "# No-Shows",
    "# Not Accepted",
    "Availability",
    "Notes",
  ];

  const rows = volunteersToExport.map((volunteer) => [
    volunteer.name,
    volunteer.email,
    formatPhone(volunteer.phone),
    volunteer.languages.join(", "),
    volunteer.positions.map((position) => position.name).join(", "),
    volunteer.attendedShifts,
    volunteer.noShows,
    volunteer.notAcceptedShifts,
    volunteer.availability.map(formatAvailabilityWindow).join(", "),
    volunteer.notes,
  ]);

  // format each row as comma-separated cells, and join rows with newlines
  const csv = [headers, ...rows]
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n");

  return new Response("\uFEFF" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="volunteers.csv"',
      "Cache-Control": "no-store",
    },
  });
}
