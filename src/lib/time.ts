import { addDays, format, parseISO, startOfWeek } from "date-fns";
import { ko } from "date-fns/locale";
export const zone = "Asia/Seoul";
export function today(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function minute(now = new Date()) {
  return ((now.getUTCHours() + 9) % 24) * 60 + now.getUTCMinutes();
}
export const clock = (m: number) =>
  [Math.floor(m / 60), m % 60].map((n) => String(n).padStart(2, "0")).join(":");
export const fromClock = (s: string) =>
  Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
export const dateOf = (s: string) => parseISO(s);
export const asDate = (d: Date) => format(d, "yyyy-MM-dd");
export const plus = (s: string, n: number) => asDate(addDays(dateOf(s), n));
export const monday = (s: string) =>
  asDate(startOfWeek(dateOf(s), { weekStartsOn: 1 }));
export const label = (s: string, pattern = "M월 d일 (EEE)") =>
  format(dateOf(s), pattern, { locale: ko });
export const duration = (m: number) =>
  [
    m >= 60 ? Math.floor(m / 60) + "시간" : "",
    m % 60 || m === 0 ? (m % 60) + "분" : "",
  ]
    .filter(Boolean)
    .join(" ");
export const stamp = (date: string, m: number) =>
  new Date(
    new Date(date + "T00:00:00+09:00").getTime() + m * 60000,
  ).toISOString();

// A short view always stays inside the week used for the goal totals.
export function shiftThreeDayView(first: string, direction: number) {
  const start = monday(first);
  const last = plus(start, 4);
  const candidate = plus(first, 3 * direction);
  if (direction > 0)
    return first === last || candidate <= last ? candidate : last;
  return first === start || candidate >= start ? candidate : start;
}

// Keep the visible range inside the day, even at midnight.
export function timetableStart(nowMin: number, single: boolean, hours = 6) {
  const pastHours = single ? 1 : 2;
  return (
    Math.min(24 - hours, Math.max(0, Math.floor(nowMin / 60) - pastHours)) * 60
  );
}
