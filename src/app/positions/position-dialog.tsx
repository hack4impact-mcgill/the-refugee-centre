"use client";

import { useActionState, useEffect, useId } from "react";
import { toast } from "@/components/toast";
import {
  positionNameSchema,
  type PositionRecord,
} from "@/lib/schemas/position";
import { savePosition, type PositionFormState } from "./actions";

type PositionDialogProps = {
  position?: PositionRecord;
  onClose: () => void;
};

/** Mount only while open, so each opening starts with a fresh form. */
export default function PositionDialog({
  position,
  onClose,
}: PositionDialogProps) {
  const titleId = useId();
  const inputId = useId();
  const messageId = useId();

  const [state, formAction, pending] = useActionState<
    PositionFormState,
    FormData
  >(
    async (prevState, formData) => {
      const name = formData.get("name");
      const { error } = positionNameSchema.safeParse(name);
      if (error) {
        return {
          status: "error",
          message: error.issues[0]?.message ?? "Enter a position name.",
          name: typeof name === "string" ? name : "",
        };
      }

      const result = await savePosition(
        position?.id ?? null,
        prevState,
        formData,
      );
      if (result.status === "success") {
        toast.success(result.message);
        onClose();
      }
      return result;
    },
    { status: "idle", message: "", name: position?.name ?? "" },
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [pending, onClose]);

  const hasError = state.status === "error";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        action={formAction}
        className="flex w-[360px] flex-col gap-6 rounded-lg border border-sandstone-400 bg-white p-6 shadow-[0_4px_10px_0_#0000001A]"
      >
        <h2 id={titleId} className="text-h5 text-navy-900">
          {position ? "Rename position" : "Add position"}
        </h2>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={inputId} className="text-body2 text-navy-900">
            Name
          </label>
          <input
            // Remount on each result so the typed name survives React's form reset.
            key={`${state.status}:${state.message}`}
            id={inputId}
            name="name"
            type="text"
            autoComplete="off"
            autoFocus
            required
            maxLength={100}
            defaultValue={state.name}
            placeholder="e.g. Interpreter"
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? messageId : undefined}
            className="w-full rounded border border-sandstone-400 bg-white px-2 py-1.5 text-body2 text-navy-900 outline-none placeholder:text-sandstone-500 focus:border-navy-700 focus:ring-2 focus:ring-navy-300 aria-invalid:border-red-700"
          />
          {hasError && (
            <p id={messageId} className="text-body2 text-red-700">
              {state.message}
            </p>
          )}
          {position &&
            (position.volunteerCount > 0 || position.shiftCount > 0) && (
              <p className="text-body2 text-sandstone-600">
                The new name shows everywhere this position is used.
              </p>
            )}
        </div>

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="flex h-[30px] cursor-pointer items-center justify-center rounded-[4px] border border-navy-900 px-[10px] text-[14px] text-navy-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={pending}
            className="flex h-[30px] cursor-pointer items-center justify-center rounded-[4px] bg-navy-900 px-[10px] text-[14px] text-white transition-colors hover:bg-navy-800 disabled:cursor-wait disabled:opacity-70"
          >
            {pending ? "Saving..." : position ? "Save" : "Add position"}
          </button>
        </div>
      </form>
    </div>
  );
}
