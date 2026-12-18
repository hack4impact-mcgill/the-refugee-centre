import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BsArrowLeft, BsPencilSquare } from "react-icons/bs";
import CountryFlag from "@/components/country-flag";
import DetailCard, { ChipList, DetailField } from "@/components/detail-card";
import NoShowLimitBadge from "@/components/no-show-limit-badge";
import ShiftListCard, {
  AttendanceBadge,
  PastShiftRow,
  UpcomingShiftRow,
  UpcomingStatusBadge,
} from "@/components/shift-list-card";
import { DayOfWeek } from "@/generated/prisma/enums";
import { phoneCountry } from "@/lib/phone";
import type { AvailabilityWindow } from "@/lib/ranking/types";
import { shiftHistoryHref } from "@/lib/shift-history";
import { formatDayName, formatPhone, formatTimeRange } from "@/lib/volunteers";
import {
  getVolunteerProfile,
  getVolunteerShiftPreview,
} from "@/lib/volunteers.server";

export const metadata: Metadata = {
  title: "Volunteer profile | The Refugee Centre",
};

/** How many shifts the Upcoming shifts and History boxes show */
const PREVIEW_LIMIT = 5;

const editLinkClassName =
  "flex shrink-0 items-center gap-2 rounded-lg border border-navy-900 px-2.5 py-2 text-body1 text-navy-900 transition-colors hover:bg-navy-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-700";

const shiftsLinkClassName =
  "underline decoration-sandstone-400 underline-offset-2 hover:decoration-navy-900";

/** The week, one row per day, with each window as a time chip. */
/** `null` means the volunteer never said, which shows as an empty field. */
function formatYesNo(value: boolean | null) {
  return value === null ? null : value ? "Yes" : "No";
}

function AvailabilitySchedule({ windows }: { windows: AvailabilityWindow[] }) {
  return (
    <ul className="flex flex-col divide-y divide-sandstone-300 border-t border-sandstone-300">
      {Object.values(DayOfWeek).map((day) => {
        const dayWindows = windows
          .filter((window) => window.day === day)
          .sort((a, b) => a.startMinute - b.startMinute);
        return (
          <li key={day} className="flex min-h-10 items-center gap-4 py-1.5">
            <span className="w-24 shrink-0 text-body2 font-bold text-navy-900">
              {formatDayName(day)}
            </span>
            {dayWindows.length === 0 ? (
              <span className="text-body2 text-sandstone-600">Unavailable</span>
            ) : (
              <span className="flex flex-wrap gap-1.5">
                {dayWindows.map((window) => (
                  <span
                    key={window.startMinute}
                    className="rounded-full bg-navy-200 px-2.5 py-0.5 text-body2 whitespace-nowrap text-navy-900"
                  >
                    {formatTimeRange(window)}
                  </span>
                ))}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default async function VolunteerProfilePage({
  params,
}: PageProps<"/volunteers/[id]">) {
  const { id } = await params;
  const volunteer = await getVolunteerProfile(id);
  if (!volunteer) notFound();
  const { upcoming, history } = await getVolunteerShiftPreview(
    volunteer.id,
    PREVIEW_LIMIT,
  );

  return (
    <div className="flex min-h-full flex-col">
      <header className="border-b border-[#b2b2b2] px-8 pt-8 pb-4">
        <h1 className="text-h4">Volunteers</h1>
      </header>

      <div className="flex flex-col gap-4 px-8 pt-5 pb-8">
        <Link
          href="/volunteers"
          className="flex w-fit items-center gap-1 rounded px-1 py-0.5 text-body2 text-navy-700 transition-colors hover:bg-sandstone-200 hover:text-navy-900"
        >
          <BsArrowLeft aria-hidden className="size-4" />
          All volunteers
        </Link>

        <div className="flex items-center justify-between gap-4 py-4">
          <h2 className="truncate text-h4 text-navy-900">{volunteer.name}</h2>
          <Link
            href={`/volunteers/${volunteer.id}/edit`}
            className={editLinkClassName}
          >
            <BsPencilSquare aria-hidden className="size-5" />
            Edit profile
          </Link>
        </div>

        <div className="flex flex-col items-start gap-5 lg:flex-row">
          <div className="flex w-full shrink-0 flex-col gap-4 lg:w-[600px]">
            <DetailCard title="Details">
              <dl className="flex flex-col gap-3">
                <DetailField label="Email" value={volunteer.email} />
                <DetailField
                  label="Phone number"
                  value={
                    volunteer.phone && (
                      <span className="flex items-center gap-2">
                        <CountryFlag country={phoneCountry(volunteer.phone)} />
                        {formatPhone(volunteer.phone)}
                      </span>
                    )
                  }
                />
                <div className="grid grid-cols-3 gap-4">
                  <DetailField label="Status" value={volunteer.status} />
                  <DetailField label="Gender" value={volunteer.gender} />
                  <DetailField label="Frequency" value={volunteer.frequency} />
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <DetailField
                    label="Driver's license"
                    value={formatYesNo(volunteer.license)}
                  />
                  <DetailField label="Car" value={formatYesNo(volunteer.car)} />
                </div>
                <DetailField
                  label="Spoken languages"
                  value={
                    volunteer.languages.length > 0 && (
                      <ChipList items={volunteer.languages} />
                    )
                  }
                />
                <DetailField
                  label="Positions"
                  value={
                    volunteer.positions.length > 0 && (
                      <ChipList
                        items={volunteer.positions.map(({ name }) => name)}
                      />
                    )
                  }
                />
                <div className="grid grid-cols-3 gap-4">
                  <DetailField
                    label="Shifts attended"
                    value={
                      <Link
                        href={shiftHistoryHref(volunteer.id, "past-accepted")}
                        className={shiftsLinkClassName}
                      >
                        {volunteer.attendedShifts}
                      </Link>
                    }
                  />
                  <DetailField
                    label="No-shows"
                    value={
                      <span className="flex flex-wrap items-center gap-x-1">
                        <Link
                          href={shiftHistoryHref(volunteer.id, "past-accepted")}
                          className={shiftsLinkClassName}
                        >
                          {volunteer.noShows}
                        </Link>
                        <NoShowLimitBadge noShows={volunteer.noShows} />
                      </span>
                    }
                  />
                  <DetailField
                    label="Offers not accepted"
                    value={
                      <Link
                        href={shiftHistoryHref(volunteer.id, "not-accepted")}
                        className={shiftsLinkClassName}
                      >
                        {volunteer.notAcceptedShifts}
                      </Link>
                    }
                  />
                </div>
                <DetailField label="Notes" value={volunteer.notes} />
              </dl>
            </DetailCard>

            <DetailCard
              title="Availability"
              link={{
                href: `/volunteers/${volunteer.id}/availability`,
                label: "Edit availability",
              }}
            >
              <AvailabilitySchedule windows={volunteer.availability} />
            </DetailCard>
          </div>

          <div className="flex w-full min-w-0 flex-1 flex-col gap-4">
            <ShiftListCard
              title="Upcoming shifts"
              total={upcoming.total}
              empty="No shifts coming up."
              link={{
                href: shiftHistoryHref(volunteer.id, "upcoming"),
                shown: upcoming.shifts.length,
                noun: "upcoming shifts",
                placement: "footer",
              }}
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
              title="History"
              total={history.total}
              empty="No accepted shifts have started yet."
              link={{
                href: shiftHistoryHref(volunteer.id, "past-accepted"),
                shown: history.shifts.length,
                noun: "past shifts",
                placement: "header",
              }}
            >
              {history.shifts.map((shift) => (
                <PastShiftRow
                  key={shift.shiftId}
                  shift={shift}
                  status={<AttendanceBadge attendance={shift.attendance} />}
                >
                  {shift.position}
                </PastShiftRow>
              ))}
            </ShiftListCard>
          </div>
        </div>
      </div>
    </div>
  );
}
