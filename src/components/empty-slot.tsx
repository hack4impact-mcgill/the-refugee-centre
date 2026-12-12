import { BsPerson, BsPlus } from "react-icons/bs";
import Avatar from "@/components/avatar";

/** Colours of the pill around an `EmptySlotIcon` */
export const emptySlotClassName =
  "border-dashed border-sandstone-500 bg-sandstone-200 text-sandstone-700";

/** An empty person and a +, standing for a spot on a shift nobody has */
export function EmptySlotIcon() {
  return (
    <>
      <Avatar className="bg-sandstone-400">
        <BsPerson className="size-3.5" />
      </Avatar>
      <BsPlus aria-hidden className="size-4" />
    </>
  );
}
