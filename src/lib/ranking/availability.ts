import { shiftTimeRanges } from "./time";
import type { AvailabilityWindow, RankingShift } from "./types";

/** Back-to-back windows count as one, so 9-11 and 11-13 cover a 10-12 shift. */
export function isCovered(
  range: AvailabilityWindow,
  windows: AvailabilityWindow[],
) {
  let reach = range.startMinute;
  for (const window of windows
    .filter(({ day }) => day === range.day)
    .sort((a, b) => a.startMinute - b.startMinute)) {
    if (window.startMinute > reach) break;
    reach = Math.max(reach, window.endMinute);
  }
  return reach >= range.endMinute;
}

/**
 * The parts of each local day a volunteer must be available for to fit the
 * shift. None for an all-day shift: availability is by time of day, which it
 * doesn't have.
 */
export function availabilityRanges(
  shift: Pick<RankingShift, "startTime" | "endTime" | "allDay">,
  timeZone: string,
): AvailabilityWindow[] {
  return shift.allDay ? [] : shiftTimeRanges(shift, timeZone);
}
