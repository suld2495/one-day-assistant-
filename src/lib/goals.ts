import {
  type Data,
  type Task,
  type Block,
  isRestTemplate,
  makeBlock,
  makeTask,
} from "./model";
import { activeGoals, range, saveBlock, freeSlot } from "./calendar";
import { blockFocusMinutes, timing } from "./focus";
import { today, minute, monday, plus } from "./time";

export type WeeklyProgress = Task & {
  planned: number;
  remaining: number;
  needed: number;
};

export function weeklyProgress(
  data: Data,
  date: string,
  now: Date,
): WeeklyProgress[] {
  const week = monday(date),
    day = today(now),
    min = minute(now);
  const rows = range(data, week, plus(week, 6));
  const tasks = [
    ...activeGoals(data, week),
    ...data.weekly_tasks.filter(
      (t) =>
        !t.activity_goal &&
        !t.details?.trashed &&
        (t.details?.planned ? monday(t.details.planned) : t.week_start) ===
          week &&
        t.status !== "deferred",
    ),
  ];
  return tasks.map((task) => {
    const goal = task.activity_goal;
    const target =
      goal?.targets.findLast((x) => x.week <= week)?.minutes ??
      task.estimated_min;
    let actual = goal
      ? week === task.week_start
        ? goal.initialMin
        : 0
      : task.completed_min;
    let planned = 0;
    for (const b of rows) {
      const matchTag =
        goal &&
        b.capture?.tag === task.title &&
        !data.weekly_tasks.some(
          (g) => g.id === b.weekly_task_id && g.activity_goal,
        );
      if (
        (!matchTag && b.weekly_task_id !== task.id) ||
        b.block_type === "rest"
      )
        continue;
      if (b.status === "done") {
        if (goal) actual += blockFocusMinutes(b);
        continue;
      }
      if (b.status === "in_progress" && b.date === day) {
        const active = timing(b, now);
        actual += Math.floor(active.elapsed / 60000);
        if (!b.capture?.stopwatch)
          planned += Math.max(0, Math.ceil(active.remaining / 60000));
        continue;
      }
      if (b.date < day) continue;
      const start = b.date === day ? Math.max(min, b.start_min) : b.start_min;
      planned += Math.max(0, b.end_min - start);
    }
    const remaining = Math.max(0, target - actual);
    const status = goal ? (remaining === 0 ? "done" : "open") : task.status;
    return {
      ...task,
      status,
      estimated_min: target,
      completed_min: actual,
      planned,
      remaining,
      needed: status === "done" ? 0 : Math.max(0, remaining - planned),
    };
  });
}

export function templateGroups(data: Data) {
  const grouped = new Map<
    string,
    {
      title: string;
      ruleIds: string[];
      favoriteIds: string[];
      color: Block["color"];
    }
  >();
  for (const item of [...data.recurring_rules, ...data.favorites]) {
    if (isRestTemplate(item)) continue;
    const group = grouped.get(item.title) ?? {
      title: item.title,
      ruleIds: [],
      favoriteIds: [],
      color: item.color,
    };
    const key = "days_of_week" in item ? "ruleIds" : "favoriteIds";
    group[key].push(item.id);
    grouped.set(item.title, group);
  }
  return [...grouped.values()];
}

// Stored occurrences retain an explicitly edited link. A template change
// applies to upcoming instances and unassigned records from the current week.
function relinkOccurrences(
  d: Data,
  day: string,
  ruleId: string,
  previous: string | undefined,
  next: string | undefined,
) {
  if (previous === next) return;
  for (const b of d.schedule_blocks) {
    if (
      b.date < monday(day) ||
      b.recurring_rule_id !== ruleId ||
      b.status === "excluded" ||
      b.block_type === "rest"
    )
      continue;
    if (
      b.status === "scheduled" &&
      b.date >= day &&
      previous &&
      b.weekly_task_id === previous
    )
      b.weekly_task_id = null;
    if (next && !b.weekly_task_id) b.weekly_task_id = next;
  }
}

export function linkTemplate(
  d: Data,
  date: string,
  type: "ruleIds" | "favoriteIds",
  id: string,
  goalId: string,
) {
  if (type === "ruleIds")
    relinkOccurrences(
      d,
      date,
      id,
      activeGoals(d, date).find((t) => t.activity_goal?.ruleIds.includes(id))
        ?.id,
      goalId,
    );
  for (const t of activeGoals(d, date)) {
    const ids = t.activity_goal![type];
    t.activity_goal![type] =
      t.id === goalId
        ? [...new Set([...ids, id])]
        : ids.filter((x) => x !== id);
  }
}

export function saveGoal(
  d: Data,
  day: string,
  input: { id?: string; title: string; minutes: number; templates: string[] },
) {
  const week = monday(day);
  const prior = d.weekly_tasks.find((t) => t.id === input.id);
  if (
    !input.title.trim() ||
    !Number.isInteger(input.minutes) ||
    input.minutes < 1 ||
    input.minutes > 7 * 1440
  )
    throw Error("목표 시간을 확인해 주세요.");
  const links = templateGroups(d).filter((g) =>
    input.templates.includes(g.title),
  );
  const ruleIds = links.flatMap((g) => g.ruleIds),
    favoriteIds = links.flatMap((g) => g.favoriteIds);
  for (const t of activeGoals(d, day)) {
    if (t.id === input.id) continue;
    if (t.title === input.title.trim())
      throw Error("같은 이름의 목표가 있어요.");
    if (
      t.activity_goal!.ruleIds.some((id) => ruleIds.includes(id)) ||
      t.activity_goal!.favoriteIds.some((id) => favoriteIds.includes(id))
    )
      throw Error("이미 ‘" + t.title + "’에 연결된 일정이에요.");
  }
  const t = prior ?? makeTask(input.title.trim(), input.minutes, "should", day);
  const linked = d.schedule_blocks
    .filter(
      (b) =>
        b.weekly_task_id === t.id &&
        b.status === "done" &&
        monday(b.date) === week,
    )
    .reduce((n, b) => n + blockFocusMinutes(b), 0);
  const goal = t.activity_goal ?? {
    ruleIds: [],
    favoriteIds: [],
    initialMin: Math.max(0, t.completed_min - linked),
    targets: [],
  };
  if (t.week_start === week) t.estimated_min = input.minutes;
  else
    goal.targets = [
      ...goal.targets.filter((g) => g.week !== week),
      { week, minutes: input.minutes },
    ].sort((a, b) => a.week.localeCompare(b.week));
  const prev = t.activity_goal?.ruleIds ?? [];
  for (const id of new Set([...prev, ...ruleIds]))
    relinkOccurrences(
      d,
      day,
      id,
      prev.includes(id) ? t.id : undefined,
      ruleIds.includes(id) ? t.id : undefined,
    );
  t.activity_goal = { ...goal, ruleIds, favoriteIds };
  t.title = input.title.trim();
  t.color = links[0]?.color ?? prior?.color ?? "lavender";
  t.splittable = true;
  t.status = "open";
  if (!prior) d.weekly_tasks.push(t);
  return t;
}

export function placementLength(task: WeeklyProgress) {
  return task.activity_goal || task.splittable
    ? Math.min(30, task.needed)
    : task.needed;
}

export function suggestPlacement(
  d: Data,
  task: WeeklyProgress,
  now: Date,
  allowLater = false,
  weekOf = today(now),
) {
  const day = today(now),
    minutes = placementLength(task);
  if (!minutes) return null;
  const week = monday(weekOf);
  const last = allowLater ? plus(week, 6) : day;
  for (let date = day > week ? day : week; date <= last; date = plus(date, 1)) {
    const from =
      date === day
        ? Math.max(minute(now), d.settings.active_start_min)
        : d.settings.active_start_min;
    const start = freeSlot(
      range(d, date),
      from,
      d.settings.active_end_min,
      minutes,
    );
    if (start !== null) return { date, start, minutes };
  }
  return null;
}

export function placeToday(
  d: Data,
  id: string,
  now: Date,
  proposal?: NonNullable<ReturnType<typeof suggestPlacement>>,
) {
  const day = proposal?.date ?? today(now);
  const task = weeklyProgress(d, day, now).find((t) => t.id === id);
  if (!task?.needed) throw Error("이 주에 필요한 시간이 이미 배치됐어요.");
  const slot = suggestPlacement(d, task, now, !!proposal, day);
  if (!slot)
    throw Error("오늘 빈 시간이 부족해요. 주간 시간표에서 시간을 골라 주세요.");
  if (
    proposal &&
    (proposal.date !== slot.date ||
      proposal.start !== slot.start ||
      proposal.minutes !== slot.minutes)
  )
    throw Error("빈 시간이 바뀌었어요. 새 시각을 확인해 주세요.");
  const block = {
    ...makeBlock(task.title, slot.date, slot.start, slot.minutes, task.color),
    weekly_task_id: id,
  };
  const linked = d.weekly_tasks.find((t) => t.id === id);
  if (linked?.details && !linked.details.repeat && !linked.activity_goal) {
    linked.details.planned = day;
    linked.details.at = slot.start;
    linked.week_start = monday(day);
  }
  saveBlock(d, block);
  return block;
}
