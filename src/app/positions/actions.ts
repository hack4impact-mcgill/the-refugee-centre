"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { positionIdSchema, positionNameSchema } from "@/lib/schemas/position";
import { isSignedIn } from "@/lib/supabase/server";

export type PositionFormState = {
  status: "idle" | "success" | "error";
  message: string;
  /** The typed name, kept so the input isn't cleared on errors. */
  name: string;
};

const duplicateMessage = (name: string) =>
  `A position named "${name}" already exists.`;

export async function savePosition(
  positionId: string | null,
  _prevState: PositionFormState,
  formData: FormData,
): Promise<PositionFormState> {
  const rawName = formData.get("name");
  const typedName = typeof rawName === "string" ? rawName : "";
  const action = positionId ? "rename" : "add";

  // Server Actions can be called without going through the proxy.
  if (!(await isSignedIn())) {
    return {
      status: "error",
      message: `Your session has expired. Sign in again to ${action} a position.`,
      name: typedName,
    };
  }
  if (positionId && !positionIdSchema.safeParse(positionId).success) {
    return {
      status: "error",
      message: "This position no longer exists.",
      name: typedName,
    };
  }

  const parsed = positionNameSchema.safeParse(typedName);
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Enter a position name.",
      name: typedName,
    };
  }
  const name = parsed.data;

  try {
    // The unique index is case-sensitive, so "driver" next to "Driver" is
    // caught here instead. This is an ILIKE, which is why the name schema
    // bans %, _ and \.
    const clash = await prisma.position.findFirst({
      where: {
        name: { equals: name, mode: "insensitive" },
        ...(positionId && { id: { not: positionId } }),
      },
      select: { name: true },
    });
    if (clash) {
      return {
        status: "error",
        message: duplicateMessage(clash.name),
        name: typedName,
      };
    }

    if (positionId) {
      await prisma.position.update({
        where: { id: positionId },
        data: { name },
      });
    } else {
      await prisma.position.create({ data: { name } });
    }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      // P2002: another admin added the same name a moment ago.
      if (error.code === "P2002") {
        return {
          status: "error",
          message: duplicateMessage(name),
          name: typedName,
        };
      }
      // P2025: the position was deleted while the dialog was open.
      if (error.code === "P2025") {
        return {
          status: "error",
          message: "This position no longer exists.",
          name: typedName,
        };
      }
    }
    console.error(`Failed to ${action} position`, error);
    return {
      status: "error",
      message: `Unable to ${action} the position right now. Please try again.`,
      name: typedName,
    };
  }

  // Position names also show on the volunteer and history pages.
  revalidatePath("/", "layout");
  return {
    status: "success",
    message: positionId ? `Renamed to ${name}.` : `${name} was added.`,
    name: "",
  };
}
