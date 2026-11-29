import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BsArrowLeft } from "react-icons/bs";
import { formatHours, formatShiftWhen } from "@/lib/shift-history";
import {
  getVolunteerShiftHistory,
  type ShiftHistorySection,
} from "@/lib/volunteers.server";

export const metadata: Metadata = {
  title: "Shift history | The Refugee Centre",
};

function ShiftList({ label, shifts }: ShiftHistorySection) {
  return (
    <section aria-label={label} className="flex flex-col gap-3">
      <h3 className="text-h6">
        {label} <span className="text-sandstone-600">({shifts.length})</span>
      </h3>
      <ul className="flex max-w-2xl flex-col divide-y divide-sandstone-300 rounded-lg border border-sandstone-300 bg-white">
        {shifts.map((shift) => (
          <li key={shift.shiftId} className="flex flex-col px-4 py-3">
            <span className="truncate text-body1 text-navy-900">
              {shift.title}
            </span>
            <span className="text-body2 text-sandstone-600">
              {formatShiftWhen(shift)}
              {shift.hours !== null && ` · ${formatHours(shift.hours)}h`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function VolunteerShiftsPage({
  params,
}: PageProps<"/volunteers/[id]/shifts">) {
  const history = await getVolunteerShiftHistory((await params).id);
  if (!history) notFound();

  return (
    <div className="flex min-h-full flex-col">
      <header className="border-b border-[#b2b2b2] px-8 pt-8 pb-4">
        <h1 className="text-h4">Volunteers</h1>
      </header>

      <div className="flex items-center gap-3 border-b border-sandstone-300 px-8 py-4">
        <Link
          href="/volunteers"
          aria-label="Back to volunteers"
          className="flex size-8 items-center justify-center rounded-full text-navy-900 transition-colors hover:bg-sandstone-200"
        >
          <BsArrowLeft aria-hidden className="size-5" />
        </Link>
        <h2 className="truncate text-h5">{history.name}: shift history</h2>
      </div>

      <div className="flex flex-col gap-8 px-8 py-6">
        {history.sections.length === 0 ? (
          <p className="text-body2 text-sandstone-600">No shifts yet.</p>
        ) : (
          history.sections.map((section) => (
            <ShiftList key={section.label} {...section} />
          ))
        )}
      </div>
    </div>
  );
}
