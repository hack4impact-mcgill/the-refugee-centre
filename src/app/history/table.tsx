"use client";

import { useState } from "react";
import Link from "next/link";
import ActiveFilters from "@/components/active-filters";
import type { ColumnFilter } from "@/components/column-header-menu";
import DataTable, { type DataTableColumn } from "@/components/data-table";
import TableToolbar from "@/components/table-toolbar";
import {
  formatHours,
  formatShiftStart,
  HISTORY_STATUS_LABELS,
  type ShiftHistoryRow,
} from "@/lib/shift-history";

type FilterField = "position" | "status";
type SelectedFilters = Record<FilterField, string[]>;

const NO_FILTERS: SelectedFilters = { position: [], status: [] };

const FILTER_CHIP_LABELS: Record<FilterField, string> = {
  position: "Position",
  status: "Status",
};

const buildColumns = (
  filterFor: (field: FilterField, options: string[]) => ColumnFilter,
  positionNames: string[],
): DataTableColumn<ShiftHistoryRow>[] => [
  {
    label: "Name",
    width: "w-[214px]",
    render: (r) => (
      <Link href={`/volunteers/${r.volunteerId}`} className="hover:underline">
        {r.volunteerName}
      </Link>
    ),
    sortValue: (r) => r.volunteerName,
  },
  {
    label: "Position",
    width: "w-[214px]",
    render: (r) => r.position,
    sortValue: (r) => r.position,
    filter: filterFor("position", positionNames),
  },
  {
    label: "Shift Date",
    width: "w-[214px]",
    render: formatShiftStart,
    sortValue: (r) => r.startTime.getTime(),
  },
  {
    label: "Status",
    width: "w-[214px]",
    render: (r) => r.statusLabel,
    sortValue: (r) => r.statusLabel,
    filter: filterFor("status", HISTORY_STATUS_LABELS),
  },
  {
    label: "Hours",
    width: "w-[100px]",
    render: (r) => (r.hours === null ? "—" : formatHours(r.hours)),
    sortValue: (r) => r.hours,
  },
];

/** `nameQuery` is already lowercased and trimmed. */
function matchesFilters(
  row: ShiftHistoryRow,
  nameQuery: string,
  filters: SelectedFilters,
) {
  const matchesSearch =
    !nameQuery || row.volunteerName.toLowerCase().includes(nameQuery);
  // A row matches a field when it has any of the selected values.
  const matchesPosition =
    filters.position.length === 0 || filters.position.includes(row.position);
  const matchesStatus =
    filters.status.length === 0 || filters.status.includes(row.statusLabel);

  return matchesSearch && matchesPosition && matchesStatus;
}

type ShiftHistoryTableProps = {
  /**
   * Shown in this order until a column is sorted: Not Marked first, then the
   * rest, each newest shift first.
   */
  rows: ShiftHistoryRow[];
  positionNames: string[];
};

export default function ShiftHistoryTable({
  rows,
  positionNames,
}: ShiftHistoryTableProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFilters, setSelectedFilters] =
    useState<SelectedFilters>(NO_FILTERS);

  const nameQuery = searchQuery.toLowerCase().trim();
  const visibleRows = rows.filter((row) =>
    matchesFilters(row, nameQuery, selectedFilters),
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
      <TableToolbar
        onSearch={setSearchQuery}
        filters={
          hasFilters && (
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
          )
        }
      />

      <DataTable
        rows={visibleRows}
        columns={buildColumns(filterFor, positionNames)}
        getRowId={(r) => r.id}
      />

      {visibleRows.length === 0 && (
        <p className="px-8 py-6 text-body2 text-sandstone-600">
          {rows.length === 0
            ? "No past shifts yet."
            : "No shifts match your search and filters."}
        </p>
      )}
    </div>
  );
}
