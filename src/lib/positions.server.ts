import "server-only";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import type { PositionOption, PositionRecord } from "@/lib/schemas/position";
import { isSignedIn } from "@/lib/supabase/server";

/** Every position, alphabetically, for pickers and filters. */
export async function getPositionOptions(): Promise<PositionOption[]> {
  if (!(await isSignedIn())) redirect("/login");

  return prisma.position.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}

export async function getPositionTableData(): Promise<PositionRecord[]> {
  if (!(await isSignedIn())) redirect("/login");

  const positions = await prisma.position.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      createdAt: true,
      _count: { select: { volunteers: true, shifts: true } },
    },
  });

  return positions.map(({ _count, createdAt, ...position }) => ({
    ...position,
    createdAt: createdAt.toISOString(),
    volunteerCount: _count.volunteers,
    shiftCount: _count.shifts,
  }));
}
