import { expect, it } from "vitest";
import {
  today,
  minute,
  clock,
  monday,
  timetableStart,
  shiftThreeDayView,
} from "./time";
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
it("오늘은 현재 시각 한 시간 전의 정시부터, 주간은 두 시간 전부터 보여 준다", () => {
  expect(timetableStart(9 * 60 + 45, true)).toBe(8 * 60);
  expect(timetableStart(9 * 60 + 45, false)).toBe(7 * 60);
  for (const single of [true, false]) {
    expect(timetableStart(0, single)).toBe(0);
    expect(timetableStart(1439, single)).toBe(18 * 60);
    for (let minute = 0; minute < 1440; minute++) {
      const first = timetableStart(minute, single);
      if (first < 0 || first > minute || first + 360 <= minute || first > 1080)
        throw Error("현재 시각이 화면을 벗어났어요.");
    }
  }
});
