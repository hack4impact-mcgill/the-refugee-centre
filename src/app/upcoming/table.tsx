"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ActiveFilters from "@/components/active-filters";
import type { ColumnFilter } from "@/components/column-header-menu";
import DataTable, { type DataTableColumn } from "@/components/data-table";
import { ShiftLocation } from "@/generated/prisma/enums";
import { formatShiftWhen, type UpcomingShiftRow } from "@/lib/shift-history";
import { shiftCalendarHref } from "@/lib/shifts";

type FilterField = "position" | "location";
type SelectedFilters = Record<FilterField, string[]>;

const NO_FILTERS: SelectedFilters = { position: [], location: [] };

const FILTER_CHIP_LABELS: Record<FilterField, string> = {
  position: "Position",
  location: "Location",
};

const LOCATIONS: string[] = Object.values(ShiftLocation);

/** The share of the volunteers needed who accepted, from 0 to 1. */
function acceptedShare({ accepted, volunteersNeeded }: UpcomingShiftRow) {
  return volunteersNeeded > 0 ? accepted / volunteersNeeded : 1;
}

/** Spots no volunteer holds (Unassigned spots) */
function openSpots({
  accepted,
  awaitingReply,
  notSent,
  volunteersNeeded,
}: UpcomingShiftRow) {
  return Math.max(volunteersNeeded - accepted - awaitingReply - notSent, 0);
}

const buildColumns = (
  filterFor: (field: FilterField, options: string[]) => ColumnFilter,
  positionNames: string[],
): DataTableColumn<UpcomingShiftRow>[] => [
  {
    label: "Position",
    width: "w-[214px]",
    // The whole row opens the shift; this link is for keyboard users.
    render: (r) => (
      <Link href={shiftCalendarHref(r)} className="hover:underline">
        {r.position}
      </Link>
    ),
    sortValue: (r) => r.position,
    filter: filterFor("position", positionNames),
  },
  {
    label: "Shift Date",
    width: "w-[300px]",
    render: formatShiftWhen,
    sortValue: (r) => r.startTime.getTime(),
  },
  {
    label: "Location",
    width: "w-[140px]",
    render: (r) => r.location,
    sortValue: (r) => r.location,
    filter: filterFor("location", LOCATIONS),
  },
  {
    label: "Accepted",
    width: "w-[140px]",
    render: (r) => `${r.accepted} / ${r.volunteersNeeded}`,
    // As a fraction, so ascending puts the least confirmed shifts first.
    sortValue: acceptedShare,
  },
  {
    label: "Open spots",
    width: "w-[140px]",
    render: openSpots,
    sortValue: openSpots,
  },
  {
    label: "Awaiting reply",
    width: "w-[160px]",
    render: (r) => r.awaitingReply,
    sortValue: (r) => r.awaitingReply,
  },
  {
    label: "Not sent",
    width: "w-[140px]",
    render: (r) => r.notSent,
    sortValue: (r) => r.notSent,
  },
];

function matchesFilters(row: UpcomingShiftRow, filters: SelectedFilters) {
  // A row matches a field when it has any of the selected values.
  const matchesPosition =
    filters.position.length === 0 || filters.position.includes(row.position);
  const matchesLocation =
    filters.location.length === 0 || filters.location.includes(row.location);

  return matchesPosition && matchesLocation;
}

type UpcomingShiftsTableProps = {
  /** Shown in this order until a column is sorted: soonest shift first. */
  rows: UpcomingShiftRow[];
  positionNames: string[];
};

export default function UpcomingShiftsTable({
  rows,
  positionNames,
}: UpcomingShiftsTableProps) {
  const router = useRouter();
  const [selectedFilters, setSelectedFilters] =
    useState<SelectedFilters>(NO_FILTERS);

  // The browser's Back button shows the page as it was when left, so reload the
  // counts, which may have changed on the calendar since.
  useEffect(() => {
    router.refresh();
  }, [router]);

  const visibleRows = rows.filter((row) =>
    matchesFilters(row, selectedFilters),
  );

  const handleToggleFilter = (field: FilterField, value: string) => {
    const values = selectedFilters[field];
    setSelectedFilters({
      ...selectedFilters,
      [field]: values.includes(value)
        ? values.filter((item) => item !== value)
        : [...values, value],
    });
  };

  const filterFor = (field: FilterField, options: string[]): ColumnFilter => ({
    options,
    selected: selectedFilters[field],
    onToggle: (value) => handleToggleFilter(field, value),
    onClear: () => setSelectedFilters({ ...selectedFilters, [field]: [] }),
  });

  const hasFilters = Object.values(selectedFilters).some(
    (values) => values.length > 0,
  );

  return (
    <div className="flex-1 w-full">
      {/* The filter row of `TableToolbar`, which this page has no search for */}
      {hasFilters && (
        <div className="flex items-center h-[40px] px-8 py-[6px] bg-sandstone-100 border-b border-sandstone-300">
          <ActiveFilters
            filters={(Object.keys(FILTER_CHIP_LABELS) as FilterField[]).map(
              (field) => ({
                label: FILTER_CHIP_LABELS[field],
                values: selectedFilters[field],
                onRemove: (value) => handleToggleFilter(field, value),
              }),
            )}
            onClearAll={() => setSelectedFilters(NO_FILTERS)}
          />
        </div>
      )}

      <DataTable
        rows={visibleRows}
        columns={buildColumns(filterFor, positionNames)}
        getRowId={(r) => r.id}
        getRowHref={shiftCalendarHref}
      />

      {visibleRows.length === 0 && (
        <p className="px-8 py-6 text-body2 text-sandstone-600">
          {rows.length === 0
            ? "No upcoming shifts."
            : "No shifts match your filters."}
        </p>
      )}
    </div>
  );
}
