import { describe, expect, it } from "vitest";
import { seed, makeBlock, makeTask, schema } from "./model";
import { stamp } from "./time";
import {
  scheduledInstant,
  waitDeadline,
  planRestWait,
  recordedDuration,
  recordedMs,
  recordFields,
  previewRecord,
  correctRecord,
  timing,
  startFocus,
  startWaiting,
  pauseFocus,
  resumeFocus,
  blockFocusMinutes,
} from "./focus";
import {
  interruptionPlan,
  applyInterruption,
  applyExtension,
  extensionPreview,
  completeNow,
  dayTotals,
} from "./day";
import { range, saveBlock } from "./calendar";
import { weeklyProgress, saveGoal } from "./goals";
const day = "2026-12-12";
const at = (min: number, sec = 0) =>
  new Date(Date.parse(stamp(day, min)) + sec * 1000);
function setup(start = 720, length = 15) {
  const data = seed(day);
  data.schedule_blocks = [];
  data.recurring_rules = [];
  data.weekly_tasks = [];
  const goal = saveGoal(data, day, {
    title: "독서",
    minutes: 60,
    templates: [],
  });
  const row = {
    ...makeBlock("독서", day, start, length),
    weekly_task_id: goal.id,
  };
  saveBlock(data, row);
  return { data, row };
}
describe("실제 시작 시각", () => {
  it("12:00:52에 15분 시작, 저장 후 다시 열어도 90초 뒤에 1분 기록", () => {
    const { data, row } = setup();
    const start = at(720, 52.375);
    const live = startFocus(data, row, start, true);
    expect(timing(live, start)).toMatchObject({
      seconds: 900,
      elapsed: 0,
      remaining: 900000,
      wait: 0,
    });
    const saved = schema.parse(JSON.parse(JSON.stringify(data)));
    const block = range(saved, day)[0];
    expect(block.actual_start_at).toBe(start.toISOString());
    expect(timing(block, at(721, 22.375))).toMatchObject({
      elapsed: 30000,
      seconds: 870,
    });
    expect(weeklyProgress(saved, day, at(721, 22.375))[0]).toMatchObject({
      planned: 15,
      completed_min: 0,
    });
    const now = at(722, 22.375);
    expect(dayTotals([block], now).actual).toBe(1);
    const finished = completeNow(saved, block, now).block;
    expect(finished.actual_start_at).toBe(start.toISOString());
    expect(blockFocusMinutes(finished)).toBe(1);
    expect(weeklyProgress(saved, day, now)[0].completed_min).toBe(1);
  });
  it("휴식, 재개, 연장에도 기준 시각을 유지한다", () => {
    const { data, row } = setup();
    const b = startFocus(data, row, at(720, 52), true);
    const rest = pauseFocus(b, at(721, 12));
    const resumed = resumeFocus(rest, at(721, 42));
    saveBlock(data, resumed);
    applyExtension(
      data,
      extensionPreview(data, resumed, at(722, 2)),
      at(722, 2),
    );
    const live = range(data, day)[0];
    expect(timing(live, at(722, 2))).toMatchObject({
      elapsed: 40000,
      pausedTotal: 30000,
      seconds: 1430,
    });
    expect(timing(live, at(745, 52)).remaining).toBe(0);
    expect(blockFocusMinutes(completeNow(data, b, at(745, 52)).block)).toBe(24);
  });
  it("미리 시작도 초를 포함하고 예정 시각부터 기록을 선택하면 예정 시작을 쓴다", () => {
    const a = setup(800),
      b = setup(700, 60),
      now = at(720, 52);
    expect(
      timing(startWaiting(a.data, a.row.id, day, 720, now.toISOString()), now)
        .seconds,
    ).toBe(900);
    expect(timing(startFocus(b.data, b.row, now, false), now).elapsed).toBe(
      1252000,
    );
  });
  it("자정 종료 경계는 넘기지 않는다", () => {
    const { data, row } = setup(1425);
    expect(
      timing(startFocus(data, row, at(1425, 52), true), at(1425, 52)).seconds,
    ).toBe(848);
  });
});
describe("완료한 기록 수정", () => {
  it("휴식만 수정해도 초와 다음 일정은 그대로 유지하고 주간과 일간 기록을 한 번 갱신한다", () => {
    const { data, row } = setup();
    const next = makeBlock("산책", day, 735, 10);
    saveBlock(data, next);
    const start = at(720, 52.375);
    const live = startFocus(data, row, start, true);
    const now = at(737, 53.2);
    const { block, next: shifted } = completeNow(data, live, now);
    const fields = { ...recordFields(block), rest: 3 };
    expect(previewRecord(block, fields, now).actual_start_at).toBe(
      start.toISOString(),
    );
    const saved = correctRecord(data, block, fields, now);
    expect(saved.actual_end_at).toBe(now.toISOString());
    expect(range(data, day).find((b) => b.id === next.id)).toMatchObject(
      shifted!,
    );
    expect(dayTotals(range(data, day), now)).toMatchObject({
      actual: 14,
      done: 1,
    });
    expect(weeklyProgress(data, day, now)[0]).toMatchObject({
      completed_min: 14,
      remaining: 46,
    });
    expect(() => correctRecord(data, block, fields, now)).toThrow();
  });
  it("일반 할 일은 차이만 반영하고 완료 여부를 다시 판단한다", () => {
    const { data, row } = setup();
    const task = makeTask("편집", 15, "must", day);
    data.weekly_tasks = [task];
    saveBlock(data, { ...row, weekly_task_id: task.id });
    const now = at(735);
    const block = completeNow(data, row, now).block;
    expect(task.status).toBe("done");
    const fields = { start: "12:01:30", end: "12:14:30", rest: 2 };
    const changed = correctRecord(data, block, fields, now);
    expect(task).toMatchObject({ completed_min: 11, status: "open" });
    expect(changed).toMatchObject({ start_min: 721, end_min: 734 });
    correctRecord(data, changed, recordFields(block), now);
    expect(task).toMatchObject({ completed_min: 15, status: "done" });
  });
  it("미래 시각, 역순, 과도한 휴식, 잘못된 시간은 저장하지 않는다", () => {
    const { data, row } = setup();
    const now = at(735);
    const block = completeNow(data, row, now).block;
    const state = JSON.stringify(data);
    for (const edit of [
      { end: "12:15:01" },
      { start: "12:15:00" },
      { rest: 16 },
      { rest: -1 },
      { start: "" },
    ]) {
      expect(() =>
        correctRecord(data, block, { ...recordFields(block), ...edit }, now),
      ).toThrow();
      expect(JSON.stringify(data)).toBe(state);
    }
  });
  it("같은 분 안의 기록과 자정 종료를 보존한다", () => {
    const { data, row } = setup(1439, 1);
    const live = startFocus(data, row, at(1439, 5), true);
    const done = completeNow(data, live, at(1440)).block;
    const fields = recordFields(done);
    expect(previewRecord(done, fields, at(1440)).end_min).toBe(1440);
    expect(
      previewRecord(done, { ...fields, end: "23:59:58" }, at(1440)),
    ).toMatchObject({
      end_min: 1440,
      actual_end_at: at(1439, 58).toISOString(),
    });
  });
});
it("5분 휴식이 정확히 300초이고 새로고침하거나 늦게 열어도 선택한 시각을 기준으로 한다", () => {
  const { data, row } = setup(770);
  const now = at(720, 52.375);
  const deadline = waitDeadline(row, now, 5);
  expect(deadline - now.getTime()).toBe(300000);
  const changed = planRestWait(data, row.id, day, 725);
  const saved = scheduledInstant(changed, deadline);
  expect(scheduledInstant(changed, deadline + 60000)).toBe(at(725).getTime());
  expect(saved).toBe(at(725, 52.375).getTime());
  const active = startWaiting(
    data,
    row.id,
    day,
    725,
    new Date(saved).toISOString(),
    true,
  );
  expect(timing(active, at(725, 52.375)).seconds).toBe(900);
  expect(timing(active, at(726, 52.375)).elapsed).toBe(60000);
  expect(waitDeadline(row, now, null)).toBe(at(770).getTime());
  expect(waitDeadline(row, now, 0)).toBe(now.getTime());
  expect(() => waitDeadline(row, at(1438), 5)).toThrow();
});
it("1분이 안 되는 기록은 실제 초와 집계 단위를 따로 표시한다", () => {
  const { data, row } = setup();
  const live = startFocus(data, row, at(720, 49.1), true);
  const done = completeNow(data, live, at(720, 53.5)).block;
  expect(recordedMs(done)).toBe(4400);
  expect(recordedDuration(done)).toBe("4초 (1분 집계)");
  expect(recordedDuration({ ...done, paused_ms: 4400 })).toBe("0분");
  expect(recordedDuration({ ...done, paused_ms: 4200 })).toBe(
    "1초 미만 (1분 집계)",
  );
});
it("돌발 상황으로 멈춰도 현재 분에서 지난 초를 집중에 포함한다", () => {
  const { data, row } = setup();
  const live = startFocus(data, row, at(720, 52), true);
  applyInterruption(
    data,
    interruptionPlan(live, 722, 722, crypto.randomUUID()),
    at(722, 55),
  );
  const finished = range(data, day)[0];
  expect(finished.actual_end_at).toBe(at(722, 55).toISOString());
  expect(blockFocusMinutes(finished)).toBe(2);
});
