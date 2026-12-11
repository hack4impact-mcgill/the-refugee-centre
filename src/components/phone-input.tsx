"use client";

import { createElement, useState, type ComponentProps } from "react";
import { BsGlobe2 } from "react-icons/bs";
import * as flags from "country-flag-icons/react/3x2";
import ReactInput from "input-format/react";
import {
  AsYouType,
  getCountryCallingCode,
  parsePhoneNumberCharacter,
  parsePhoneNumberFromString,
  validatePhoneNumberLength,
  type CountryCode,
} from "libphonenumber-js/max";
import metadata from "libphonenumber-js/max/metadata";
import { addMissingPlus, DEFAULT_PHONE_COUNTRY } from "@/lib/phone";

const DEFAULT_CALLING_CODE = getCountryCallingCode(DEFAULT_PHONE_COUNTRY);

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });

/**
 * Keeps the digits of each typed or pasted character, and a `+` only at the
 * start. A digit that would make the number longer than any real one, even
 * read as international, is dropped, so the number can't be overtyped.
 */
function parse(
  character: string,
  value: string,
  // input-format shares this object across one parse; its types omit it
  context?: { ignoreRest?: boolean },
) {
  if (context?.ignoreRest) return;
  const parsed = parsePhoneNumberCharacter(character, value, () => {
    if (context) context.ignoreRest = true;
  });
  if (
    parsed &&
    validatePhoneNumberLength(
      addMissingPlus(value + parsed),
      DEFAULT_PHONE_COUNTRY,
    ) === "TOO_LONG"
  ) {
    return;
  }
  return parsed;
}

/**
 * Formats the digits typed so far, e.g. `(514) 555-01`. The template tells
 * input-format where the digits sit, so the caret can skip the punctuation.
 */
function format(value = "") {
  const asYouType = new AsYouType(DEFAULT_PHONE_COUNTRY);
  const text = asYouType.input(value);
  return { text, template: asYouType.getTemplate() };
}

/**
 * The country of the digits typed so far. A complete number has its own
 * country; while it's being typed, its calling code's main country stands in,
 * e.g. GB for +44. Canada stands in for +1 until the area code says otherwise,
 * since most numbers here are Canadian.
 */
function detectCountry(digits: string): CountryCode | undefined {
  const asYouType = new AsYouType(DEFAULT_PHONE_COUNTRY);
  asYouType.input(digits);
  const number = asYouType.getNumber();
  const country = number && parsePhoneNumberFromString(number.number)?.country;
  if (country) return country;

  // Also set by a bare country code, e.g. `+44` before any other digits
  const callingCode = number?.countryCallingCode ?? asYouType.getCallingCode();
  if (!callingCode) return undefined;
  if (callingCode === DEFAULT_CALLING_CODE) return DEFAULT_PHONE_COUNTRY;
  return metadata.country_calling_codes[callingCode]?.[0];
}

/**
 * The other North American country a number without `+` is read as, e.g. US
 * for `(212) 555-0199`, so the user can check it wasn't meant to be foreign.
 */
function otherNorthAmericanCountry(digits: string) {
  if (!/^\d/.test(digits)) return undefined;
  const phone = parsePhoneNumberFromString(digits, DEFAULT_PHONE_COUNTRY);
  if (!phone?.isValid() || phone.countryCallingCode !== DEFAULT_CALLING_CODE) {
    return undefined;
  }
  return phone.country === DEFAULT_PHONE_COUNTRY ? undefined : phone.country;
}

/** The input's starting digits for a stored number: +1 numbers without `+1`. */
function toDigits(phone: string | null | undefined) {
  if (!phone) return "";
  const parsed = parsePhoneNumberFromString(phone, DEFAULT_PHONE_COUNTRY);
  if (!parsed) return phone.replace(/[^\d+]/g, "");
  return parsed.countryCallingCode === DEFAULT_CALLING_CODE
    ? parsed.nationalNumber
    : parsed.number;
}

/** The country's flag, or a globe when there's no country or flag for it. */
function CountryFlag({ country }: { country: CountryCode | undefined }) {
  const flag = country && flags[country as keyof typeof flags];
  if (!flag) return <BsGlobe2 className="size-4 text-sandstone-500" />;
  return (
    <span className="block h-3.5 w-5 overflow-hidden rounded-xs ring-1 ring-sandstone-400 [&>svg]:block [&>svg]:size-full">
      {createElement(flag, { title: countryNames.of(country) ?? country })}
    </span>
  );
}

/**
 * A phone number input that formats the number as it's typed, e.g.
 * `(514) 555-0101`, or `+44 7911 123456` when it starts with a country code,
 * and shows the flag of the country it belongs to. Numbers without a country
 * code are read as North American, unless they only make sense with one, in
 * which case the `+` is added for the user. A number read as North American
 * but not Canadian gets a hint, in case its `+` was left out. The caret skips
 * over the formatting, so it never has to be typed or deleted.
 *
 * The field submits the formatted text under `name`; the server parses it.
 */
export default function PhoneInput({
  defaultValue,
  className,
  ...props
}: Omit<
  ComponentProps<"input">,
  "type" | "value" | "defaultValue" | "onChange" | "onKeyDown"
> & {
  /** The stored number, in E.164 or any format it parses from. */
  defaultValue?: string | null;
}) {
  // Digits and a possible leading `+`. input-format updates it synchronously
  // on every keystroke, so fast typing and pasting can't fall out of step.
  const [digits, setDigits] = useState(() => toDigits(defaultValue));

  const hintCountry = otherNorthAmericanCountry(digits);
  const hintId = props.id && `${props.id}-hint`;
  const describedBy =
    [props["aria-describedby"], hintCountry && hintId]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className="w-full max-w-90">
      <div className="relative">
        <span
          className="pointer-events-none absolute inset-y-0 left-2 flex items-center"
          aria-hidden
        >
          <CountryFlag country={detectCountry(digits)} />
        </span>
        <ReactInput
          {...props}
          type="tel"
          aria-describedby={describedBy}
          value={digits}
          // input-format calls this with the parsed value, though its typings
          // also allow the input's change event
          onChange={(value) =>
            setDigits(addMissingPlus(typeof value === "string" ? value : ""))
          }
          parse={parse}
          format={format}
          className={`${className ?? ""} pl-9`}
        />
      </div>
      {/* Always rendered, so screen readers announce the hint when it appears */}
      <div aria-live="polite">
        {hintCountry && (
          <p id={hintId} className="mt-1.5 text-body2 text-navy-700">
            Read as a {countryNames.of(hintCountry) ?? hintCountry} number. If
            it&apos;s from another country, start with + and the country code.
          </p>
        )}
      </div>
    </div>
  );
}
