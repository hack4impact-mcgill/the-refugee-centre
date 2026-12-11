"use client";

import DataTable, { type DataTableColumn } from "@/components/data-table";
import { formatShiftWhen, type UpcomingShiftRow } from "@/lib/shift-history";

const COLUMNS: DataTableColumn<UpcomingShiftRow>[] = [
  {
    label: "Position",
    width: "w-[214px]",
    render: (r) => r.position,
  },
  {
    label: "Shift Date",
    width: "w-[300px]",
    render: formatShiftWhen,
  },
  {
    label: "Location",
    width: "w-[140px]",
    render: (r) => r.location,
  },
  {
    label: "Accepted",
    width: "w-[140px]",
    render: (r) => `${r.accepted} / ${r.volunteersNeeded}`,
  },
  {
    label: "Awaiting reply",
    width: "w-[160px]",
    render: (r) => r.awaitingReply,
  },
  {
    label: "Not sent",
    width: "w-[140px]",
    render: (r) => r.notSent,
  },
];

type UpcomingShiftsTableProps = {
  /** Shown in this order until a column is sorted: soonest shift first. */
  rows: UpcomingShiftRow[];
  positionNames: string[];
};

export default function UpcomingShiftsTable({
  rows,
}: UpcomingShiftsTableProps) {
  return (
    <div className="flex-1 w-full">
      <DataTable rows={rows} columns={COLUMNS} getRowId={(r) => r.id} />

      {rows.length === 0 && (
        <p className="px-8 py-6 text-body2 text-sandstone-600">
          No upcoming shifts.
        </p>
      )}
    </div>
  );
}
