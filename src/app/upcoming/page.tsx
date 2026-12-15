import type { Metadata } from "next";
import { getUpcomingShiftsTableData } from "@/lib/volunteers.server";
import UpcomingShiftsTable from "./table";

export const metadata: Metadata = {
  title: "Upcoming Shifts | The Refugee Centre",
};

export default async function UpcomingShiftsPage() {
  const { rows, positionNames } = await getUpcomingShiftsTableData();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-b border-[#b2b2b2] px-8 pt-8 pb-4">
        <h1 className="text-h4">Upcoming Shifts</h1>
      </header>

      <UpcomingShiftsTable rows={rows} positionNames={positionNames} />
    </div>
  );
}
