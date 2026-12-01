"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  positionIdSchema,
  positionNameSchema,
  type PositionOption,
} from "@/lib/schemas/position";
import { isSignedIn } from "@/lib/supabase/server";

export type PositionFormState = {
  status: "idle" | "success" | "error";
  message: string;
  /** The typed name, kept so the input isn't cleared on errors. */
  name: string;
};

/** What adding or renaming a position returns */
export type PositionResult =
  | { status: "success"; position: PositionOption }
  | { status: "error"; message: string };

const NOT_FOUND_MESSAGE = "This position no longer exists.";

const duplicateMessage = (name: string) =>
  `A position named "${name}" already exists.`;

const errorResult = (message: string) =>
  ({ status: "error", message }) as const;

/**
 * Adds a position named `typedName`, or with `positionId` renames that one.
 * The unique index is case-sensitive, so a name differing from another only
 * in case ("driver" next to "Driver") is caught here instead. That check is an
 * ILIKE, which is why the name schema bans %, _ and \.
 */
async function writePosition(
  positionId: string | null,
  typedName: string,
): Promise<PositionResult> {
  const action = positionId ? "rename" : "add";

  // Server Actions can be called without going through the proxy.
  if (!(await isSignedIn())) {
    return errorResult(
      `Your session has expired. Sign in again to ${action} a position.`,
    );
  }
  if (positionId && !positionIdSchema.safeParse(positionId).success) {
    return errorResult(NOT_FOUND_MESSAGE);
  }

  const parsed = positionNameSchema.safeParse(typedName);
  if (!parsed.success) {
    return errorResult(
      parsed.error.issues[0]?.message ?? "Enter a position name.",
    );
  }
  const name = parsed.data;

  let position: PositionOption;
  try {
    const clash = await prisma.position.findFirst({
      where: {
        name: { equals: name, mode: "insensitive" },
        ...(positionId && { id: { not: positionId } }),
      },
      select: { name: true },
    });
    if (clash) return errorResult(duplicateMessage(clash.name));

    const select = { id: true, name: true } as const;
    position = positionId
      ? await prisma.position.update({
          where: { id: positionId },
          data: { name },
          select,
        })
      : await prisma.position.create({ data: { name }, select });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      // P2002: another admin added the same name a moment ago.
      if (error.code === "P2002") return errorResult(duplicateMessage(name));
      // P2025: the position was deleted while it was being renamed.
      if (error.code === "P2025") return errorResult(NOT_FOUND_MESSAGE);
    }
    console.error(`Failed to ${action} position`, error);
    return errorResult(
      `Unable to ${action} the position right now. Please try again.`,
    );
  }

  // Position names also show on the volunteer, history and shift pages.
  revalidatePath("/", "layout");
  return { status: "success", position };
}

/** The Positions page's add and rename dialog */
export async function savePosition(
  positionId: string | null,
  _prevState: PositionFormState,
  formData: FormData,
): Promise<PositionFormState> {
  const rawName = formData.get("name");
  const typedName = typeof rawName === "string" ? rawName : "";

  const result = await writePosition(positionId, typedName);
  if (result.status === "error") return { ...result, name: typedName };

  const { name } = result.position;
  return {
    status: "success",
    message: positionId ? `Renamed to ${name}.` : `${name} was added.`,
    name: "",
  };
}

/** Adds a position typed into the shift popup's position picker */
export async function createPosition(name: string): Promise<PositionResult> {
  return writePosition(null, name);
}
