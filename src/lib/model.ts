import { z } from "zod";
import { today, monday, plus } from "./time";
export const colors = [
  "mint",
  "lavender",
  "gold",
  "blue",
  "slate",
  "coral",
] as const;
export const color = z.enum(colors);
const integer = z.number().int(),
  positive = integer.min(1).max(1440),
  start = integer.min(0).max(1439),
  id = z.uuid(),
  date = z.iso.date(),
  title = z.string().trim().min(1).max(180);
const base = { id, title, color };
export const favorite = z.object({
  ...base,
  duration_min: positive,
  sort_order: integer,
  block_type: z.enum(["task", "rest"]).nullish(),
});
export const rule = z
  .object({
    ...base,
    duration_min: positive,
    start_min: start,
    days_of_week: z.array(integer.min(0).max(6)).min(1),
    block_type: z.enum(["task", "rest"]),
    is_active: z.boolean(),
    starts_on: date.nullable(),
  })
  .refine((r) => r.start_min + r.duration_min <= 1440);
export const checkIn = z.object({
  askedAt: z.iso.datetime(),
  elapsed: integer.nonnegative(),
  answer: z
    .enum(["focused", "distracted", "stuck", "break", "skipped"])
    .optional(),
  answeredAt: z.iso.datetime().optional(),
  note: z.string().trim().max(200).optional(),
});
export type CheckIn = z.infer<typeof checkIn>;
export const block = z
  .object({
    ...base,
    date,
    start_min: start,
    end_min: positive,
    block_type: z.enum(["task", "rest"]),
    status: z.enum(["scheduled", "in_progress", "done", "excluded"]),
    actual_start_at: z.iso.datetime({ offset: true }).nullable(),
    actual_end_at: z.iso.datetime({ offset: true }).nullable(),
    recurring_rule_id: id.nullable(),
    is_recurring_override: z.boolean(),
    weekly_task_id: id.nullable(),
    paused_at: z.iso.datetime({ offset: true }).nullable(),
    paused_ms: integer.nonnegative(),
    capture: z
      .object({
        occurrence: date.optional(),
        tag: z.string().max(60).optional(),
        notes: z.string().max(6000).optional(),
        hiddenByCompletion: z.boolean().optional(),
        automatic: z.boolean().optional(),
        stopwatch: z.boolean().optional(),
        source: id.optional(),
      })
      .nullish(),
    check_ins: z.array(checkIn).nullish(),
  })
  .refine((b) => b.end_min > b.start_min);
// The same activity can recur for many weeks. Only the target and template
// links persist. Weekly totals come from that week's schedule blocks.
export const activityGoal = z.object({
  ruleIds: z.array(id),
  favoriteIds: z.array(id),
  initialMin: integer.nonnegative().default(0),
  targets: z
    .array(z.object({ week: date, minutes: integer.positive() }))
    .default([]),
  archivedFrom: date.optional(),
});
export const details = z.object({
  planned: date.nullable(),
  at: start.nullable(),
  tag: z.string().max(60),
  notes: z.string().max(6000),
  parent: id.optional(),
  repeat: z.string().max(18),
  until: date.optional(),
  exceptions: z.record(date, z.enum(["done", "skip"])).optional(),
  trashed: z.boolean().optional(),
  pin: z.boolean().optional(),
  auto: z.boolean().optional(),
  request: id.optional(),
});
export type Details = z.infer<typeof details>;
export const task = z.object({
  activity_goal: activityGoal.nullish(),
  ...base,
  priority: z.enum(["must", "should", "could"]),
  estimated_min: integer.nonnegative(),
  details: details.nullish(),
  completed_min: integer.nonnegative(),
  week_start: date,
  due_date: date.nullable(),
  rollover_count: integer.nonnegative(),
  splittable: z.boolean(),
  status: z.enum(["open", "done", "deferred"]),
});
export const settings = z
  .object({
    active_start_min: start,
    active_end_min: positive,
    notify_before_min: z.union([z.literal(0), z.literal(5), z.literal(10)]),
    notify_end_checkin: z.boolean(),
    progress_interval: z
      .enum(["once", "random", "5", "10", "20", "off"])
      .optional(),
    notify_evening_enabled: z.boolean(),
    notify_evening_min: start,
  })
  .refine((s) => s.active_end_min > s.active_start_min);
export const schema = z.object({
  version: z.literal(1),
  favorites: z.array(favorite),
  recurring_rules: z.array(rule),
  schedule_blocks: z.array(block),
  weekly_tasks: z.array(task),
  settings,
});
export type Data = z.infer<typeof schema>;
export type Block = z.infer<typeof block>;
export type Rule = z.infer<typeof rule>;
export type Favorite = z.infer<typeof favorite>;
export type Task = z.infer<typeof task>;
export type Color = z.infer<typeof color>;
export const uid = () => crypto.randomUUID();
export function isRestTemplate(item: Favorite | Rule) {
  return item.block_type
    ? item.block_type === "rest"
    : ["잠", "수면", "휴식", "점심 · 휴식"].includes(item.title);
}
export function makeBlock(
  title: string,
  date: string,
  start_min: number,
  duration: number,
  color: Color = "gold",
): Block {
  return {
    id: uid(),
    title,
    date,
    start_min,
    end_min: start_min + duration,
    color,
    status: "scheduled",
    block_type: "task",
    actual_start_at: null,
    actual_end_at: null,
    recurring_rule_id: null,
    is_recurring_override: false,
    weekly_task_id: null,
    paused_at: null,
    paused_ms: 0,
  };
}
export function makeTask(
  title: string,
  estimated_min: number,
  priority: Task["priority"] = "should",
  day = today(),
): Task {
  return {
    id: uid(),
    title,
    estimated_min,
    priority,
    color: "gold",
    completed_min: 0,
    week_start: monday(day),
    due_date: null,
    rollover_count: 0,
    splittable: false,
    status: "open",
  };
}
export function seed(day = today()): Data {
  const favorites: Favorite[] = [
    ["헬스장 운동", 60, "mint"],
    ["영어 공부", 40, "lavender"],
    ["독서", 70, "lavender"],
    ["프로젝트 집중", 120, "gold"],
    ["점심 · 휴식", 60, "slate"],
    ["가벼운 산책", 30, "mint"],
  ].map(([title, n, c], i) => ({
    id: uid(),
    title: String(title),
    duration_min: Number(n),
    color: c as Color,
    sort_order: i,
  }));
  const recurring_rules: Rule[] = [
    ["잠", 60, 420, "blue", [0, 1, 2, 3, 4, 5, 6]],
    ["프로젝트 진행", 540, 180, "gold", [1, 2, 3, 4, 5]],
    ["독서", 540, 70, "lavender", [0, 6]],
    ["영어 공부", 620, 60, "lavender", [0, 6]],
    ["헬스장 운동", 1020, 60, "mint", [1, 3, 5, 6]],
  ].map(([t, s, n, c, d]) => ({
    id: uid(),
    title: t as string,
    start_min: s as number,
    duration_min: n as number,
    color: c as Color,
    days_of_week: d as number[],
    block_type: t === "잠" ? "rest" : "task",
    is_active: true,
    starts_on: null,
  }));
  const weekly_tasks = [
    makeTask("주간 기획서 초안 작성", 120, "must", day),
    makeTask("프로젝트 발표 준비", 180, "must", day),
    makeTask("헬스장 운동 (주 3회)", 180, "should", day),
    makeTask("영어 리스닝 복습", 60, "should", day),
    makeTask("책상 및 파일 정리", 45, "could", day),
  ];
  weekly_tasks[0].completed_min = 60;
  weekly_tasks[0].splittable = true;
  weekly_tasks[0].due_date = plus(monday(day), 2);
  weekly_tasks[2].completed_min = 120;
  weekly_tasks[2].splittable = true;
  weekly_tasks[2].color = "mint";
  weekly_tasks[2].activity_goal = {
    ruleIds: [recurring_rules[4].id],
    favoriteIds: [favorites[0].id],
    initialMin: 120,
    targets: [],
  };
  weekly_tasks[4].rollover_count = 3;
  const lunch = makeBlock("점심 식사", day, 720, 60, "slate");
  lunch.status = "done";
  lunch.block_type = "rest";
  const project = makeBlock(weekly_tasks[0].title, day, 840, 60);
  project.weekly_task_id = weekly_tasks[0].id;
  const schedule_blocks = [
    lunch,
    project,
    makeBlock("치과 예약", day, 930, 60, "slate"),
  ];
  if (![1, 3, 5, 6].includes(new Date(day + "T12:00:00").getDay()))
    schedule_blocks.push({
      ...makeBlock("헬스장 운동", day, 1020, 60, "mint"),
      weekly_task_id: weekly_tasks[2].id,
    });
  return {
    version: 1,
    favorites,
    recurring_rules,
    weekly_tasks,
    schedule_blocks,
    settings: {
      active_start_min: 480,
      active_end_min: 1380,
      notify_before_min: 5,
      notify_end_checkin: true,
      notify_evening_enabled: true,
      notify_evening_min: 1260,
    },
  };
}

export function emptyPlanner(): Data {
  const settings = seed().settings;
  return {
    version: 1,
    settings: { ...settings, progress_interval: "once" },
    favorites: [],
    weekly_tasks: [],
    recurring_rules: [],
    schedule_blocks: [],
  };
}
