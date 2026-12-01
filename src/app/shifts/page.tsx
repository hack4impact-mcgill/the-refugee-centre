import type { Metadata } from "next";
import { getVolunteerOptions } from "@/lib/assignments.server";
import { getPositionOptions } from "@/lib/positions.server";
import Schedule from "./schedule";

export const metadata: Metadata = {
  title: "Shift Management | The Refugee Centre",
};

export default async function ShiftManagementPage() {
  const [positions, volunteers] = await Promise.all([
    getPositionOptions(),
    getVolunteerOptions(),
  ]);

  return (
    <div className="flex min-h-full flex-col">
      <header className="border-b border-[#b2b2b2] px-8 pt-8 pb-4">
        <h1 className="text-h4">Schedule</h1>
      </header>

      <Schedule positions={positions} volunteers={volunteers} />
    </div>
  );
}
