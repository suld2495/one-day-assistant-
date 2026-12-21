import {
  type Task,
  type Data,
  type Details,
  makeTask,
  uid,
  type Block,
  makeBlock,
} from "./model";
import {
  blank,
  weekdays,
  checkTask,
  firstOccurrence,
  onDay,
} from "./occurrences";
import { dateOf, plus, minute, today, monday } from "./time";
import { saveGoal, weeklyProgress } from "./goals";
import { range, saveBlock, freeSlot } from "./calendar";
import { activeBlock, startFocus } from "./focus";

export type Draft = {
  priority?: Task["priority"];
  splittable?: boolean;
  title: string;
  minutes: number;
  due: string | null;
  info: Details;
  goal: "" | "week" | "ongoing";
};
export function parseLine(
  text: string,
  day: string,
  defaultDate: string | null = null,
  ignore: string[] = [],
): Draft {
  let title = text.trim();
  const info = blank();
  info.planned = defaultDate;
  function take(key: string, re: RegExp) {
    if (ignore.includes(key)) return;
    const found = title.match(re);
    if (found) title = title.replace(found[0], " ").trim();
    return found;
  }
  const tag = take("tag", /#([^\s#]{1,60})/);
  if (tag) info.tag = tag[1];
  const time = take(
    "at",
    /(?:(오전|오후|저녁|아침)\s*)?(\d{1,2})(?:시(?!간)(?:\s*(\d{1,2})분|(\s*반))?|:(\d{2}))(?=\s|$)/,
  );
  if (time) {
    const hour = +time[2],
      m = time[4] ? 30 : Number(time[3] || time[5] || 0);
    if (hour < 24 && (!time[1] || hour <= 12) && m < 60)
      info.at =
        (time[1] ? (hour % 12) + (/오후|저녁/.test(time[1]) ? 12 : 0) : hour) *
          60 +
        m;
    else title = text.trim();
  }
  const span = take(
    "minutes",
    /(?:(\d+)\s*시간(?:\s*(\d+)\s*분)?|(\d+)\s*분)(?=\s|$)/,
  );
  const minutes = span
    ? Number(span[1] || 0) * 60 + Number(span[2] || span[3] || 0)
    : 0;
  const rep = take(
    "repeat",
    /매일|평일|주말|매월\s*말일|매월(?:\s*(\d{1,2})일)?|매주\s*([일월화수목금토](?:[,·]?[일월화수목금토])*)(?:요일)?(?=\s|$)/,
  );
  if (rep) {
    const v = rep[0];
    info.repeat =
      v === "매일"
        ? "0123456"
        : v === "평일"
          ? "12345"
          : v === "주말"
            ? "06"
            : v.includes("말일")
              ? "last"
              : v.startsWith("매월")
                ? "month"
                : [
                    ...new Set(
                      [...rep[2]]
                        .map((x) => weekdays.indexOf(x))
                        .filter((i) => i >= 0),
                    ),
                  ]
                    .sort()
                    .join("");
    if (rep[1]) {
      const num = Number(rep[1]);
      if (num > 0 && num <= 31)
        for (let i = 0; i < 65; i++) {
          const dt = plus(day, i);
          if (+dt.slice(-2) === num) {
            info.planned = dt;
            break;
          }
        }
    }
  }
  let goal: Draft["goal"] = "";
  if (!rep && minutes > 0 && !time) {
    const g = take(
      "goal",
      /이번\s*주(?:\s*목표)?(?=\s|$)|매주(?:\s*목표)?(?=\s|$)/,
    );
    if (g) goal = g[0].startsWith("매") ? "ongoing" : "week";
  }
  let due: string | null = null;
  const date = take(
    "planned",
    /(\d{4}-\d\d-\d\d|오늘|내일|모레|(?:다음\s*주\s*)?[일월화수목금토]요일)(까지)?(?=\s|$)/,
  );
  if (date) {
    const v = date[1],
      w = weekdays.indexOf(v.at(-3)!);
    const dt = v.includes("-")
      ? v
      : v === "오늘"
        ? day
        : v === "내일"
          ? plus(day, 1)
          : v === "모레"
            ? plus(day, 2)
            : v.startsWith("다음")
              ? plus(monday(day), 7 + ((w + 6) % 7))
              : plus(day, (w - dateOf(day).getDay() + 7) % 7);
    if (isNaN(dateOf(dt).getTime())) title = (date[0] + " " + title).trim();
    else if (date[2]) due = dt;
    else info.planned = dt;
  }
  if (info.repeat || info.at !== null) info.planned ??= day;
  return { title: title.replace(/\s+/g, " ").trim(), minutes, info, due, goal };
}

export function checkDraft(x: Draft) {
  if (x.info.planned && isNaN(dateOf(x.info.planned).getTime()))
    throw Error("날짜를 확인해 주세요.");
  if (!x.title.trim()) throw Error("할 일 이름을 적어 주세요.");
  if (x.title.length > 180 || x.info.tag.length > 60)
    throw Error("제목은 180자, 분류는 60자까지 가능해요.");
  if (
    !Number.isInteger(x.minutes) ||
    x.minutes < 0 ||
    x.minutes > (x.goal ? 10080 : 1440)
  )
    throw Error("소요시간을 확인해 주세요.");
  if (x.info.at !== null && x.info.at + x.minutes > 1440)
    throw Error("이날 자정 전에 끝나도록 시간을 조정해 주세요.");
  if ((x.info.at !== null || x.info.repeat) && !x.info.planned)
    throw Error("시작 날짜를 선택해 주세요.");
}
export function addEntry(
  d: Data,
  x: Draft,
  day: string,
  id = uid(),
  replace = false,
) {
  checkDraft(x);
  if (d.weekly_tasks.some((t) => t.id === id || t.details?.request === id))
    return;
  if (x.goal) {
    const old = d.weekly_tasks.find(
      (t) =>
        t.activity_goal &&
        t.title === x.title &&
        t.week_start <= day &&
        (!t.activity_goal.archivedFrom || t.activity_goal.archivedFrom > day),
    );
    if (old && !replace)
      throw Error("같은 목표가 있어요. 이번 주에서 수정해 주세요.");
    const templates = old
      ? [...d.recurring_rules, ...d.favorites]
          .filter(
            (r) =>
              old.activity_goal?.ruleIds.includes(r.id) ||
              old.activity_goal?.favoriteIds.includes(r.id),
          )
          .map((r) => r.title)
      : [];
    const before = weeklyProgress(d, plus(day, 7), new Date()).find(
      (t) => t.id === old?.id,
    );
    const goal = saveGoal(d, day, {
      id: old?.id,
      title: x.title,
      minutes: x.minutes,
      templates,
    });
    if (!old) goal.id = id;
    const g = goal.activity_goal!;
    if (x.goal === "week") {
      const next = plus(monday(day), 7);
      if (!before) g.archivedFrom = next;
      else if (!g.targets.some((y) => y.week === next))
        g.targets = [
          ...g.targets,
          { week: next, minutes: before.estimated_min },
        ].sort((a, b) => a.week.localeCompare(b.week));
    } else delete g.archivedFrom;
    return;
  }
  const planned = firstOccurrence(x.info);
  const task = makeTask(
    x.title.trim(),
    x.minutes,
    x.priority ?? "should",
    planned ?? day,
  );
  d.weekly_tasks.push({
    ...task,
    id,
    splittable: x.splittable ?? false,
    due_date: x.due,
    details: { ...x.info, planned, request: id },
  });
}

export function updateEntry(
  d: Data,
  t: Task,
  x: Draft,
  date: string,
  scope: "all" | "one" | "future",
) {
  checkDraft(x);
  const live = d.weekly_tasks.find((r) => r.id === t.id);
  if (!live) throw Error("다시 열어 주세요.");
  if (
    live.priority !== t.priority ||
    live.splittable !== t.splittable ||
    live.status !== t.status ||
    live.estimated_min !== t.estimated_min ||
    live.due_date !== t.due_date ||
    live.title !== t.title ||
    JSON.stringify(live.details) !== JSON.stringify(t.details)
  )
    throw Error("다른 화면에서 수정한 내용이 있어요. 새로 열어 주세요.");
  if (
    d.schedule_blocks.some(
      (b) => b.weekly_task_id === t.id && b.status === "in_progress",
    )
  )
    throw Error("기록을 마친 뒤 수정해 주세요.");
  let saved = live;
  const info = live.details;
  if (info?.repeat && scope !== "all") {
    const originalUntil = info.until;
    if (scope === "one") (info.exceptions ??= {})[date] = "skip";
    else info.until = date;
    const newInfo = {
      ...x.info,
      request: undefined,
      repeat: scope === "one" ? "" : x.info.repeat,
      exceptions: scope === "one" ? undefined : x.info.exceptions,
      until: scope === "future" ? originalUntil : undefined,
    };
    addEntry(d, { ...x, info: newInfo }, date);
    saved = d.weekly_tasks.at(-1)!;
    if (scope === "future") {
      for (const b of d.schedule_blocks)
        if (
          b.weekly_task_id === t.id &&
          b.capture?.occurrence &&
          b.capture.occurrence > date &&
          b.status === "scheduled"
        ) {
          // Keep manual moves on the new series, including their original occurrence keys.
          b.weekly_task_id = saved.id;
        }
    }
  } else {
    Object.assign(live, {
      priority: x.priority ?? live.priority,
      splittable: x.splittable ?? live.splittable,
      title: x.title.trim(),
      estimated_min: x.minutes,
      due_date: x.due,
      details: x.info,
    });
    if (x.info.planned) live.week_start = monday(x.info.planned);
  }
  d.schedule_blocks = d.schedule_blocks.filter(
    (b) =>
      b.weekly_task_id !== t.id ||
      b.status !== "scheduled" ||
      !b.capture?.occurrence ||
      (scope === "one"
        ? b.capture.occurrence !== date
        : scope === "future" && b.capture.occurrence < date),
  );
  return saved;
}

// Match this exact occurrence, even when it was moved from another day or
// when its planned end has already passed. Never substitute a new "now" run.
export function startScheduledEntry(
  d: Data,
  taskId: string,
  occurrence: string,
  at: number,
  now: Date,
) {
  const day = today(now);
  const task = d.weekly_tasks.find((t) => t.id === taskId);
  if (
    !task?.details ||
    task.details.trashed ||
    task.status !== "open" ||
    at >= minute(now)
  )
    throw Error("오늘 시작 시각이 지난 일정만 선택할 수 있어요.");
  const slot = range(d, day).find(
    (b) => b.weekly_task_id === taskId && b.capture?.occurrence === occurrence,
  );
  if (slot?.status === "scheduled" && slot.start_min === at)
    return startFocus(d, slot, now, false);
  if (
    !slot &&
    !task.estimated_min &&
    task.details.at === at &&
    occurrence === day &&
    onDay(task, day)
  ) {
    const point = makeBlock(task.title, day, at, 1, task.color);
    point.weekly_task_id = task.id;
    point.capture = { tag: task.details.tag, occurrence, stopwatch: true };
    return activeBlock(d, point);
  }
  throw Error("시작할 일정이 변경됐어요. 다시 열어 주세요.");
}

export function startEntry(
  d: Data,
  now: Date,
  t?: Task,
  favoriteId?: string,
  occurrence?: string,
) {
  const day = today(now),
    at = minute(now);
  const fav = d.favorites.find((f) => f.id === favoriteId);
  const goal = t?.activity_goal
    ? t
    : d.weekly_tasks.find(
        (g) =>
          g.activity_goal &&
          g.week_start <= day &&
          (!g.activity_goal.archivedFrom ||
            g.activity_goal.archivedFrom > day) &&
          favoriteId &&
          g.activity_goal.favoriteIds.includes(favoriteId),
      );
  const link = goal ?? t;
  const live = t ? d.weekly_tasks.find((item) => item.id === t.id) : undefined;
  if (
    t &&
    (!live ||
      live.details?.trashed ||
      (!live.activity_goal && live.status !== "open"))
  )
    throw Error("이 할 일의 상태가 바뀌었어요.");
  const current = range(d, day).find(
    (b) =>
      b.status === "scheduled" &&
      b.weekly_task_id === link?.id &&
      !!link &&
      b.end_min > at &&
      (b.start_min <= at || (!goal && b.capture?.occurrence === day)),
  );
  if (current) return startFocus(d, current, now, true);
  const minutes = fav?.duration_min ?? (goal ? 0 : (t?.estimated_min ?? 0));
  const block = makeBlock(
    fav?.title ?? t!.title,
    day,
    at,
    Math.min(1440 - at, minutes || 1),
    fav?.color ?? t?.color,
  );
  block.weekly_task_id = link?.id ?? null;
  block.capture = {
    tag: goal?.title ?? t?.details?.tag,
    stopwatch: !minutes,
    source: fav?.id,
    occurrence:
      !goal && t?.details?.repeat && (!occurrence || occurrence === day)
        ? day
        : undefined,
  };
  return activeBlock(d, block, now.toISOString());
}
export function toggleDone(d: Data, t: Task, day: string, done: boolean) {
  const item = d.weekly_tasks.find((x) => x.id === t.id);
  if (!item) throw Error("할 일을 다시 확인해 주세요.");
  if (
    d.schedule_blocks.some(
      (b) => b.weekly_task_id === t.id && b.status === "in_progress",
    )
  )
    throw Error("진행 중인 기록을 먼저 종료해 주세요.");
  checkTask(item, day, done);
  for (const b of d.schedule_blocks) {
    if (
      b.weekly_task_id !== t.id ||
      (item.details?.repeat && b.capture?.occurrence !== day)
    )
      continue;
    if (done && b.status === "scheduled") {
      b.status = "excluded";
      b.capture = { ...b.capture, hiddenByCompletion: true };
    } else if (
      !done &&
      b.status === "excluded" &&
      b.capture?.hiddenByCompletion
    ) {
      b.status = "scheduled";
      delete b.capture.hiddenByCompletion;
    }
  }
}
export function goalPlan(d: Data, id: string, now: Date, chunk = 60) {
  const day = today(now),
    end = plus(monday(day), 6),
    goal = weeklyProgress(d, day, now).find(
      (t) => t.id === id && t.activity_goal,
    );
  if (!goal) return [];
  let left = goal.needed;
  if (!Number.isInteger(chunk) || chunk < 1)
    throw Error("배치 단위를 확인해 주세요.");
  const proposals: Block[] = [];
  const days = [];
  for (let date = day; date <= end; date = plus(date, 1))
    days.push({ date, rows: range(d, date) });
  // Give each available day a turn before adding a second session.
  while (left > 0) {
    const previous = left;
    for (const { date, rows } of days) {
      if (!left) break;
      const from = Math.max(
        d.settings.active_start_min,
        date === day ? minute(now) : 0,
      );
      let len = Math.min(chunk, left);
      let start = freeSlot(rows, from, d.settings.active_end_min, len);
      while (start === null && len > 15) {
        len = Math.max(15, len - 15);
        start = freeSlot(rows, from, d.settings.active_end_min, len);
      }
      if (start === null) continue;
      const b = makeBlock(goal.title, date, start, len, goal.color);
      b.weekly_task_id = id;
      b.capture = { automatic: true, tag: goal.title };
      proposals.push(b);
      rows.push(b);
      left -= len;
    }
    if (previous === left) break;
  }
  return proposals;
}
export function applyPlan(d: Data, items: Block[], now: Date) {
  if (!items.length) return;
  const needed =
    weeklyProgress(d, today(now), now).find(
      (x) => x.id === items[0].weekly_task_id,
    )?.needed ?? 0;
  if (items.reduce((n, b) => n + b.end_min - b.start_min, 0) > needed)
    throw Error("목표 시간이 바뀌었어요. 다시 배치해 주세요.");
  for (const b of items) {
    if (
      b.date < today(now) ||
      (b.date === today(now) && b.start_min < minute(now)) ||
      freeSlot(
        range(d, b.date),
        b.start_min,
        b.end_min,
        b.end_min - b.start_min,
      ) === null
    )
      throw Error("빈 시간이 바뀌었어요. 다시 배치해 주세요.");
    saveBlock(d, b);
  }
}
export function refreshAutomatic(d: Data, now: Date) {
  const day = today(now),
    end = plus(monday(day), 6);
  for (const goal of d.weekly_tasks.filter(
    (g) =>
      g.activity_goal &&
      g.details?.auto &&
      g.week_start <= day &&
      (!g.activity_goal.archivedFrom || g.activity_goal.archivedFrom > day),
  )) {
    const old = d.schedule_blocks.filter(
      (b) =>
        b.capture?.automatic &&
        b.weekly_task_id === goal.id &&
        b.status === "scheduled" &&
        b.date <= end &&
        (b.date > day || (b.date === day && b.start_min > minute(now))),
    );
    d.schedule_blocks = d.schedule_blocks.filter((b) => !old.includes(b));
    for (const b of goalPlan(d, goal.id, now)) {
      const same = old.find(
        (o) =>
          o.date === b.date &&
          o.start_min === b.start_min &&
          o.end_min === b.end_min,
      );
      saveBlock(d, same ?? b);
    }
  }
}
