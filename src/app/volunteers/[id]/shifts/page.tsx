import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BsArrowLeft } from "react-icons/bs";
import {
  formatHours,
  formatShiftWhen,
  type ShiftHistoryGroupId,
} from "@/lib/shift-history";
import {
  getVolunteerShiftHistory,
  type ShiftHistoryEntry,
  type ShiftHistorySection,
} from "@/lib/volunteers.server";

export const metadata: Metadata = {
  title: "Shift history | The Refugee Centre",
};

function ShiftList({ shifts }: { shifts: ShiftHistoryEntry[] }) {
  return (
    <ul className="flex max-w-2xl flex-col divide-y divide-sandstone-300 rounded-lg border border-sandstone-300 bg-white">
      {shifts.map((shift) => (
        <li key={shift.shiftId} className="flex flex-col px-4 py-3">
          <span className="truncate text-body1 text-navy-900">
            {shift.position}
          </span>
          <span className="text-body2 text-sandstone-600">
            {formatShiftWhen(shift)}
            {shift.hours !== null && ` · ${formatHours(shift.hours)}h`}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Count({ count }: { count: number }) {
  return <span className="font-normal text-sandstone-600">({count})</span>;
}

/**
 * One of the page's three groups: Upcoming, Past accepted or Not accepted.
 * `id` is the anchor the volunteers table and profile link to.
 */
function HistoryGroup({
  id,
  title,
  description,
  count,
  empty,
  children,
}: {
  id: ShiftHistoryGroupId;
  title: string;
  description: string;
  count: number;
  empty: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-label={title}
      className="flex scroll-mt-6 flex-col gap-4"
    >
      <div className="flex flex-col gap-1 border-b border-sandstone-300 pb-2">
        <h3 className="text-h6">
          {title} <Count count={count} />
        </h3>
        <p className="text-body2 text-sandstone-600">{description}</p>
      </div>
      {count === 0 ? (
        <p className="text-body2 text-sandstone-600">{empty}</p>
      ) : (
        children
      )}
    </section>
  );
}

/** A group's shifts, split into one labelled section per status. */
function StatusSections({ sections }: { sections: ShiftHistorySection[] }) {
  return (
    <div className="flex flex-col gap-5 border-l-2 border-sandstone-300 pl-5">
      {sections.map(({ label, shifts }) => (
        <section key={label} aria-label={label} className="flex flex-col gap-2">
          <h4 className="text-subtitle2 text-navy-900">
            {label} <Count count={shifts.length} />
          </h4>
          <ShiftList shifts={shifts} />
        </section>
      ))}
    </div>
  );
}

const countOf = (sections: ShiftHistorySection[]) =>
  sections.reduce((total, { shifts }) => total + shifts.length, 0);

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

      <div className="flex flex-col gap-10 px-8 py-6">
        <HistoryGroup
          id="upcoming"
          title="Upcoming"
          description="Shifts that haven't started yet, accepted or awaiting a reply."
          count={countOf(history.upcoming)}
          empty="No upcoming shifts."
        >
          <StatusSections sections={history.upcoming} />
        </HistoryGroup>

        <HistoryGroup
          id="past-accepted"
          title="Past accepted"
          description="Accepted shifts that have started, by attendance."
          count={countOf(history.accepted)}
          empty="No accepted shifts have started yet."
        >
          <StatusSections sections={history.accepted} />
        </HistoryGroup>

        <HistoryGroup
          id="not-accepted"
          title="Not accepted"
          description="Offers the volunteer didn't accept, by how they ended."
          count={countOf(history.notAccepted)}
          empty="No other offers."
        >
          <StatusSections sections={history.notAccepted} />
        </HistoryGroup>
      </div>
    </div>
  );
}
