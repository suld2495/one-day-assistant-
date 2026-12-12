import { z } from "zod";
import { focusPreferencesSchema } from "./focus";
import { schema } from "./model";

export const tables = [
  "favorites",
  "recurring_rules",
  "weekly_tasks",
  "schedule_blocks",
] as const;

export const snapshotSchema = z.object({
  data: schema,
  revision: z.number().int().nonnegative(),
});
export type Snapshot = z.infer<typeof snapshotSchema>;

export const legacyPlannerSchema = z.object({
  origin: z.string().max(255),
  snapshot: snapshotSchema,
  rhythms: z.record(z.uuid(), focusPreferencesSchema),
});
export type LegacyPlanner = z.infer<typeof legacyPlannerSchema>;
