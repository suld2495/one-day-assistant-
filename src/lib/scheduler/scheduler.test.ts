import { it, expect } from "vitest";
import { makeBlock, seed } from "../model";
import {
  rippleScheduleOnComplete,
  pullNextBlocks,
  expandRecurringForRange,
  computeWeeklyCapacity,
  applySuddenEventChanges,
} from "./index";
const day = "2026-11-18",
  a = makeBlock("기획", day, 840, 60),
  b = makeBlock("치과", day, 930, 60);
it("빈 시간은 20분 지연을 흡수한다", () =>
  expect(rippleScheduleOnComplete([a, b], a.id, 920)[1]).toEqual(b));
it("빈 시간을 초과한 10분만 이동한다", () =>
  expect(rippleScheduleOnComplete([a, b], a.id, 940)[1].start_min).toBe(940));
it("의도적 휴식은 길이를 보존한다", () => {
  const rest = {
    ...b,
    start_min: 900,
    end_min: 915,
    block_type: "rest" as const,
  };
  expect(rippleScheduleOnComplete([a, rest], a.id, 920)[1]).toMatchObject({
    start_min: 920,
    end_min: 935,
  });
});
it("14:42 완료 직후 이어서 시작한다", () => {
  const result = rippleScheduleOnComplete([a, b], a.id, 882);
  expect(result[1]).toBe(b);
  expect(pullNextBlocks(result, b.id, 882)[1]).toMatchObject({
    start_min: 882,
    end_min: 942,
  });
});
it("반복 일정은 제외한 수요일만 빠진다", () => {
  const r = seed(day).recurring_rules[0];
  const all = expandRecurringForRange([r], [], "2026-11-17", "2026-11-19");
  const skip = {
    ...all[1],
    is_recurring_override: true,
    status: "excluded" as const,
  };
  expect(
    expandRecurringForRange([r], [skip], "2026-11-17", "2026-11-19"),
  ).toEqual([all[0], all[2]]);
});
it("미선택 항목은 원래 날짜에서 제외된다", () =>
  expect(applySuddenEventChanges([a, b], null, [a.id], {}).blocks).toEqual([
    a,
    { ...b, status: "excluded" },
  ]));
it("명시적 이동과 주간 목록만 처리한다", () => {
  const result = applySuddenEventChanges([a, b], null, [], {
    [a.id]: { action: "backlog" },
    [b.id]: { action: "move", date: "2026-11-19", start: 794 },
  });
  expect(result.backlog).toEqual([a]);
  expect(result.blocks.at(-1)).toMatchObject({ start_min: 794, end_min: 854 });
});
it("겹친 블록은 주간 용량에서 한 번만 뺀다", () => {
  const d = seed(day);
  const result = computeWeeklyCapacity(
    [a, { ...b, start_min: 870, end_min: 930 }],
    [],
    day,
    840,
    d.settings,
  );
  expect(result.days[2].available).toBe(1380 - 840 - 90);
});
