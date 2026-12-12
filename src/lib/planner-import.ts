import { createHash } from "node:crypto";
import { tables, type LegacyPlanner, type Snapshot } from "./planner-data";
import { stamp } from "./time";

export function legacyArchive(legacy: LegacyPlanner) {
  const payload = JSON.stringify(legacy);
  const fingerprint = createHash("sha256").update(payload).digest("hex");
  return { fingerprint, payload };
}

function appendMissing<T extends { id: string }>(target: T[], source: T[]) {
  const ids = new Set(target.map((row) => row.id));
  for (const row of source) {
    if (ids.has(row.id)) continue;
    ids.add(row.id);
    target.push(row);
  }
}

export function mergeLegacyPlanner(legacy: LegacyPlanner, prior: Snapshot | null) {
  const source = legacy.snapshot.data;
  const data = !prior || prior.revision === 0 ? source : prior.data;
  if (data !== source) {
    for (const table of tables) {
      appendMissing<{ id: string }>(data[table], source[table]);
    }
  }

  let hasActive = false;
  for (const block of data.schedule_blocks) {
    if (block.status !== "in_progress") continue;
    if (hasActive) {
      block.status = "scheduled";
      block.actual_start_at = null;
      block.paused_at = null;
    }
    hasActive = true;
  }

  const rhythms = source.schedule_blocks.flatMap((block) => {
    const value = legacy.rhythms[block.id];
    if (!value) return [];
    const start = Date.parse(value.runStart ?? stamp(block.date, block.start_min));
    return Number.isFinite(start) ? [{ id: block.id, start, value }] : [];
  });
  const snapshot = { data, revision: (prior?.revision ?? 0) + 1 };
  return { snapshot, rhythms };
}
