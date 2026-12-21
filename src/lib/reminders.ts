import { type Block, type Data } from "./model";
import { minute, stamp, today } from "./time";
import { timing, type FocusPreferences } from "./focus";

export type Reminder = {
  key: string;
  kind: "start" | "end" | "evening" | "break-end";
  title: string;
  body: string;
  block?: Block;
};

export function dueReminders(
  rows: Block[],
  settings: Data["settings"],
  now: Date,
  focus?: ReadonlyMap<string, FocusPreferences>,
): Reminder[] {
  const day = today(now),
    time = now.getTime();
  const notices: Reminder[] = [];
  function due(at: number) {
    return at <= time && time - at < 60000;
  }
  function active(min: number) {
    return min >= settings.active_start_min && min <= settings.active_end_min;
  }
  for (const b of rows) {
    if (b.status !== "scheduled" && b.status !== "in_progress") continue;
    const before = settings.notify_before_min;
    const lead = b.start_min - before;
    if (
      before &&
      b.status === "scheduled" &&
      active(lead) &&
      due(Date.parse(stamp(b.date, lead)))
    ) {
      notices.push({
        kind: "start",
        key: b.id + "/start/" + b.start_min,
        title: b.title,
        body: before + "분 뒤 시작해요.",
        block: b,
      });
    }
    if (
      !b.capture?.stopwatch &&
      settings.notify_end_checkin &&
      active(b.end_min)
    ) {
      const end =
        b.status === "in_progress"
          ? timing(b, now).end
          : Date.parse(stamp(b.date, b.end_min));
      if (due(end))
        notices.push({
          kind: "end",
          key: b.id + "/end/" + end,
          title: b.title,
          body: "예정 종료 시각이에요. 끝났나요?",
          block: b,
        });
    }
    // Break end is a trigger other surfaces (e.g. an agent checking
    // dueReminders periodically) can watch, not just the timer screen.
    // A wider window than the other kinds keeps a periodic checker from
    // missing it; the key identifies the same break for deduplication.
    const prefs = focus?.get(b.id);
    if (
      b.status === "in_progress" &&
      b.paused_at &&
      prefs &&
      prefs.breakStartedAt === b.paused_at &&
      prefs.breakMinutes !== null
    ) {
      const breakEnd =
        Date.parse(b.paused_at) + prefs.breakMinutes * 60000;
      if (breakEnd <= time && time - breakEnd < 5 * 60000)
        notices.push({
          kind: "break-end",
          key: b.id + "/break-end/" + breakEnd,
          title: b.title,
          body: "휴식 시간이 끝났어요. 준비되면 집중을 다시 시작해 주세요.",
          block: b,
        });
    }
  }
  if (
    settings.notify_evening_enabled &&
    minute(now) === settings.notify_evening_min
  ) {
    notices.push({
      kind: "evening",
      key: day + "/evening",
      title: "하루 정리",
      body: "오늘 남은 일을 정리할까요?",
    });
  }
  return notices;
}
