"use client";

import { useState } from "react";
import { BsPencilFill, BsPlusCircleFill } from "react-icons/bs";
import DataTable, { type DataTableColumn } from "@/components/data-table";
import TableToolbar, {
  toolbarPrimaryButtonClassName,
} from "@/components/table-toolbar";
import { RANKING_CONFIG } from "@/lib/ranking/config";
import type { PositionRecord } from "@/lib/schemas/position";
import PositionDialog from "./position-dialog";

// Rendered on the server and in the browser, so the time zone must be fixed.
const dateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: RANKING_CONFIG.timeZone,
  year: "numeric",
  month: "short",
  day: "numeric",
});

function buildColumns(
  onEdit: (position: PositionRecord) => void,
): DataTableColumn<PositionRecord>[] {
  return [
    {
      label: "Name",
      width: "w-[280px]",
      render: (p) => p.name,
      sortValue: (p) => p.name,
    },
    {
      label: "Volunteers",
      width: "w-[140px]",
      render: (p) => p.volunteerCount,
      sortValue: (p) => p.volunteerCount,
    },
    {
      label: "Shifts",
      width: "w-[140px]",
      render: (p) => p.shiftCount,
      sortValue: (p) => p.shiftCount,
    },
    {
      label: "Created",
      width: "w-[160px]",
      render: (p) => dateFormat.format(new Date(p.createdAt)),
      sortValue: (p) => p.createdAt,
    },
    {
      label: "Actions",
      width: "w-[120px]",
      render: (p) => (
        <button
          type="button"
          onClick={() => onEdit(p)}
          aria-label={`Rename ${p.name}`}
          className="flex cursor-pointer items-center gap-1.5 rounded px-1 text-navy-900 underline decoration-sandstone-400 underline-offset-2 hover:decoration-navy-900"
        >
          <BsPencilFill aria-hidden className="size-3 shrink-0" />
          Rename
        </button>
      ),
    },
  ];
}

type DialogState = null | { mode: "add" } | { mode: "edit"; id: string };

export default function PositionsTable({
  positions,
}: {
  positions: PositionRecord[];
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [dialog, setDialog] = useState<DialogState>(null);

  const query = searchQuery.toLowerCase().trim();
  const visiblePositions = positions.filter((p) =>
    p.name.toLowerCase().includes(query),
  );
  const editing =
    dialog?.mode === "edit"
      ? positions.find(({ id }) => id === dialog.id)
      : undefined;

  return (
    <div className="flex-1 w-full">
      <TableToolbar
        onSearch={setSearchQuery}
        actions={
          <button
            type="button"
            onClick={() => setDialog({ mode: "add" })}
            className={toolbarPrimaryButtonClassName}
          >
            <BsPlusCircleFill className="w-[22px] h-[22px] shrink-0" />
            <span>Add position</span>
          </button>
        }
      />

      <DataTable
        rows={visiblePositions}
        columns={buildColumns((p) => setDialog({ mode: "edit", id: p.id }))}
        getRowId={(p) => p.id}
      />

      {visiblePositions.length === 0 && (
        <p className="px-8 py-6 text-body2 text-sandstone-600">
          {positions.length === 0
            ? "No positions yet. Add one to assign it to volunteers and shifts."
            : "No positions match your search."}
        </p>
      )}

      {dialog && (
        <PositionDialog
          key={dialog.mode === "edit" ? dialog.id : "new"}
          position={editing}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
