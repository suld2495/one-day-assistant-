import type { Block, Data, Task } from "./model";
import { range } from "./calendar";
import { onDay } from "./occurrences";

export function tasksForDate(data: Data, date: string, today: string) {
  const moved = new Set(
    data.schedule_blocks
      .filter(
        (b) =>
          b.capture?.occurrence === date &&
          b.date !== date &&
          b.status === "scheduled",
      )
      .map((b) => b.weekly_task_id),
  );
  return data.weekly_tasks
    .flatMap((t) => {
      const x = t.details;
      if (
        t.activity_goal ||
        x?.trashed ||
        t.status !== "open" ||
        (x?.until && x.until <= today) ||
        moved.has(t.id)
      )
        return [];
      const pinned = x?.pin && !x.repeat;
      const overdue = x?.planned && !x.repeat && x.planned < today;
      if (pinned || overdue) {
        if (date !== today) return [];
      } else if (!onDay(t, date)) return [];
      return [{ t, date: x?.planned && !x.repeat ? x.planned : date }];
    })
    .sort(byTaskDate);
}

export function byTaskDate(
  a: { t: Task; date: string },
  b: { t: Task; date: string },
) {
  return (
    a.date.localeCompare(b.date) ||
    (a.t.details?.at ?? 1500) - (b.t.details?.at ?? 1500)
  );
}

// Points only occupy pixels in the view. They must never reserve time in range().
export function dayEntries(
  items: { t: Task; date: string }[],
  rows: Block[],
  day: string,
) {
  const reserved = new Set(
    rows
      .filter(
        (b) =>
          b.weekly_task_id &&
          (b.status === "in_progress" ||
            (b.status === "scheduled" &&
              (!b.capture?.occurrence || b.capture.occurrence === day))),
      )
      .map((b) => b.weekly_task_id),
  );
  const points: { task: Task; at: number }[] = [];
  const unscheduled = items.filter(({ t }) => {
    if (reserved.has(t.id)) return false;
    const at = t.details?.at;
    if (at != null && onDay(t, day) && !t.estimated_min) {
      points.push({ task: t, at });
      return false;
    }
    return true;
  });
  return { points, unscheduled };
}
// The planned date controls the list. A deadline is metadata, and pinning
// explicitly moves a one-off task to Today until the user unpins it.
export function todoLayout(data: Data, day: string) {
  const rows = range(data, day);
  const { points, unscheduled } = dayEntries(
    tasksForDate(data, day, day),
    rows,
    day,
  );
  const trashed = new Set(
    data.weekly_tasks.filter((t) => t.details?.trashed).map((t) => t.id),
  );
  const undated = data.weekly_tasks
    .filter((t) => {
      const x = t.details;
      return (
        !t.activity_goal &&
        t.status === "open" &&
        !x?.planned &&
        !x?.pin &&
        !x?.trashed &&
        (!x?.until || x.until > day) &&
        (!x?.parent || trashed.has(x.parent))
      );
    })
    .map((t) => ({ t, date: day }));
  return {
    rows,
    points,
    unscheduled,
    undated,
    count: unscheduled.length + undated.length,
  };
}

export function groupTodos(
  items: ReturnType<typeof dayEntries>["unscheduled"],
  day: string,
) {
  const untimed: typeof items = [];
  const unfinished: typeof items = [];
  for (const item of items) {
    const { t, date } = item;
    if (date < day || (t.due_date && t.due_date < day) || t.details?.at != null)
      unfinished.push(item);
    else untimed.push(item);
  }
  return { untimed, unfinished };
}
export type DayPoint = ReturnType<typeof dayEntries>["points"][number];
export type Lane = { index: number; count: number };
// Overlapping events share the available width until the whole group ends.
export function dayLanes(rows: Block[], points: DayPoint[], unit: number) {
  const events = [
    ...rows.map((b) => ({
      id: b.id,
      start: b.start_min,
      end: Math.max(b.end_min, b.start_min + 24 / unit),
    })),
    ...points.map((p) => ({
      id: p.task.id,
      start: p.at,
      end: p.at + 30 / unit,
    })),
  ].sort((a, b) => a.start - b.start || b.end - a.end);
  const result = new Map<string, Lane>();
  let ends: number[] = [],
    group: Lane[] = [],
    lastEnd = 0;
  const finish = () => {
    for (const lane of group) lane.count = ends.length;
  };
  for (const e of events) {
    if (e.start >= lastEnd) {
      finish();
      ends = [];
      group = [];
    }
    let index = ends.findIndex((end) => end <= e.start);
    if (index < 0) index = ends.length;
    ends[index] = e.end;
    lastEnd = Math.max(lastEnd, e.end);
    const lane = { index, count: 1 };
    group.push(lane);
    result.set(e.id, lane);
  }
  finish();
  return result;
}
export function daySlot(min: number, next?: number) {
  const start = Math.max(0, Math.min(1425, Math.round(min / 15) * 15));
  const limit = next !== undefined && next > start ? next : 1440;
  return { start, length: Math.min(30, limit - start, 1440 - start) };
}
