import type { ReactNode } from "react";

/**
 * A small circle standing for a volunteer, holding their initials or an icon.
 * Hidden from screen readers: their name goes beside it.
 */
export default function Avatar({
  className,
  children,
}: {
  /** Its colours */
  className: string;
  children: ReactNode;
}) {
  return (
    <span
      aria-hidden
      className={`flex size-5.5 shrink-0 items-center justify-center rounded-full border border-sandstone-100 text-[11px] leading-none ${className}`}
    >
      {children}
    </span>
  );
}
