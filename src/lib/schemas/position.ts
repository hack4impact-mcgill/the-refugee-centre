import { z } from "zod";

export const positionIdSchema = z.uuid();

export const positionNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a position name.")
  .max(100, "Keep the name under 100 characters.");

export type PositionRecord = {
  id: string;
  name: string;
  createdAt: string;
  volunteerCount: number;
  shiftCount: number;
};
