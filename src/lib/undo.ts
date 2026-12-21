import type { Data } from "./model";
function rowSignature(row: object | undefined) {
  return JSON.stringify(row, (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => a.localeCompare(b)),
        )
      : value,
  );
}

function tableUndo<T extends { id: string }>(before: T[], after: T[]) {
  const old = new Map(before.map((row) => [row.id, row]));
  const written = new Map(after.map((row) => [row.id, row]));
  const changed = new Set([...old.keys(), ...written.keys()]);
  for (const id of changed)
    if (rowSignature(old.get(id)) === rowSignature(written.get(id)))
      changed.delete(id);
  return (rows: T[]) => {
    const live = new Map(rows.map((row) => [row.id, row]));
    for (const id of changed) {
      if (rowSignature(live.get(id)) !== rowSignature(written.get(id)))
        throw Error("그 뒤에 수정한 내용이 있어 되돌릴 수 없어요.");
      const previous = old.get(id);
      if (previous) live.set(id, previous);
      else live.delete(id);
    }
    return [...live.values()];
  };
}

// Restore a change as a unit. A partial undo could resurrect an older timer
// while a newer one is running, or orphan a block linked to a new goal.
export function undoChanged(before: Data, after: Data): (d: Data) => void {
  const undoBlocks = tableUndo(before.schedule_blocks, after.schedule_blocks);
  const undoFavorites = tableUndo(before.favorites, after.favorites);
  const undoTasks = tableUndo(before.weekly_tasks, after.weekly_tasks);
  const previousIds = new Set(before.weekly_tasks.map((t) => t.id));
  const added = new Set(
    after.weekly_tasks.filter((t) => !previousIds.has(t.id)).map((t) => t.id),
  );
  return (d) => {
    const rows = undoBlocks(d.schedule_blocks),
      tasks = undoTasks(d.weekly_tasks);
    if (rows.filter((b) => b.status === "in_progress").length > 1)
      throw Error("다른 타이머가 진행 중이라 되돌릴 수 없어요.");
    if (rows.some((b) => b.weekly_task_id && added.has(b.weekly_task_id)))
      throw Error("이 목표에 새 일정이 연결되어 있어요.");
    if (tasks.some((t) => t.details?.parent && added.has(t.details.parent)))
      throw Error("이 할 일에는 하위 항목이 있어요.");
    d.favorites = undoFavorites(d.favorites);
    d.schedule_blocks = rows;
    d.weekly_tasks = tasks;
  };
}
