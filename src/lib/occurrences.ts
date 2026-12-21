import type { Task, Details } from "./model";
import { dateOf, plus } from "./time";

export const blank = (): Details => ({
  planned: null,
  at: null,
  tag: "",
  notes: "",
  repeat: "",
});
export const weekdays = "일월화수목금토";
export function repeatText(s: string) {
  return (
    (
      {
        "": "반복 안 함",
        "0123456": "매일",
        "12345": "평일",
        "06": "주말",
        month: "매월",
        last: "매월 말일",
      } as Record<string, string>
    )[s] ??
    "매주 " +
      s
        .split("")
        .map((i) => weekdays[+i])
        .join("·")
  );
}
export function matches(x: Details, day: string) {
  if (!x.planned || day < x.planned || (x.until && day >= x.until))
    return false;
  if (!x.repeat) return day === x.planned;
  if (x.repeat === "month") return day.slice(-2) === x.planned.slice(-2);
  if (x.repeat === "last") return plus(day, 1).endsWith("-01");
  return x.repeat.includes(String(dateOf(day).getDay()));
}
export function nextDates(x: Details, from: string, n = 3) {
  const out: string[] = [];
  if (!x.repeat || !x.planned || (x.until && x.until <= from)) return out;
  for (
    let day = from > x.planned ? from : x.planned, i = 0;
    i < 240 && out.length < n;
    i++, day = plus(day, 1)
  ) {
    if (matches(x, day) && !x.exceptions?.[day]) out.push(day);
  }
  return out;
}
export function onDay(t: Task, day: string) {
  const x = t.details;
  return (
    !t.activity_goal &&
    !x?.trashed &&
    t.status === "open" &&
    !!x &&
    matches(x, day) &&
    !x.exceptions?.[day]
  );
}
export function checkTask(t: Task, day: string, completed: boolean) {
  if (t.details?.repeat) {
    const ex = (t.details.exceptions ??= {});
    if (completed) ex[day] = "done";
    else delete ex[day];
  } else t.status = completed ? "done" : "open";
}

export function firstOccurrence(info: Details) {
  if (!info.repeat || !info.planned || isNaN(dateOf(info.planned).getTime()))
    return info.planned;
  return nextDates(info, info.planned, 1)[0] ?? info.planned;
}
