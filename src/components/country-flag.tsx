import { createElement } from "react";
import { BsGlobe2 } from "react-icons/bs";
import * as flags from "country-flag-icons/react/3x2";
import type { CountryCode } from "libphonenumber-js/max";

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });

/** The country's name in English, e.g. `Canada` for `CA`. */
export function countryName(country: CountryCode) {
  return countryNames.of(country) ?? country;
}

/** The country's flag, or a globe when there's no country or flag for it. */
export default function CountryFlag({
  country,
}: {
  country: CountryCode | undefined;
}) {
  const flag = country && flags[country as keyof typeof flags];
  if (!flag) return <BsGlobe2 className="size-4 text-sandstone-500" />;
  return (
    <span className="block h-3.5 w-5 overflow-hidden rounded-xs ring-1 ring-sandstone-400 [&>svg]:block [&>svg]:size-full">
      {createElement(flag, { title: countryName(country) })}
    </span>
  );
}
