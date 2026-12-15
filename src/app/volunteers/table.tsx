"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { BsPlusCircleFill } from "react-icons/bs";
import ConfirmDialog from "@/components/confirm-dialog";
import ActiveFilters from "@/components/active-filters";
import type { ColumnFilter } from "@/components/column-header-menu";
import DataTable, { type DataTableColumn } from "@/components/data-table";
import SelectionBanner from "@/components/selection-banner";
import TableToolbar, {
  toolbarButtonClassName,
  toolbarPrimaryButtonClassName,
} from "@/components/table-toolbar";
import NoShowLimitBadge from "@/components/no-show-limit-badge";
import { toast } from "@/components/toast";
import { Language } from "@/generated/prisma/enums";
import type { VolunteerRecord } from "@/lib/schemas/volunteer";
import {
  shiftHistoryHref,
  type ShiftHistoryGroupId,
} from "@/lib/shift-history";
import { formatAvailabilityWindow, formatPhone } from "@/lib/volunteers";
import { deleteVolunteers } from "./actions";

/**
 * A shift count that opens the volunteer's shift history at the group where
 * those shifts start.
 */
function ShiftHistoryLink({
  volunteer,
  count,
  noun,
  group,
}: {
  volunteer: VolunteerRecord;
  count: number;
  /** What's counted, for screen readers: singular and plural. */
  noun: [string, string];
  group: ShiftHistoryGroupId;
}) {
  return (
    <Link
      href={shiftHistoryHref(volunteer.id, group)}
      aria-label={`${count} ${noun[count === 1 ? 0 : 1]}, view shift history for ${volunteer.name}`}
      className="text-navy-900 underline decoration-sandstone-400 underline-offset-2 hover:decoration-navy-900"
    >
      {count}
    </Link>
  );
}

type VolunteersTableProps = {
  initialVolunteers: VolunteerRecord[];
  positionNames: string[];
};

type FilterField =
  | "name"
  | "status"
  | "gender"
  | "frequency"
  | "license"
  | "car"
  | "languages"
  | "positions";
type SelectedFilters = Record<FilterField, string[]>;

const NO_FILTERS: SelectedFilters = {
  name: [],
  status: [],
  gender: [],
  frequency: [],
  license: [],
  car: [],
  languages: [],
  positions: [],
};

const LANGUAGES = Object.values(Language).sort((a, b) => a.localeCompare(b));
const formatOptionalBoolean = (value: boolean | null) =>
  value === null ? "Not specified" : value ? "Yes" : "No";

const FILTER_CHIP_LABELS: Record<FilterField, string> = {
  name: "Name",
  status: "Status",
  gender: "Gender",
  frequency: "Frequency",
  license: "Driver's License",
  car: "Car",
  languages: "Spoken Language",
  positions: "Position",
};

const buildColumns = (
  filterFor: (field: FilterField, options?: string[]) => ColumnFilter,
  positionNames: string[],
): DataTableColumn<VolunteerRecord>[] => [
  {
    label: "Name",
    width: "w-[117px]",
    // The row opens the profile on click; this link is the same for keyboards.
    render: (v) => (
      <Link href={`/volunteers/${v.id}`} className="hover:underline">
        {v.name}
      </Link>
    ),
    sortValue: (v) => v.name,
    filter: filterFor("name"),
  },
  {
    label: "Email",
    width: "w-[198.67px]",
    render: (v) => v.email,
    sortValue: (v) => v.email,
  },
  {
    label: "Phone Number",
    width: "w-[133px]",
    render: (v) => formatPhone(v.phone),
    sortValue: (v) => v.phone,
  },
  {
    label: "Status",
    width: "w-[120px]",
    render: (v) => v.status,
    sortValue: (v) => v.status,
    filter: filterFor("status"),
  },
  {
    label: "Gender",
    width: "w-[120px]",
    render: (v) => v.gender,
    sortValue: (v) => v.gender,
    filter: filterFor("gender"),
  },
  {
    label: "Frequency",
    width: "w-[120px]",
    render: (v) => v.frequency,
    sortValue: (v) => v.frequency,
    filter: filterFor("frequency"),
  },
  {
    label: "Driver's License",
    width: "w-[149px]",
    render: (v) => formatOptionalBoolean(v.license),
    sortValue: (v) => formatOptionalBoolean(v.license),
    filter: filterFor("license", ["Yes", "No", "Not specified"]),
  },
  {
    label: "Car",
    width: "w-[100px]",
    render: (v) => formatOptionalBoolean(v.car),
    sortValue: (v) => formatOptionalBoolean(v.car),
    filter: filterFor("car", ["Yes", "No", "Not specified"]),
  },
  {
    label: "Spoken Languages",
    width: "w-[156px]",
    render: (v) => v.languages.join(", "),
    filter: filterFor("languages", LANGUAGES),
  },
  {
    label: "Positions",
    width: "w-[198.67px]",
    render: (v) => v.positions.map((position) => position.name).join(", "),
    filter: filterFor("positions", positionNames),
  },
  {
    label: "# Attended",
    width: "w-[149px]",
    render: (v) => (
      <ShiftHistoryLink
        volunteer={v}
        count={v.attendedShifts}
        noun={["shift attended", "shifts attended"]}
        group="past-accepted"
      />
    ),
    sortValue: (v) => v.attendedShifts,
  },
  {
    label: "# No-Shows",
    width: "w-[149px]",
    render: (v) => (
      <>
        <ShiftHistoryLink
          volunteer={v}
          count={v.noShows}
          noun={["no-show", "no-shows"]}
          group="past-accepted"
        />
        <NoShowLimitBadge noShows={v.noShows} />
      </>
    ),
    sortValue: (v) => v.noShows,
  },
  {
    label: "# Not Accepted",
    width: "w-[149px]",
    render: (v) => (
      <ShiftHistoryLink
        volunteer={v}
        count={v.notAcceptedShifts}
        noun={["offer not accepted", "offers not accepted"]}
        group="not-accepted"
      />
    ),
    sortValue: (v) => v.notAcceptedShifts,
  },
  {
    label: "Availability",
    width: "w-[149px]",
    render: (v) => v.availability.map(formatAvailabilityWindow).join(", "),
  },
  {
    label: "Notes",
    width: "w-[198.67px]",
    render: (v) => v.notes,
    sortValue: (v) => v.notes,
  },
];

const includesIgnoringCase = (values: string[], value: string) =>
  values.some((current) => current.toLowerCase() === value.toLowerCase());

function matchesFilters(
  volunteer: VolunteerRecord,
  searchQuery: string,
  filters: SelectedFilters,
) {
  const volunteerName = volunteer.name.toLowerCase();
  const volunteerPositions = volunteer.positions.map(({ name }) => name);

  const matchesSearch = volunteerName.includes(
    searchQuery.toLowerCase().trim(),
  );
  const matchesName =
    filters.name.length === 0 ||
    filters.name.some((name) => volunteerName.includes(name.toLowerCase()));
  const matchesStatus =
    filters.status.length === 0 ||
    filters.status.some((status) =>
      (volunteer.status ?? "").toLowerCase().includes(status.toLowerCase()),
    );
  const matchesGender =
    filters.gender.length === 0 ||
    filters.gender.some((gender) =>
      (volunteer.gender ?? "").toLowerCase().includes(gender.toLowerCase()),
    );
  const matchesFrequency =
    filters.frequency.length === 0 ||
    filters.frequency.some((frequency) =>
      (volunteer.frequency ?? "")
        .toLowerCase()
        .includes(frequency.toLowerCase()),
    );
  const matchesLicense =
    filters.license.length === 0 ||
    filters.license.includes(formatOptionalBoolean(volunteer.license));
  const matchesCar =
    filters.car.length === 0 ||
    filters.car.includes(formatOptionalBoolean(volunteer.car));
  // A volunteer matches when they have at least one selected value.
  const matchesLanguages =
    filters.languages.length === 0 ||
    filters.languages.some((language) =>
      includesIgnoringCase(volunteer.languages, language),
    );
  const matchesPositions =
    filters.positions.length === 0 ||
    filters.positions.some((position) =>
      includesIgnoringCase(volunteerPositions, position),
    );

  return (
    matchesSearch &&
    matchesName &&
    matchesStatus &&
    matchesGender &&
    matchesFrequency &&
    matchesLicense &&
    matchesCar &&
    matchesLanguages &&
    matchesPositions
  );
}

export default function VolunteersTable({
  initialVolunteers,
  positionNames,
}: VolunteersTableProps) {
  const [volunteers, setVolunteers] = useState(initialVolunteers);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, startDeleting] = useTransition();
  const [selectedFilters, setSelectedFilters] =
    useState<SelectedFilters>(NO_FILTERS);

  const filteredVolunteers = volunteers.filter((volunteer) =>
    matchesFilters(volunteer, searchQuery, selectedFilters),
  );

  const [isExporting, setIsExporting] = useState(false);

  // The selection only ever holds visible rows, so the banner count and the
  // delete never include volunteers the search or filters hide.
  const applySearchAndFilters = (query: string, filters: SelectedFilters) => {
    setSearchQuery(query);
    setSelectedFilters(filters);
    const stillVisible = new Set(
      volunteers
        .filter((volunteer) => matchesFilters(volunteer, query, filters))
        .map((volunteer) => volunteer.id),
    );
    setSelectedIds((prev) => prev.filter((id) => stillVisible.has(id)));
  };

  const handleToggleFilter = (field: FilterField, value: string) => {
    const values = selectedFilters[field];
    applySearchAndFilters(searchQuery, {
      ...selectedFilters,
      [field]: values.includes(value)
        ? values.filter((item) => item !== value)
        : [...values, value],
    });
  };

  const handleSearch = (query: string) =>
    applySearchAndFilters(query, selectedFilters);

  const filterFor = (field: FilterField, options?: string[]): ColumnFilter => ({
    options,
    selected: selectedFilters[field],
    onToggle: (value) => handleToggleFilter(field, value),
    onClear: () =>
      applySearchAndFilters(searchQuery, { ...selectedFilters, [field]: [] }),
  });

  const hasFilters = Object.values(selectedFilters).some(
    (values) => values.length > 0,
  );

  // Deletes on the server first; rows only leave the table once that succeeds.
  const handleConfirmDelete = () => {
    const ids = selectedIds;
    const deleted = volunteers.filter((volunteer) =>
      ids.includes(volunteer.id),
    );

    startDeleting(async () => {
      const result = await deleteVolunteers(ids);
      if (result.status === "error") {
        toast.error(result.message);
        return;
      }

      setVolunteers((prev) =>
        prev.filter((volunteer) => !ids.includes(volunteer.id)),
      );
      setSelectedIds([]);
      setShowDeleteModal(false);
      toast.success(
        deleted.length === 1
          ? `${deleted[0].name} was deleted`
          : `${deleted.length} volunteers were deleted`,
      );
    });
  };

  const handleExport = async () => {
    setIsExporting(true);

    try {
      // exportAll is true if there are no filters, and no selection
      const exportAll =
        selectedIds.length === 0 && searchQuery.trim() === "" && !hasFilters;

      const volunteerIds =
        selectedIds.length > 0
          ? selectedIds
          : exportAll
            ? []
            : filteredVolunteers.map((volunteer) => volunteer.id);

      const response = await fetch("/api/volunteers/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ volunteerIds, exportAll }),
      });

      if (!response.ok) throw new Error("Failed to export volunteers");

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = url;
      link.download = "volunteers.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();

      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error("Failed to export volunteers");
    } finally {
      setIsExporting(false);
    }
  };

  const isSingle = selectedIds.length === 1;

  return (
    <div className="relative flex-1 w-full">
      <TableToolbar
        onSearch={handleSearch}
        actions={
          <>
            <button
              type="button"
              className={toolbarButtonClassName}
              onClick={handleExport}
              disabled={isExporting}
            >
              {isExporting ? "Exporting..." : "Export"}
            </button>
            <Link
              href="/volunteers/new"
              className={toolbarPrimaryButtonClassName}
            >
              <BsPlusCircleFill className="w-[22px] h-[22px] shrink-0" />
              <span>Add profile</span>
            </Link>
          </>
        }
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
              onClearAll={() => applySearchAndFilters(searchQuery, NO_FILTERS)}
            />
          )
        }
      />

      <DataTable
        rows={filteredVolunteers}
        columns={buildColumns(filterFor, positionNames)}
        getRowId={(volunteer) => volunteer.id}
        getRowHref={(volunteer) => `/volunteers/${volunteer.id}`}
        selection={{
          selectedIds,
          onChange: setSelectedIds,
          selectAllLabel: "Select all volunteers",
          getRowLabel: (volunteer) => `Select ${volunteer.name}`,
        }}
      />

      <SelectionBanner
        selectedCount={selectedIds.length}
        onDelete={() => setShowDeleteModal(true)}
      />
      <ConfirmDialog
        isOpen={showDeleteModal}
        variant="danger"
        title={isSingle ? "Delete this profile?" : "Delete these profiles?"}
        message={`Are you sure you want to delete ${
          isSingle ? "this profile" : `these ${selectedIds.length} profiles`
        }? This action cannot be reversed.`}
        confirmLabel={isSingle ? "Yes, delete profile" : "Yes, delete profiles"}
        pendingLabel="Deleting…"
        pending={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setShowDeleteModal(false)}
      />
    </div>
  );
}
