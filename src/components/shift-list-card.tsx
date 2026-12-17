import Link from "next/link";
import type { ReactNode } from "react";
import { BsBoxArrowUpRight } from "react-icons/bs";
import type { Attendance, ShiftLocation } from "@/generated/prisma/enums";
import {
  formatShiftDay,
  formatShiftTimes,
  historyStatusLabel,
  shiftDateParts,
  UPCOMING_STATUS_LABELS,
  type UpcomingStatus,
} from "@/lib/shift-history";
import { shiftCalendarHref } from "@/lib/shifts";

/** What every row needs to show a shift and link to it on the Schedule. */
export type ShiftListItem = {
  shiftId: string;
  startTime: Date;
  endTime: Date;
  allDay: boolean;
  location: ShiftLocation;
};

/**
 * A box listing the first few shifts of a longer list, e.g. a volunteer's or a
 * position's Upcoming shifts or History. The whole box links to `href`, the
 * full list; the rows' own links (Open in calendar) still work on their own.
 * `total` is how many shifts the full list holds, so the box can say when it
 * shows only some of them.
 */
export default function ShiftListCard({
  title,
  href,
  shown,
  total,
  noun,
  linkPlacement,
  empty,
  children,
}: {
  title: string;
  href: string;
  /** How many rows `children` holds */
  shown: number;
  total: number;
  /** What the rows are, for the View all link, e.g. "upcoming shifts" */
  noun: string;
  /** Beside the heading (History) or below the rows (Upcoming shifts) */
  linkPlacement: "header" | "footer";
  /** Shown instead of the rows when there are none */
  empty: string;
  /** `UpcomingShiftRow`s or `PastShiftRow`s */
  children: ReactNode;
}) {
  const hidden = total - shown;
  const viewAll = (
    <Link
      href={href}
      // Stretched over the whole box, so clicking anywhere in it opens the
      // full list.
      className="shrink-0 rounded text-body2 text-navy-600 outline-none group-hover/card:text-navy-900 group-hover/card:underline after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-navy-700"
    >
      {hidden > 0 ? `View all ${total} ${noun}` : `View all ${noun}`}
    </Link>
  );

  return (
    <section
      aria-label={title}
      className="group/card relative flex flex-col gap-2 rounded-lg border border-sandstone-300 bg-white p-4.5 transition-colors hover:border-sandstone-500"
    >
      <div className="flex items-center gap-2">
        <h3 className="text-h6 text-navy-900">{title}</h3>
        <span className="flex-1 text-body2 text-navy-600">{total}</span>
        {linkPlacement === "header" && viewAll}
      </div>
      {shown === 0 ? (
        <p className="border-t border-sandstone-300 pt-3 text-body2 text-sandstone-600">
          {empty}
        </p>
      ) : (
        <ul className="flex flex-col">{children}</ul>
      )}
      {(linkPlacement === "footer" || hidden > 0) && (
        <div className="flex items-center gap-3 px-2.5 pt-1">
          {hidden > 0 && (
            <span className="text-body2 text-navy-600">
              Showing {shown} of {total}
            </span>
          )}
          {linkPlacement === "footer" && viewAll}
        </div>
      )}
    </section>
  );
}

/** Opens a shift's popup on the Schedule. Sits above its box's own link. */
function OpenInCalendarLink({ shift }: { shift: ShiftListItem }) {
  return (
    <Link
      href={shiftCalendarHref({
        id: shift.shiftId,
        startTime: shift.startTime,
        allDay: shift.allDay,
      })}
      className="relative z-10 flex shrink-0 items-center gap-1 rounded px-1 py-0.5 text-[11px] whitespace-nowrap text-navy-700 transition-colors hover:bg-navy-200 hover:text-navy-900 focus-visible:outline-2 focus-visible:outline-navy-700"
    >
      Open in calendar
      <BsBoxArrowUpRight aria-hidden className="size-2.5" />
    </Link>
  );
}

/** The day of a shift, stacked: "TUE", "27", "Jan". */
function ShiftDateBlock({ startTime }: { startTime: Date }) {
  const { weekday, day, month } = shiftDateParts(startTime);
  return (
    <div className="flex w-10 shrink-0 flex-col items-center">
      <span className="text-[11px] tracking-[0.05em] text-navy-600 uppercase">
        {weekday}
      </span>
      <span className="text-h6 text-navy-900">{day}</span>
      <span className="text-[11px] text-navy-600">{month}</span>
    </div>
  );
}

/**
 * A shift that hasn't started, as a block: its day, its times and location,
 * then `children` below (e.g. the position, or the volunteers on it). `tag`
 * follows the times, e.g. how the shift repeats. `status` sits before the
 * calendar link, e.g. an `UpcomingStatusBadge`.
 */
export function UpcomingShiftRow({
  shift,
  tag,
  status,
  children,
}: {
  shift: ShiftListItem;
  tag?: ReactNode;
  status?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="flex min-h-18.5 items-center justify-between gap-4 border-t border-sandstone-300 py-2.5 pl-4">
      <div className="flex min-w-0 items-center gap-4">
        <ShiftDateBlock startTime={shift.startTime} />
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="text-body2 whitespace-nowrap text-navy-900">
              {formatShiftTimes(shift)} · {shift.location}
            </span>
            {tag}
          </div>
          {children}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {status}
        <OpenInCalendarLink shift={shift} />
      </div>
    </li>
  );
}

/** A small uppercase label, coloured by `className` (its tone). */
function Badge({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`rounded border px-1 py-0.5 text-[11px] leading-none tracking-[0.05em] whitespace-nowrap uppercase ${className}`}
    >
      {children}
    </span>
  );
}

const ATTENDANCE_BADGE_CLASSES: Record<Attendance, string> = {
  ATTENDED: "border-green-400 bg-green-200 text-green-700",
  NO_SHOW: "border-red-400 bg-red-200 text-red-700",
  EXCUSED: "border-yellow-500 bg-yellow-200 text-yellow-900",
  UNMARKED: "border-sandstone-500 bg-sandstone-200 text-sandstone-800",
};

/** An accepted shift's attendance, e.g. "SHOWED UP" in green. */
export function AttendanceBadge({ attendance }: { attendance: Attendance }) {
  return (
    <Badge className={ATTENDANCE_BADGE_CLASSES[attendance]}>
      {historyStatusLabel("ACCEPTED", attendance)}
    </Badge>
  );
}

const UPCOMING_STATUS_BADGE_CLASSES: Record<UpcomingStatus, string> = {
  ACCEPTED: "border-green-400 bg-green-200 text-green-700",
  PENDING: "border-yellow-500 bg-yellow-200 text-yellow-900",
};

/** Where an upcoming offer stands: "ACCEPTED" or "AWAITING REPLY". */
export function UpcomingStatusBadge({ status }: { status: UpcomingStatus }) {
  return (
    <Badge className={UPCOMING_STATUS_BADGE_CLASSES[status]}>
      {UPCOMING_STATUS_LABELS[status]}
    </Badge>
  );
}

/**
 * A shift that has started, on one line: its day, times and location, then
 * `children` in bold (e.g. the position, or the volunteer), then `status`
 * (e.g. an `AttendanceBadge`).
 */
export function PastShiftRow({
  shift,
  status,
  children,
}: {
  shift: ShiftListItem;
  status?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="flex items-center justify-between gap-4 border-t border-sandstone-300 py-2 text-body2 text-navy-900">
      <div className="flex min-w-0 items-center gap-4">
        <span className="min-w-76 shrink-0 whitespace-nowrap">
          {formatShiftDay(shift.startTime)} · {formatShiftTimes(shift)} ·{" "}
          {shift.location}
        </span>
        <span className="truncate font-bold">{children}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {status}
        <OpenInCalendarLink shift={shift} />
      </div>
    </li>
  );
}
