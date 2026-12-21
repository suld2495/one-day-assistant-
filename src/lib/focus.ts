import { type Block, type Data } from "./model";
import { moveBlock, range, saveBlock } from "./calendar";
import { pullNextBlocks } from "./scheduler";
import { clock, duration, minute, stamp, today } from "./time";
import { z } from "zod";

// The calendar has minute slots. A running timer stores its precise origin
// inside that slot. Older records may have a separate, later open timestamp.
function startInstant(b: Block) {
  const slot = Date.parse(stamp(b.date, b.start_min));
  const saved = b.actual_start_at ? Date.parse(b.actual_start_at) : slot;
  return saved >= slot && saved < slot + 60000 ? saved : slot;
}

export function timing(b: Block, now: Date) {
  const start = startInstant(b);
  const end = Math.min(
    Date.parse(stamp(b.date, 1440)),
    start + (b.end_min - b.start_min) * 60000,
  );
  const nowMs = now.getTime();
  const at = b.paused_at ? Math.min(nowMs, Date.parse(b.paused_at)) : nowMs;
  const elapsed = Math.max(0, at - start - b.paused_ms);
  const pausedTotal =
    b.paused_ms +
    (b.paused_at ? Math.max(0, nowMs - Date.parse(b.paused_at)) : 0);
  const waitUntil = isRestWaiting(b, nowMs)
    ? Date.parse(b.actual_start_at!)
    : start;
  const wait =
    b.status === "scheduled" || isRestWaiting(b, nowMs)
      ? Math.max(0, waitUntil - nowMs)
      : 0;
  const remaining =
    end - Math.max(nowMs, b.status === "in_progress" ? start : 0);
  return {
    start,
    end,
    waitUntil,
    elapsed,
    pausedTotal,
    wait,
    remaining,
    seconds: Math.ceil(Math.abs(wait || remaining) / 1000),
  };
}

export function pauseFocus(b: Block, now: Date): Block {
  if (b.status !== "in_progress" || b.paused_at) return b;
  return { ...b, paused_at: now.toISOString() };
}

export function resumeFocus(b: Block, now: Date): Block {
  if (b.status !== "in_progress" || !b.paused_at) return b;
  return { ...b, paused_at: null, paused_ms: timing(b, now).pausedTotal };
}

export function finishFocus(b: Block, now: Date): Block {
  return {
    ...b,
    status: "done",
    actual_start_at: new Date(startInstant(b)).toISOString(),
    actual_end_at: now.toISOString(),
    paused_ms: timing(b, now).pausedTotal,
    paused_at: null,
  };
}

const legacyRhythmBreaks: Record<number, number> = { 25: 5, 50: 10, 90: 15 };
export const focusMinutesSchema = z.number().int().positive();
export const focusPreferencesSchema = z
  .object({
    runStart: z.string().nullable(),
    rhythm: z.number().int().nonnegative(),
    rhythmBreakMinutes: focusMinutesSchema.optional(),
    sessionElapsed: z.number().nonnegative(),
    breakStartedAt: z.string().nullable(),
    breakMinutes: focusMinutesSchema.nullable(),
    focusNotified: z.boolean(),
    breakNotified: z.boolean(),
  })
  .transform((value) => ({
    ...value,
    // Preserve the break duration in settings saved before independent selection.
    rhythmBreakMinutes:
      value.rhythmBreakMinutes ?? legacyRhythmBreaks[value.rhythm] ?? 10,
  }));
export type FocusPreferences = z.infer<typeof focusPreferencesSchema>;
export function defaultFocusPreferences(b?: Block): FocusPreferences {
  return {
    runStart: b?.actual_start_at ?? null,
    rhythm: 0,
    rhythmBreakMinutes: 10,
    sessionElapsed: 0,
    breakStartedAt: null,
    breakMinutes: null,
    focusNotified: false,
    breakNotified: false,
  };
}
export function rhythmTiming(b: Block, now: Date, prefs: FocusPreferences) {
  const t = timing(b, now);
  const breakElapsed = b.paused_at
    ? Math.max(0, now.getTime() - Date.parse(b.paused_at))
    : 0;
  const breakMinutes =
    prefs.breakStartedAt === b.paused_at ? prefs.breakMinutes : null;
  return {
    focusRemaining:
      prefs.rhythm * 60000 - Math.max(0, t.elapsed - prefs.sessionElapsed),
    breakElapsed,
    breakRemaining:
      breakMinutes === null ? null : breakMinutes * 60000 - breakElapsed,
  };
}

export function startRhythmSession(
  prefs: FocusPreferences,
  elapsed: number,
  rhythm = prefs.rhythm,
  rhythmBreakMinutes = prefs.rhythmBreakMinutes,
): FocusPreferences {
  return {
    ...prefs,
    rhythm,
    rhythmBreakMinutes,
    sessionElapsed: elapsed,
    breakStartedAt: null,
    breakMinutes: null,
    focusNotified: false,
    breakNotified: false,
  };
}

/** Saves every row the scheduler actually changed. */
export function persistDiff(d: Data, before: Block[], after: Block[]) {
  after.forEach((b) => {
    if (before.find((x) => x.id === b.id) !== b) saveBlock(d, b);
  });
}

/** Switches a block to `in_progress`; only one timer may run at a time. */
export function activeBlock(
  d: Data,
  b: Block,
  startIso = stamp(b.date, b.start_min),
) {
  if (
    d.schedule_blocks.some((x) => x.id !== b.id && x.status === "in_progress")
  )
    throw Error("진행 중인 타이머를 먼저 완료해 주세요.");
  const active: Block = {
    ...b,
    check_ins: undefined,
    status: "in_progress",
    actual_start_at: startIso,
    actual_end_at: null,
    paused_at: null,
    paused_ms: 0,
  };
  saveBlock(d, active);
  return active;
}

export function startFocus(d: Data, b: Block, now: Date, fromNow = false) {
  if (b.date !== today(now))
    throw Error("오늘 일정에서 타이머를 시작할 수 있어요.");
  const current = range(d, b.date).find((row) => row.id === b.id);
  if (!current || current.status === "done")
    throw Error("시작할 수 있는 일정이 없어요.");
  if (current.status === "in_progress") return current;

  const min = minute(now);
  const start = fromNow ? min : Math.min(min, current.start_min);
  const end =
    start > current.start_min && start < current.end_min
      ? current.end_min
      : start + current.end_min - current.start_min;
  if (end > 1440) throw Error("자정을 넘어요. 소요시간을 먼저 조정해 주세요.");
  return activeBlock(
    d,
    {
      ...current,
      start_min: start,
      end_min: end,
    },
    fromNow || min <= current.start_min ? now.toISOString() : undefined,
  );
}

/**
 * Rest-wait: moves the next block (and the chain glued to it) to `start`
 * but keeps it `scheduled`, so other timers stay available and the DB
 * `start_soon` push is still queued for the new start time.
 */
export function planRestWait(d: Data, id: string, date: string, start: number) {
  const rows = range(d, date);
  if (!rows.some((b) => b.id === id && b.status === "scheduled"))
    throw Error("다음 일정을 다시 확인해 주세요.");
  const after = pullNextBlocks(rows, id, start);
  persistDiff(d, rows, after);
  const b = after.find((x) => x.id === id);
  if (!b) throw Error("다음 일정을 찾을 수 없어요.");
  saveBlock(d, {
    ...b,
    check_ins: undefined,
    status: "scheduled",
    actual_start_at: null,
    paused_at: null,
    paused_ms: 0,
  });
  return b;
}

/**
 * Starts a waiting block right now (button or countdown reaching 0).
 * Starting early pulls the chain forward. A late start keeps the saved times.
 */
export function startWaiting(
  d: Data,
  id: string,
  date: string,
  nowMin: number,
  nowIso: string,
  manual = false,
) {
  const nowMs = Date.parse(nowIso);
  if (today(new Date(nowMs)) !== date)
    throw Error("오늘 일정에서 타이머를 시작할 수 있어요.");
  const previous = d.schedule_blocks.find((row) => row.id === id);
  const skippingLegacyWait = previous && isRestWaiting(previous, nowMs);
  cancelWaiting(d, id, nowMs);
  const rows = range(d, date),
    b = rows.find((x) => x.id === id);
  if (!b) throw Error("다음 일정을 찾을 수 없어요.");
  if (b.status === "in_progress") return b;
  if (b.status !== "scheduled") throw Error("이미 완료된 일정이에요.");
  if (!skippingLegacyWait && nowMin >= b.start_min) {
    if (manual) return startFocus(d, b, new Date(nowIso), true);
    return activeBlock(d, b);
  }
  const start = Math.min(nowMin, 1440 - (b.end_min - b.start_min));
  const after = pullNextBlocks(rows, id, start);
  persistDiff(d, rows, after);
  return activeBlock(
    d,
    after.find((x) => x.id === id)!,
    nowIso,
  );
}

/**
 * Legacy rows were set to `in_progress` with a future `actual_start_at`
 * while resting; they are treated as waiting so the user is never locked.
 */
export function isRestWaiting(b: Block, nowMs: number) {
  return (
    b.status === "in_progress" &&
    !!b.actual_start_at &&
    Date.parse(b.actual_start_at) > nowMs &&
    Date.parse(b.actual_start_at) >= Date.parse(stamp(b.date, b.start_min + 1))
  );
}

/** Leaves the rest-wait: the block stays (or returns to) `scheduled`. */
export function cancelWaiting(d: Data, id: string, nowMs: number) {
  const b = d.schedule_blocks.find((x) => x.id === id);
  if (b && isRestWaiting(b, nowMs))
    saveBlock(d, {
      ...b,
      check_ins: undefined,
      status: "scheduled",
      actual_start_at: null,
      paused_at: null,
      paused_ms: 0,
    });
}

/** Minutes of real work; a started-and-completed block counts at least 1. */
export function workedMinutes(
  startIso: string,
  endIso: string,
  pausedMs: number,
) {
  const elapsed = Date.parse(endIso) - Date.parse(startIso) - pausedMs;
  return elapsed > 0 ? Math.max(1, Math.floor(elapsed / 60000)) : 0;
}

export function blockFocusMinutes(b: Block): number {
  if (b.actual_start_at && b.actual_end_at)
    return workedMinutes(b.actual_start_at, b.actual_end_at, b.paused_ms);
  if (b.status !== "done") return 0;
  return Math.max(0, b.end_min - b.start_min - Math.floor(b.paused_ms / 60000));
}

export function recordedMs(b: Block) {
  return b.actual_start_at && b.actual_end_at
    ? Math.max(
        0,
        Date.parse(b.actual_end_at) -
          Date.parse(b.actual_start_at) -
          b.paused_ms,
      )
    : blockFocusMinutes(b) * 60000;
}

// The stored timestamps are precise. The planner totals use whole minutes
// and count a completed, non-empty session as at least one minute.
export function recordedDuration(b: Block) {
  const ms = recordedMs(b);
  if (ms > 0 && ms < 60000) {
    const exact = ms < 1000 ? "1초 미만" : Math.floor(ms / 1000) + "초";
    return exact + " (1분 집계)";
  }
  return duration(blockFocusMinutes(b));
}

function adjustTaskProgress(d: Data, b: Block, minutes: number) {
  const task = d.weekly_tasks.find((t) => t.id === b.weekly_task_id);
  if (!task || task.activity_goal || minutes === 0) return;
  task.completed_min = Math.max(0, task.completed_min + minutes);
  if (task.details) return;
  if (task.completed_min >= task.estimated_min) task.status = "done";
  else if (minutes < 0 && task.status === "done") task.status = "open";
}

export function saveCompletedBlock(d: Data, b: Block) {
  const previous = d.schedule_blocks.find((row) => row.id === b.id);
  if (previous?.status === "done") return;
  saveBlock(d, b);
  adjustTaskProgress(d, b, blockFocusMinutes(b));
}

/** For retrospective entries only. Live completion uses completeNow. */
export function markBlockDone(d: Data, b: Block, now = new Date()) {
  const current =
    range(d, b.date).find((row) => row.id === b.id) ??
    d.schedule_blocks.find((row) => row.id === b.id) ??
    b;
  if (current.status === "done" || current.status === "excluded") return;
  const end = stamp(current.date, current.end_min);
  const pauseEnd = Math.min(now.getTime(), Date.parse(end));
  const activePause = current.paused_at
    ? Math.max(0, pauseEnd - Date.parse(current.paused_at))
    : 0;
  saveCompletedBlock(d, {
    ...current,
    status: "done",
    actual_start_at: new Date(startInstant(current)).toISOString(),
    actual_end_at: end,
    paused_at: null,
    paused_ms: current.paused_ms + activePause,
  });
}

export function unmarkBlockDone(d: Data, b: Block) {
  const current = d.schedule_blocks.find((row) => row.id === b.id);
  if (current?.status !== "done") return;
  adjustTaskProgress(d, current, -blockFocusMinutes(current));
  saveBlock(d, {
    ...current,
    check_ins: undefined,
    status: "scheduled",
    actual_start_at: null,
    actual_end_at: null,
    paused_at: null,
  });
}

export function editFocusBlock(
  d: Data,
  b: Block,
  date: string,
  start: number,
  length: number,
) {
  const current = range(d, b.date).find((row) => row.id === b.id);
  if (!current) throw Error("일정을 찾을 수 없어요.");
  const moved = moveBlock(d, current, date, start, length);
  if (current.status === "done")
    adjustTaskProgress(
      d,
      moved,
      blockFocusMinutes(moved) - blockFocusMinutes(current),
    );
  return moved;
}
export function recordTime(iso: string) {
  const date = new Date(iso);
  return (
    clock(minute(date)) + ":" + String(date.getUTCSeconds()).padStart(2, "0")
  );
}

export function recordFields(b: Block) {
  return {
    start: recordTime(b.actual_start_at ?? stamp(b.date, b.start_min)),
    end: recordTime(b.actual_end_at ?? stamp(b.date, b.end_min)),
    rest: Math.floor(b.paused_ms / 60000),
    restSeconds: Math.floor(b.paused_ms / 1000) % 60,
  };
}
type RecordEdit = {
  start: string;
  end: string;
  rest: number;
  restSeconds?: number;
};

export function previewRecord(b: Block, fields: RecordEdit, now: Date): Block {
  if (b.status !== "done") throw Error("완료된 기록만 수정할 수 있어요.");
  const original = recordFields(b);
  const parse = (value: string, isEnd = false) => {
    if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value))
      throw Error("시작과 종료 시각을 입력해 주세요.");
    const full = value.length === 5 ? value + ":00" : value;
    const prior = isEnd ? b.actual_end_at : b.actual_start_at;
    if (prior && full === recordTime(prior)) return Date.parse(prior);
    if (isEnd && full === "00:00:00") return Date.parse(stamp(b.date, 1440));
    return Date.parse(b.date + "T" + full + "+09:00");
  };
  const start = parse(fields.start),
    end = parse(fields.end, true);
  if (
    start < Date.parse(stamp(b.date, 0)) ||
    end > Date.parse(stamp(b.date, 1440)) ||
    end <= start
  )
    throw Error("종료 시각은 같은 날 시작 시각 이후로 정해 주세요.");
  if (end > now.getTime()) throw Error("현재 시각까지만 기록할 수 있어요.");
  const { rest, restSeconds = 0 } = fields;
  if (
    !Number.isInteger(rest) ||
    rest < 0 ||
    !Number.isInteger(restSeconds) ||
    restSeconds < 0 ||
    restSeconds > 59
  )
    throw Error("휴식 시간은 분과 초로 입력해 주세요.");
  const paused_ms =
    rest === original.rest && restSeconds === original.restSeconds
      ? b.paused_ms
      : (rest * 60 + restSeconds) * 1000;
  if (paused_ms > end - start) throw Error("휴식 시간이 전체 기록보다 길어요.");
  const start_min = minute(new Date(start));
  return {
    ...b,
    start_min,
    end_min: Math.max(
      start_min + 1,
      Math.floor((end - Date.parse(stamp(b.date, 0))) / 60000),
    ),
    actual_start_at: new Date(start).toISOString(),
    actual_end_at: new Date(end).toISOString(),
    paused_ms,
    paused_at: null,
  };
}

// Correct only the selected record. Any later appointments have already
// been confirmed by the completion flow and must stay in their current slots.
export function correctRecord(
  d: Data,
  b: Block,
  fields: RecordEdit,
  now: Date,
) {
  const current = d.schedule_blocks.find((row) => row.id === b.id);
  if (
    !current ||
    current.status !== "done" ||
    current.date !== b.date ||
    current.actual_start_at !== b.actual_start_at ||
    current.actual_end_at !== b.actual_end_at ||
    current.paused_ms !== b.paused_ms
  )
    throw Error("기록이 바뀌었어요. 다시 열어 확인해 주세요.");
  const corrected = previewRecord(current, fields, now);
  saveBlock(d, corrected);
  adjustTaskProgress(
    d,
    current,
    blockFocusMinutes(corrected) - blockFocusMinutes(current),
  );
  return corrected;
}
export function waitDeadline(next: Block, now: Date, rest: number | null) {
  if (next.date !== today(now))
    throw Error("오늘 시간표에서 다음 일정을 확인해 주세요.");
  if (rest === null)
    return Math.max(
      now.getTime(),
      Date.parse(stamp(next.date, next.start_min)),
    );
  const deadline = now.getTime() + rest * 60000;
  if (deadline >= Date.parse(stamp(next.date, 1440)))
    throw Error("자정을 넘겨 휴식할 수 없어요.");
  return deadline;
}
export function scheduledInstant(b: Block, until: number) {
  const slot = Date.parse(stamp(b.date, b.start_min));
  return Number.isSafeInteger(until) && until >= slot && until < slot + 60000
    ? until
    : slot;
}
