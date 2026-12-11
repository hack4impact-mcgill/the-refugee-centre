import {
  type CountryCode,
  parsePhoneNumberFromString,
} from "libphonenumber-js";
import type { AvailabilityWindow } from "@/lib/ranking/types";

/** The country a phone number is read as when it has no country code. */
export const DEFAULT_PHONE_COUNTRY: CountryCode = "CA";

/**
 * Formats a stored E.164 number for people to read: `+1 (514) 555-0101` for
 * North American numbers and e.g. `+44 7911 123456` for others. Anything that
 * doesn't parse is shown as stored.
 */
export function formatPhone(phone: string | null) {
  if (!phone) return phone;
  const parsed = parsePhoneNumberFromString(phone);
  if (!parsed) return phone;
  return parsed.countryCallingCode === "1"
    ? `+1 ${parsed.formatNational()}`
    : parsed.formatInternational();
}

function formatMinute(minute: number) {
  const hours = Math.floor(minute / 60) % 24;
  const minutes = minute % 60;
  const suffix = hours < 12 ? "AM" : "PM";
  const hour = hours % 12 || 12;
  return minutes === 0
    ? `${hour} ${suffix}`
    : `${hour}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

/** Formats a day as e.g. "Monday". */
export function formatDayName(day: AvailabilityWindow["day"]) {
  return day.charAt(0) + day.slice(1).toLowerCase();
}

/** Formats a window's times as e.g. "9 AM–12 PM". */
export function formatTimeRange({
  startMinute,
  endMinute,
}: Pick<AvailabilityWindow, "startMinute" | "endMinute">) {
  return `${formatMinute(startMinute)}–${formatMinute(endMinute)}`;
}

/** Formats a window as e.g. "Monday (9 AM–12 PM)". */
export function formatAvailabilityWindow(window: AvailabilityWindow) {
  return `${formatDayName(window.day)} (${formatTimeRange(window)})`;
}
