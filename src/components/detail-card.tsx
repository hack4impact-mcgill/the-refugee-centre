import type { ReactNode } from "react";

/**
 * A white box with a heading, as in the design's profile pages (volunteer
 * profile, position details). `aside` sits at the heading's right, e.g. a
 * count.
 */
export default function DetailCard({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border border-sandstone-300 bg-white p-4.5"
    >
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-h6 text-navy-900">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A read-only label and value inside a `DetailCard`, as a `<dl>` item. */
export function DetailField({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  const isEmpty =
    value === null || value === undefined || value === false || value === "";
  return (
    // Spread out, so fields side by side in a grid line up their values even
    // when one label wraps.
    <div className="flex min-w-0 flex-col justify-between gap-1">
      <dt className="text-[11px] font-bold tracking-[0.06em] text-navy-600 uppercase">
        {label}
      </dt>
      <dd className="text-body2 text-navy-900">
        {isEmpty ? <span className="text-sandstone-500">—</span> : value}
      </dd>
    </div>
  );
}

/** A row of read-only chips, e.g. a volunteer's languages. */
export function ChipList({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((item) => (
        <li
          key={item}
          className="rounded-3xl border border-sandstone-500 bg-sandstone-200 px-2 py-1 text-body2 text-navy-900"
        >
          {item}
        </li>
      ))}
    </ul>
  );
}
