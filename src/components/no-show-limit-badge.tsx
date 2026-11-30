import { RANKING_CONFIG } from "@/lib/ranking/config";
import { reachedNoShowLimit } from "@/lib/shift-history";

/**
 * Flags a volunteer who has reached the ranking's no-show limit, so isn't
 * offered new shifts. Renders nothing below the limit.
 */
export default function NoShowLimitBadge({ noShows }: { noShows: number }) {
  if (!reachedNoShowLimit(noShows)) return null;
  return (
    <span
      title={`${RANKING_CONFIG.maxNoShows} or more no-shows: not offered new shifts`}
      className="ml-2 rounded bg-red-200 px-1.5 py-0.5 text-xs font-medium text-red-700"
    >
      No offers
    </span>
  );
}
