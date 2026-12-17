import Link from "next/link";
import type { ReactNode } from "react";

/**
 * A white box with a heading, as in the design's profile pages (volunteer
 * profile, position details). `aside` sits at the heading's right, e.g. a
 * count. With `link`, the whole box links to `link.href`, like a
 * `ShiftListCard` preview, and `link.label` sits at the heading's right.
 */
export default function DetailCard({
  title,
  aside,
  link,
  children,
}: {
  title: string;
  aside?: ReactNode;
  link?: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={`flex flex-col gap-3 rounded-lg border border-sandstone-300 bg-white p-4.5 ${link ? "group/card relative transition-colors hover:border-sandstone-500" : ""}`}
    >
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-h6 text-navy-900">{title}</h3>
        {aside}
        {link && (
          <Link
            href={link.href}
            // Stretched over the whole box, so clicking anywhere in it follows
            // the link.
            className="shrink-0 rounded text-body2 text-navy-600 outline-none group-hover/card:text-navy-900 group-hover/card:underline after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-navy-700"
          >
            {link.label}
          </Link>
        )}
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
