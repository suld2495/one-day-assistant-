import type { Block, Data } from "./model";
import { freeSlot, range, saveBlock } from "./calendar";
import { rippleScheduleOnComplete } from "./scheduler";
import {
  finishFocus,
  persistDiff,
  saveCompletedBlock,
  timing,
  blockFocusMinutes,
} from "./focus";
import { minute, plus, stamp, today } from "./time";

export function dayTotals(rows: Block[], now: Date) {
  let done = 0,
    actual = 0;
  for (const row of rows) {
    if (row.block_type === "rest") continue;
    if (row.status === "done") {
      done++;
      actual += blockFocusMinutes(row);
    } else if (row.status === "in_progress" && row.date === today(now)) {
      actual += Math.floor(timing(row, now).elapsed / 60000);
    }
  }
  return { done, actual };
}

export function dayState(rows: Block[], min: number) {
  const running = rows.find((b) => b.status === "in_progress");
  const current =
    running ??
    rows.find(
      (b) => b.status === "scheduled" && b.start_min <= min && min < b.end_min,
    );
  const next = rows.find(
    (b) =>
      b.id !== current?.id &&
      b.status === "scheduled" &&
      b.start_min >= (running?.start_min ?? min),
  );
  return { current, next };
}

/**
 * How a live block ends when the user ends the record. Nothing ends on its
 * own at the planned time: forgetting to stop the timer is fixed by picking
 * the end here, including a time typed in by hand.
 */
export type CompleteEndChoice =
  | { kind: "planned" }
  | { kind: "now" }
  | { kind: "custom"; endMin: number };

function resolveCompleteEnd(old: Block, choice: CompleteEndChoice, now: Date) {
  const day = today(now);
  if (day < old.date || (day === old.date && minute(now) < old.start_min))
    throw Error("시작 전 일정이에요.");
  const planned = timing(old, now);
  if (choice.kind === "planned") {
    // A stopwatch record has no planned end: its end_min is a one-minute
    // placeholder, so ending "as planned" would erase the record.
    if (old.capture?.stopwatch)
      throw Error("스톱워치 기록은 예정 종료 시각이 없어요.");
    if (planned.end > now.getTime())
      throw Error(
        "예정 종료 시각이 아직 오지 않았어요. 지금 시각으로 종료하거나 직접 입력해 주세요.",
      );
    return { at: planned.end, endMin: old.end_min };
  }
  if (choice.kind === "custom") {
    if (
      !Number.isInteger(choice.endMin) ||
      choice.endMin < 1 ||
      choice.endMin > 1440
    )
      throw Error("종료 시각을 입력해 주세요.");
    const at = Date.parse(stamp(old.date, choice.endMin));
    if (at <= planned.start)
      throw Error("종료 시각은 시작 시각 이후로 정해 주세요.");
    if (at > now.getTime())
      throw Error("종료 시각은 현재 시각 이전으로 정해 주세요.");
    return { at, endMin: choice.endMin };
  }
  return day > old.date
    ? { at: Date.parse(stamp(old.date, 1440)), endMin: 1440 }
    : { at: now.getTime(), endMin: Math.max(old.start_min + 1, minute(now)) };
}

function finishAt(block: Block, at: number): Block {
  const finished = finishFocus(block, new Date(at));
  // A break still running past the chosen end only counts up to that end
  // (finishFocus already stops it there). The stored break total can also
  // exceed the recorded span when the end is moved back before a long
  // break, so keep it inside the record it describes.
  const span = Math.max(0, at - Date.parse(finished.actual_start_at!));
  return { ...finished, paused_ms: Math.min(finished.paused_ms, span) };
}

/** The record a choice would save, for previews. Throws on a bad choice. */
export function previewCompleteEnd(
  block: Block,
  choice: CompleteEndChoice,
  now: Date,
): Block {
  const { at, endMin } = resolveCompleteEnd(block, choice, now);
  return finishAt({ ...block, end_min: endMin }, at);
}

export function completeAt(
  data: Data,
  block: Block,
  choice: CompleteEndChoice,
  now: Date,
) {
  const rows = range(data, block.date);
  const old = rows.find((b) => b.id === block.id);
  if (!old || old.status === "done") throw Error("완료할 수 없는 일정이에요.");
  const { at, endMin: end } = resolveCompleteEnd(old, choice, now);
  let after: Block[],
    overflow = false;
  try {
    after = old.capture
      ? rows.map((b) => (b.id === old.id ? { ...old, end_min: end } : b))
      : rippleScheduleOnComplete(rows, old.id, end);
  } catch {
    overflow = true;
    after = rows.map((b) => (b.id === old.id ? { ...old, end_min: end } : b));
  }
  const finished = finishAt(after.find((b) => b.id === old.id)!, at);
  persistDiff(
    data,
    rows,
    after.filter((b) => b.id !== old.id),
  );
  saveCompletedBlock(data, finished);
  return {
    kind: "complete" as const,
    original: old,
    block: finished,
    overflow,
    shifted: rows.flatMap((b, i) =>
      b.id !== old.id && b !== after[i] ? [{ before: b, after: after[i] }] : [],
    ),
    next: after.find(
      (b) =>
        b.id !== old.id &&
        b.status === "scheduled" &&
        b.start_min >= old.start_min &&
        b.end_min > end,
    ),
  };
}

export function completeNow(data: Data, block: Block, now: Date) {
  return completeAt(data, block, { kind: "now" }, now);
}

// Keep the running timer and its breaks intact. A gap absorbs an overrun
// before any later block has to move.
export function extensionPreview(data: Data, block: Block, now: Date) {
  const rows = range(data, block.date);
  const old = rows.find((b) => b.id === block.id);
  if (
    !old ||
    old.status === "done" ||
    old.date !== today(now) ||
    (old.status !== "in_progress" &&
      (old.start_min > minute(now) || old.end_min <= minute(now)))
  )
    throw Error("진행 중인 일정을 다시 확인해 주세요.");
  const end = Math.max(old.end_min, minute(now)) + 10;
  if (end > 1440) throw Error("자정을 넘겨 연장할 수 없어요.");
  const after = rippleScheduleOnComplete(rows, old.id, end);
  const updated = { ...old, end_min: end };
  const moved = rows.flatMap((before, i) =>
    before.id !== old.id && before !== after[i]
      ? [{ before, after: after[i] }]
      : [],
  );
  return { updated, moved };
}

export function applyExtension(
  data: Data,
  plan: ReturnType<typeof extensionPreview>,
  now: Date,
) {
  const fresh = extensionPreview(data, plan.updated, now);
  if (JSON.stringify(fresh) !== JSON.stringify(plan))
    throw Error("시간표가 달라졌어요. 변경 내용을 다시 확인해 주세요.");
  saveBlock(data, fresh.updated);
  for (const m of fresh.moved) saveBlock(data, m.after);
}

export function reviewable(rows: Block[]) {
  return rows.filter(
    (b) => b.status === "scheduled" && b.block_type === "task",
  );
}
export function tomorrowSlots(
  data: Data,
  day: string,
  rows: Block[],
  selected?: Set<string>,
) {
  const tomorrow = plus(day, 1),
    booked = range(data, tomorrow);
  const slots = new Map<string, number | null>();
  for (const b of reviewable(rows)) {
    const n = b.end_min - b.start_min;
    const s = freeSlot(
      booked,
      data.settings.active_start_min,
      data.settings.active_end_min,
      n,
    );
    slots.set(b.id, s);
    if (s !== null && (!selected || selected.has(b.id)))
      booked.push({ ...b, date: tomorrow, start_min: s, end_min: s + n });
  }
  return slots;
}

// A sudden event only reschedules the unworked portion of a running block.
// A later interruption shortens its reservation without stopping the clock early.
export function interruptionPlan(
  running: Block,
  at: number,
  start: number,
  remainderId: string,
) {
  // All visible intervals use whole minutes, including a start and stop in the same minute.
  const until = Math.max(at, start, running.start_min + 1);
  const remainder: Block | undefined =
    until < running.end_min
      ? {
          ...running,
          id: remainderId,
          start_min: until,
          check_ins: undefined,
          status: "scheduled",
          actual_start_at: null,
          actual_end_at: null,
          paused_at: null,
          paused_ms: 0,
          recurring_rule_id: null,
          is_recurring_override: false,
        }
      : undefined;
  return { running, until, remainder, stopNow: start <= at };
}

export function applyInterruption(
  d: Data,
  plan: ReturnType<typeof interruptionPlan>,
  now: Date,
) {
  const b = range(d, plan.running.date).find((b) => b.id === plan.running.id);
  if (
    !b ||
    b.status !== "in_progress" ||
    b.actual_start_at !== plan.running.actual_start_at ||
    b.end_min !== plan.running.end_min ||
    b.date !== today(now)
  )
    throw Error("진행 중인 일정이 바뀌었어요. 다시 확인해 주세요.");
  if (plan.stopNow) {
    const end =
      minute(now) <= plan.until ? now : new Date(stamp(b.date, plan.until));
    saveCompletedBlock(d, finishFocus({ ...b, end_min: plan.until }, end));
  } else if (plan.until < b.end_min)
    saveBlock(d, { ...b, end_min: plan.until });
}

// A timer left running across midnight needs a chosen end, not elapsed
// calendar days of work. The original reservation remains recoverable.
export function resolvePastTimer(
  d: Data,
  block: Block,
  end: number | null,
  now: Date,
) {
  const row = range(d, block.date).find((b) => b.id === block.id);
  if (
    !row ||
    row.status !== "in_progress" ||
    row.date >= today(now) ||
    row.actual_start_at !== block.actual_start_at
  )
    throw Error("이전 타이머 상태를 다시 확인해 주세요.");
  if (end === null) {
    saveBlock(d, {
      ...row,
      check_ins: undefined,
      status: "scheduled",
      actual_start_at: null,
      actual_end_at: null,
      paused_at: null,
      paused_ms: 0,
    });
    return;
  }
  if (!Number.isInteger(end) || end <= row.start_min || end > 1440)
    throw Error("시작 이후의 종료 시각을 선택해 주세요.");
  saveCompletedBlock(
    d,
    finishFocus({ ...row, end_min: end }, new Date(stamp(row.date, end))),
  );
}
