import { type Block, type Data, type Task } from "../model";
import { expandRecurringForRange } from "../calendar";
import { plus, monday } from "../time";
export { expandRecurringForRange };
function shifted(b: Block, start_min: number): Block {
  const end_min = start_min + b.end_min - b.start_min;
  if (start_min < 0 || end_min > 1440)
    throw Error("자정을 넘는 일정이 있어요. 시간을 직접 조정해 주세요.");
  return { ...b, start_min, end_min };
}
export function rippleScheduleOnComplete(
  rows: Block[],
  id: string,
  end: number,
): Block[] {
  const b = rows.find((b) => b.id === id);
  if (!b || b.status === "done") return rows;
  const sorted = [...rows].sort((a, b) => a.start_min - b.start_min);
  const out = new Map<string, Block>();
  out.set(id, {
    ...b,
    start_min: Math.min(b.start_min, Math.max(0, end - 1)),
    end_min: Math.max(1, end),
    status: "done",
  });
  let cursor = end;
  if (end > b.end_min)
    for (const next of sorted.slice(sorted.findIndex((x) => x.id === id) + 1)) {
      if (next.date !== b.date || next.status !== "scheduled") continue;
      if (next.start_min >= cursor) break;
      const moved = shifted(next, cursor);
      out.set(next.id, moved);
      cursor = moved.end_min;
    }
  return rows.map((row) => out.get(row.id) || row);
}
export function pullNextBlocks(
  rows: Block[],
  id: string,
  start: number,
): Block[] {
  const next = rows.find((b) => b.id === id);
  if (!next) return rows;
  const ordered = rows
    .filter((b) => b.date === next.date && b.status === "scheduled")
    .sort((a, b) => a.start_min - b.start_min);
  let originalEnd = next.start_min,
    cursor = start;
  const out = new Map<string, Block>();
  for (const b of ordered.slice(ordered.findIndex((b) => b.id === id))) {
    if (b.id !== id && b.start_min !== originalEnd && b.start_min >= cursor)
      break;
    const moved = shifted(b, cursor);
    originalEnd = b.end_min;
    cursor = moved.end_min;
    out.set(b.id, moved);
  }
  return rows.map((b) => out.get(b.id) || b);
}
export type Move =
  { action: "backlog" } | { action: "move"; date: string; start: number };
export function applySuddenEventChanges(
  rows: Block[],
  event: Block | null,
  keepIds: string[],
  moves: Record<string, Move>,
) {
  const kept = new Set(keepIds),
    backlog: Block[] = [],
    blocks: Block[] = [];
  let cursor = event?.end_min ?? 0;
  for (const b of [...rows].sort((a, b) => a.start_min - b.start_min)) {
    const move = moves[b.id];
    if (kept.has(b.id)) {
      const row = shifted(b, Math.max(cursor, b.start_min));
      blocks.push(row);
      cursor = row.end_min;
      continue;
    }
    blocks.push({ ...b, status: "excluded" });
    if (move?.action === "backlog") backlog.push(b);
    if (move?.action === "move")
      blocks.push({
        ...shifted(b, move.start),
        date: move.date,
        recurring_rule_id: null,
        is_recurring_override: false,
        status: "scheduled",
        actual_start_at: null,
        actual_end_at: null,
        paused_ms: 0,
        paused_at: null,
      });
  }
  if (event) blocks.push(event);
  return { blocks, backlog };
}
export function computeWeeklyCapacity(
  rows: Block[],
  tasks: (Task & { needed?: number })[],
  day: string,
  now: number,
  settings: Data["settings"],
) {
  const week = monday(day);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = plus(week, i),
      start = settings.active_start_min,
      end = settings.active_end_min;
    function occupied(from: number) {
      let busy = 0,
        cursor = from;
      for (const b of rows
        .filter((b) => b.date === date && b.status !== "excluded")
        .sort((a, b) => a.start_min - b.start_min)) {
        const s = Math.max(cursor, b.start_min),
          e = Math.min(end, b.end_min);
        if (e > s) {
          busy += e - s;
          cursor = e;
        }
      }
      return busy;
    }
    const from =
      date < day
        ? end
        : date === day
          ? Math.min(end, Math.max(start, now))
          : start;
    return {
      date,
      busy: occupied(start),
      available: end - from - occupied(from),
      density: occupied(start) / (end - start),
    };
  });
  const remainingAvailableMin = days.reduce((n, d) => n + d.available, 0),
    remainingTaskMin = tasks
      .filter(
        (t) =>
          (t.activity_goal || t.week_start === week) && t.status === "open",
      )
      .reduce(
        (n, t) =>
          n + (t.needed ?? Math.max(0, t.estimated_min - t.completed_min)),
        0,
      );
  const ratio = remainingAvailableMin
    ? remainingTaskMin / remainingAvailableMin
    : remainingTaskMin
      ? Infinity
      : 0;
  return {
    days,
    remainingAvailableMin,
    remainingTaskMin,
    ratio,
    status: ratio > 1 ? "초과" : ratio > 0.85 ? "적정" : "여유",
    excess: Math.max(0, remainingTaskMin - remainingAvailableMin),
  };
}
/** "지금 작업 길어짐": `length` extends from the block's current end. */
export function extensionEnd(endMin: number, length: number) {
  return Math.min(1440, endMin + Math.max(0, length));
}
