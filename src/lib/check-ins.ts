import { pauseFocus, timing } from "./focus";
import type { Block, CheckIn, Data } from "./model";
import { today } from "./time";

const minute = 60000;
export const retryAfter = 3 * minute;
type Interval = Data["settings"]["progress_interval"];
export type Reply = NonNullable<CheckIn["answer"]>;
export const replyLabels: Record<Reply, string> = {
  focused: "진행 중",
  distracted: "딴짓했어요",
  stuck: "막혔어요",
  break: "휴식 시작",
  skipped: "미응답",
};

// Use the same draw across tabs and reloads. A short task gets one halfway check.
export function checkDelay(b: Block, interval: Interval) {
  if (interval === "off") return Infinity;
  const last = b.check_ins?.at(-1);
  if (interval === "once") {
    if (last) return Infinity;
    const length = b.end_min - b.start_min;
    return b.capture?.stopwatch
      ? 20 * minute
      : length < 10
        ? Infinity
        : (length * minute) / 2;
  }
  if (last?.answer === "skipped") return retryAfter;
  if (interval && interval !== "random") return Number(interval) * minute;
  const seed = b.id + (last?.answeredAt ?? b.actual_start_at ?? b.date);
  let n = 0;
  for (const c of seed) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0;
  const delay = 10 + (n % 21);
  const length = b.end_min - b.start_min;
  return (!last && length <= delay ? length / 2 : delay) * minute;
}

export function progressState(b: Block, interval: Interval, now: Date) {
  if (
    b.status !== "in_progress" ||
    b.block_type !== "task" ||
    b.paused_at ||
    interval === "off" ||
    b.date !== today(now)
  )
    return null;
  interval ??= "once";
  const { elapsed, remaining, wait } = timing(b, now);
  if (wait || (!b.capture?.stopwatch && remaining <= 0)) return null;
  const last = b.check_ins?.at(-1);
  if (last && !last.answer) {
    return {
      question: last,
      followUp:
        interval !== "once" &&
        (elapsed - last.elapsed >= retryAfter ||
          b.check_ins?.at(-2)?.answer === "skipped"),
    };
  }
  if (elapsed < (last?.elapsed ?? 0) + checkDelay(b, interval)) return null;
  return { question: null, followUp: false };
}

export function recordCheck(
  d: Data,
  block: Block,
  now: Date,
  reply?: { askedAt: string; answer: Reply; note: string },
) {
  const row = d.schedule_blocks.find((item) => item.id === block.id);
  const state = row && progressState(row, d.settings.progress_interval, now);
  if (
    !row ||
    !state ||
    row.actual_start_at !== block.actual_start_at ||
    state.question?.askedAt !== reply?.askedAt
  )
    throw Error("진행 중인 일정이나 답변이 바뀌었어요.");
  const elapsed = timing(row, now).elapsed;
  if (reply && state.question) {
    Object.assign(state.question, {
      answer: reply.answer,
      answeredAt: now.toISOString(),
      elapsed,
      note: reply.note.trim() || undefined,
    });
    if (reply.answer === "break") Object.assign(row, pauseFocus(row, now));
  } else {
    (row.check_ins ??= []).push({ askedAt: now.toISOString(), elapsed });
  }
}
