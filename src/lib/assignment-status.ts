import type { AssignmentStatus } from "@/generated/prisma/enums";

/**
 * Statuses that hold one of a shift's spots: assigned (offer not sent yet),
 * offered and awaiting a reply, or accepted. A shift's preferred number of
 * volunteers can't go below how many it has.
 */
export const ACTIVE_STATUSES = [
  "ASSIGNED",
  "PENDING",
  "ACCEPTED",
] as const satisfies AssignmentStatus[];

export type ActiveStatus = (typeof ACTIVE_STATUSES)[number];

export function isActive(status: AssignmentStatus): status is ActiveStatus {
  return (ACTIVE_STATUSES as readonly AssignmentStatus[]).includes(status);
}
