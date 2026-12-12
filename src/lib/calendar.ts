import { type Data, type Block, type Rule } from "./model";
import { dateOf, plus, stamp } from "./time";
export function occurrence(rule: Rule, date: string): Block {
  const tail = (
    BigInt("0x" + rule.id.slice(-12)) ^ BigInt(date.replaceAll("-", ""))
  )
    .toString(16)
    .padStart(12, "0");
  return {
    id: rule.id.slice(0, -12) + tail,
    title: rule.title,
    date,
    start_min: rule.start_min,
    end_min: rule.start_min + rule.duration_min,
    color: rule.color,
    block_type: rule.block_type,
    status: "scheduled",
    recurring_rule_id: rule.id,
    is_recurring_override: false,
    weekly_task_id: null,
    actual_start_at: null,
    actual_end_at: null,
    paused_at: null,
    paused_ms: 0,
  };
}
export function expandRecurringForRange(
  rules: Rule[],
  blocks: Block[],
  first: string,
  last: string,
): Block[] {
  const rows = blocks.filter((b) => b.date >= first && b.date <= last);
  const known = new Set(rows.map((b) => b.date + "/" + b.recurring_rule_id));
  for (let day = first; day <= last; day = plus(day, 1)) {
    for (const r of rules)
      if (
        r.is_active &&
        (!r.starts_on || day >= r.starts_on) &&
        r.days_of_week.includes(dateOf(day).getDay()) &&
        !known.has(day + "/" + r.id)
      )
        rows.push(occurrence(r, day));
  }
  return rows
    .filter((b) => b.status !== "excluded")
    .sort((a, b) => a.date.localeCompare(b.date) || a.start_min - b.start_min);
}
export function activeGoals(d: Data, date: string) {
  return d.weekly_tasks.filter(
    (t) =>
      t.activity_goal &&
      t.week_start <= date &&
      (!t.activity_goal.archivedFrom || t.activity_goal.archivedFrom > date),
  );
}
export function linkedGoal(
  d: Data,
  date: string,
  type: "ruleIds" | "favoriteIds",
  id: string,
) {
  return activeGoals(d, date).find((t) => t.activity_goal?.[type].includes(id));
}
export function range(d: Data, first: string, last = first) {
  return expandRecurringForRange(
    d.recurring_rules,
    d.schedule_blocks,
    first,
    last,
  ).map((b) => {
    if (
      b.weekly_task_id ||
      !b.recurring_rule_id ||
      b.is_recurring_override ||
      b.block_type === "rest"
    )
      return b;
    const goal = linkedGoal(d, b.date, "ruleIds", b.recurring_rule_id);
    return goal ? { ...b, weekly_task_id: goal.id } : b;
  });
}
export function saveBlock(d: Data, b: Block) {
  const row = { ...b, is_recurring_override: !!b.recurring_rule_id };
  d.schedule_blocks = d.schedule_blocks.filter((x) => x.id !== b.id);
  d.schedule_blocks.push(row);
}
export function moveBlock(
  d: Data,
  b: Block,
  date: string,
  start_min: number,
  length = b.end_min - b.start_min,
) {
  if (
    !Number.isInteger(start_min) ||
    !Number.isInteger(length) ||
    start_min < 0 ||
    start_min + length > 1440 ||
    length < 1
  )
    throw Error("같은 날 안에서 시작과 종료 시각을 선택해 주세요.");
  const end_min = start_min + length;
  const moved = { ...b, date, start_min, end_min };
  if (date !== b.date || start_min !== b.start_min || end_min !== b.end_min) {
    if (
      b.status === "done" ||
      (b.status === "in_progress" &&
        (date !== b.date || start_min !== b.start_min))
    )
      moved.actual_start_at = stamp(date, start_min);
    if (b.status === "done") moved.actual_end_at = stamp(date, end_min);
  }
  if (b.recurring_rule_id && date !== b.date) {
    saveBlock(d, { ...b, status: "excluded" });
    moved.id = crypto.randomUUID();
    moved.recurring_rule_id = null;
  }
  saveBlock(d, moved);
  return moved;
}
export function freeSlot(
  rows: Block[],
  start: number,
  end: number,
  length: number,
) {
  let cursor = start;
  for (const b of [...rows].sort((a, b) => a.start_min - b.start_min)) {
    if (b.status === "excluded" || b.end_min <= cursor) continue;
    if (cursor + length <= b.start_min) break;
    cursor = Math.max(cursor, b.end_min);
  }
  return cursor + length <= end ? cursor : null;
}
/**
 * Permanently removes a recurring rule. Rows already recorded from it keep
 * their history as one-off blocks (`recurring_rule_id = null`, matching the
 * DB FK `on delete set null`); bare exclusion tombstones are dropped.
 */
export function deleteRule(d: Data, id: string) {
  d.recurring_rules = d.recurring_rules.filter((r) => r.id !== id);
  d.schedule_blocks = d.schedule_blocks
    .filter((b) => !(b.recurring_rule_id === id && b.status === "excluded"))
    .map((b) =>
      b.recurring_rule_id === id
        ? { ...b, recurring_rule_id: null, is_recurring_override: false }
        : b,
    );
}
