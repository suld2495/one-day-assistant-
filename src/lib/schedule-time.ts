import { clock, fromClock } from "./time";

// End-of-day midnight is minute 1440. Clearing the end leaves only the start time.
export function lengthUntil(start: number, end: string) {
  if (!end) return 0;
  const minutes = fromClock(end);
  const delta = (minutes === 0 ? 1440 : minutes) - start;
  return delta <= 0 ? -1 : delta;
}
export function scheduleTime(start: number | null, minutes: number) {
  const end = start === null || minutes === 0 ? null : start + minutes;
  const error =
    minutes < 0
      ? "종료 시각을 시작 시각보다 늦게 설정해 주세요."
      : !Number.isInteger(minutes) || minutes > 1440
        ? "소요 시간은 1분부터 1,440분까지 설정할 수 있어요."
        : end !== null && end > 1440
          ? "자정을 넘는 일정은 날짜별로 나눠 주세요."
          : "";
  return {
    error,
    midnight: end === 1440,
    endText: end === null || error ? "" : clock(end % 1440),
  };
}
