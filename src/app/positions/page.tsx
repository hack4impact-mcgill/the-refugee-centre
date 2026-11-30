import type { Metadata } from "next";
import { getPositionTableData } from "@/lib/positions.server";
import PositionsTable from "./table";

export const metadata: Metadata = {
  title: "Positions | The Refugee Centre",
};

export default async function PositionsPage() {
  const positions = await getPositionTableData();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-b border-[#b2b2b2] px-8 pt-8 pb-4">
        <h1 className="text-h4">Positions</h1>
      </header>

      <PositionsTable positions={positions} />
    </div>
  );
}
