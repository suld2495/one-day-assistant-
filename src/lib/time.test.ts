import { expect, it } from "vitest";
import { today, minute, clock, monday, shiftThreeDayView } from "./time";
it("자정과 주의 경계를 서울 시각으로 계산한다", () => {
  const d = new Date("2026-11-22T15:14:00Z");
  expect(today(d)).toBe("2026-11-23");
  expect(clock(minute(d))).toBe("00:14");
  expect(monday(today(d))).toBe("2026-11-23");
});
it("3일씩 넘겨도 주말 뒤 월요일과 주 중간 날짜가 빠지지 않는다", () => {
  expect(shiftThreeDayView("2026-12-11", 1)).toBe("2026-12-14");
  expect(shiftThreeDayView("2026-12-14", -1)).toBe("2026-12-11");
  expect(shiftThreeDayView("2026-12-09", -1)).toBe("2026-12-07");
  expect(shiftThreeDayView("2026-12-09", 1)).toBe("2026-12-11");
});
