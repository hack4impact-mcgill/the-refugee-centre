import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BsArrowLeft } from "react-icons/bs";
import { getVolunteerAvailability } from "@/lib/volunteers.server";
import AvailabilityCalendar from "./availability-calendar";

export const metadata: Metadata = {
  title: "Volunteer availability | The Refugee Centre",
};

export default async function VolunteerAvailabilityPage({
  params,
}: PageProps<"/volunteers/[id]/availability">) {
  const volunteer = await getVolunteerAvailability((await params).id);
  if (!volunteer) notFound();

  return (
    <div className="flex min-h-full flex-col">
      <header className="border-b border-[#b2b2b2] px-8 pt-8 pb-4">
        <h1 className="text-h4">Volunteers</h1>
      </header>

      <AvailabilityCalendar
        volunteerId={volunteer.id}
        initialWindows={volunteer.availability}
        backLink={
          <Link
            href={`/volunteers/${volunteer.id}`}
            className="flex w-fit items-center gap-1 rounded px-1 py-0.5 text-body2 text-navy-700 transition-colors hover:bg-sandstone-200 hover:text-navy-900"
          >
            <BsArrowLeft aria-hidden className="size-4" />
            {volunteer.name}
          </Link>
        }
        title={`${volunteer.name}'s availability`}
      />
    </div>
  );
}
