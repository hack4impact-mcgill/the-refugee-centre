import { BsPerson, BsPlus } from "react-icons/bs";

/** Colours of the pill around an `EmptySlotIcon` */
export const emptySlotClassName =
  "border-dashed border-sandstone-500 bg-sandstone-200 text-sandstone-700";

/** An empty person and a +, standing for a spot on a shift nobody has */
export function EmptySlotIcon() {
  return (
    <>
      <span
        aria-hidden
        className="flex size-5.5 shrink-0 items-center justify-center rounded-full border border-sandstone-100 bg-sandstone-400"
      >
        <BsPerson className="size-3.5" />
      </span>
      <BsPlus aria-hidden className="size-4" />
    </>
  );
}
