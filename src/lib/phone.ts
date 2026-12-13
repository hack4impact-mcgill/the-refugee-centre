// The full metadata knows each country's exact numbers, so the phone input and
// the server agree on which country a number belongs to.
import {
  parsePhoneNumberFromString,
  validatePhoneNumberLength,
  type CountryCode,
} from "libphonenumber-js/max";

/** The country a phone number is read as when it has no country code. */
export const DEFAULT_PHONE_COUNTRY: CountryCode = "CA";

/**
 * The country a stored E.164 number belongs to, e.g. US for `+12125550199`,
 * or undefined for numbers that belong to no single country.
 */
export function phoneCountry(phone: string) {
  return parsePhoneNumberFromString(phone)?.country;
}

const isValid = (text: string) =>
  parsePhoneNumberFromString(text, DEFAULT_PHONE_COUNTRY)?.isValid() ?? false;

/**
 * Adds the `+` a number's country code needs when it was left out, so the
 * number is read as international rather than as a North American one:
 *
 * - `00` becomes `+`: it's the international prefix in most of the world,
 *   though not in Canada.
 * - Digits too long to be a North American number, e.g. `442079460958`,
 *   become `+442079460958`.
 *
 * Digits that start with a valid North American number are left as they are,
 * even when too long: a local number with an extra digit would otherwise
 * become a valid foreign one, e.g. a 613 number would become Australian.
 * Numbers that are only invalid, not too long, are left too, so a typo in a
 * local number is rejected rather than saved as a foreign number.
 */
export function addMissingPlus(text: string) {
  if (text.startsWith("00")) return `+${text.slice(2)}`;
  if (!/^\d/.test(text)) return text;

  const digits = text.replace(/\D/g, "");
  if (validatePhoneNumberLength(digits, DEFAULT_PHONE_COUNTRY) !== "TOO_LONG") {
    return text;
  }
  const local = digits.slice(0, digits.startsWith("1") ? 11 : 10);
  return isValid(local) ? text : `+${digits}`;
}
