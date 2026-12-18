import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BsArrowLeft } from "react-icons/bs";
import ShiftListCard, {
  OfferOutcomeBadge,
  PastShiftRow,
  StatusCounts,
  UpcomingShiftRow,
  UpcomingStatusBadge,
} from "@/components/shift-list-card";
import { formatHours } from "@/lib/shift-history";
import {
  getVolunteerShiftHistory,
  type ShiftHistoryEntry,
} from "@/lib/volunteers.server";

export const metadata: Metadata = {
  title: "Shift history | The Refugee Centre",
};

/** A past offer, with its hours when the volunteer attended. */
function HistoryRow({ shift }: { shift: ShiftHistoryEntry }) {
  return (
    <PastShiftRow
      shift={shift}
      status={
        <>
          {shift.hours !== null && (
            <span className="text-body2 whitespace-nowrap text-navy-600">
              {formatHours(shift.hours)}h
            </span>
          )}
          <OfferOutcomeBadge
            status={shift.status}
            attendance={shift.attendance}
          />
        </>
      }
    >
      {shift.position}
    </PastShiftRow>
  );
}

export default async function VolunteerShiftsPage({
  params,
}: PageProps<"/volunteers/[id]/shifts">) {
  const history = await getVolunteerShiftHistory((await params).id);
  if (!history) notFound();
  const { upcoming, accepted, notAccepted } = history;

  return (
    <div className="flex min-h-full flex-col">
      <header className="border-b border-[#b2b2b2] px-8 pt-8 pb-4">
        <h1 className="text-h4">Volunteers</h1>
      </header>

      <div className="flex flex-col gap-4 px-8 pt-5 pb-8">
        <Link
          href={`/volunteers/${history.id}`}
          className="flex w-fit items-center gap-1 rounded px-1 py-0.5 text-body2 text-navy-700 transition-colors hover:bg-sandstone-200 hover:text-navy-900"
        >
          <BsArrowLeft aria-hidden className="size-4" />
          {history.name}
        </Link>

        <h2 className="py-4 text-h4 text-navy-900">Shift history</h2>

        {/* The anchors (id) are what the volunteers table and profile link to */}
        <div className="flex max-w-4xl flex-col gap-4">
          <ShiftListCard
            id="upcoming"
            title="Upcoming"
            description="Shifts that haven't started yet: accepted, awaiting a reply, or not sent yet."
            summary={<StatusCounts counts={upcoming.counts} />}
            total={upcoming.shifts.length}
            empty="No upcoming shifts."
          >
            {upcoming.shifts.map((shift) => (
              <UpcomingShiftRow
                key={shift.shiftId}
                shift={shift}
                status={<UpcomingStatusBadge status={shift.status} />}
              >
                <span className="truncate text-body2 font-bold text-navy-900">
                  {shift.position}
                </span>
              </UpcomingShiftRow>
            ))}
          </ShiftListCard>

          <ShiftListCard
            id="past-accepted"
            title="Past accepted"
            description="Accepted shifts that have started, by attendance."
            summary={<StatusCounts counts={accepted.counts} />}
            total={accepted.shifts.length}
            empty="No accepted shifts have started yet."
          >
            {accepted.shifts.map((shift) => (
              <HistoryRow key={shift.shiftId} shift={shift} />
            ))}
          </ShiftListCard>

          <ShiftListCard
            id="not-accepted"
            title="Not accepted"
            description="Offers the volunteer didn't accept, by how they ended, and shifts that started before their offer was sent."
            summary={<StatusCounts counts={notAccepted.counts} />}
            total={notAccepted.shifts.length}
            empty="No other offers."
          >
            {notAccepted.shifts.map((shift) => (
              <HistoryRow key={shift.shiftId} shift={shift} />
            ))}
          </ShiftListCard>
        </div>
      </div>
    </div>
  );
}
