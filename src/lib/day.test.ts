import { describe, it, expect } from "vitest";
import { seed, makeBlock, makeTask, type Block, uid } from "./model";
import { stamp, plus } from "./time";
import { saveBlock, range } from "./calendar";
import {
  markBlockDone,
  startFocus,
  blockFocusMinutes,
  pauseFocus,
} from "./focus";
import {
  completeNow,
  extensionPreview,
  applyExtension,
  dayState,
  dayTotals,
  resolvePastTimer,
  tomorrowSlots,
  reviewable,
  interruptionPlan,
  applyInterruption,
} from "./day";
import { undoChanged } from "./undo";
const day = "2026-12-09",
  tomorrow = plus(day, 1),
  at = (n: number) => new Date(stamp(day, n));
function setup(...rows: Block[]) {
  const d = seed(day);
  d.weekly_tasks = [];
  d.schedule_blocks = rows;
  d.recurring_rules = [];
  return d;
}
describe("오늘 실행과 정리", () => {
  it("시작 시각에 현재와 다음 일정이 겹쳐 표시되지 않는다", () => {
    const a = makeBlock("영어", day, 540, 30),
      b = makeBlock("회의", day, 590, 50);
    expect(dayState([a, b], 540)).toEqual({ current: a, next: b });
    expect(dayState([a, b], 570)).toEqual({ current: undefined, next: b });
    expect(dayState([a, b], 640)).toEqual({
      current: undefined,
      next: undefined,
    });
  });
  it("늦게 지금 시작하면 종료 시각은 유지하고 휴식 중 완료해도 실제 진행분만 반영한다", () => {
    const t = makeTask("영어", 60, "should", day);
    const b = { ...makeBlock("영어", day, 540, 60), weekly_task_id: t.id };
    const d = setup(b);
    d.weekly_tasks = [t];
    const running = startFocus(d, b, at(565), true);
    expect(running).toMatchObject({ start_min: 565, end_min: 600 });
    saveBlock(d, pauseFocus(running, at(580)));
    expect(dayTotals(range(d, day), at(585))).toEqual({ done: 0, actual: 15 });
    const r = completeNow(d, b, at(585));
    expect(dayTotals(range(d, day), at(585))).toEqual({ done: 1, actual: 15 });
    expect(r.block).toMatchObject({
      status: "done",
      end_min: 585,
      paused_at: null,
      paused_ms: 300000,
      actual_end_at: stamp(day, 585),
    });
    expect(blockFocusMinutes(r.block)).toBe(15);
    expect(t.completed_min).toBe(15);
    expect(() => completeNow(d, b, at(586))).toThrow();
    expect(t.completed_min).toBe(15);
  });
  it("미래 일정은 완료하지 않고 지난 일정은 계획대로 기록한다", () => {
    const b = makeBlock("운동", day, 540, 60),
      d = setup(b);
    expect(() => completeNow(d, b, at(470))).toThrow();
    markBlockDone(d, b, at(1100));
    expect(blockFocusMinutes(range(d, day)[0])).toBe(60);
  });
  it("10분 연장 시 빈 간격을 먼저 사용하고 겹치는 일정만 순서대로 이동한다", () => {
    const b = makeBlock("영어", day, 540, 60),
      n = makeBlock("다음", day, 605, 30),
      last = makeBlock("마지막", day, 650, 45);
    const d = setup(b, n, last);
    const active = startFocus(d, b, at(540), true);
    saveBlock(d, pauseFocus(active, at(560)));
    const before = structuredClone(d);
    const preview = extensionPreview(d, active, at(563));
    expect(d).toEqual(before);
    expect(preview.moved.map((m) => m.after.start_min)).toEqual([610]);
    applyExtension(d, preview, at(563));
    expect(range(d, day)[0]).toMatchObject({
      end_min: 610,
      status: "in_progress",
      paused_at: stamp(day, 560),
    });
    expect(range(d, day)[2].start_min).toBe(650);
    undoChanged(before, structuredClone(d))(d);
    expect(range(d, day)).toEqual(range(before, day));
  });
  it("연장 중 시간이 바뀌면 저장하지 않고 자정 초과도 막는다", () => {
    const b = makeBlock("영어", day, 540, 60),
      d = setup(b);
    const plan = extensionPreview(d, b, at(550));
    expect(plan.moved).toEqual([]);
    saveBlock(d, makeBlock("추가", day, 602, 60));
    expect(() => applyExtension(d, plan, at(551))).toThrow();
    const late = makeBlock("늦은 일", day, 1430, 9);
    expect(() => extensionPreview(setup(late), late, at(1435))).toThrow();
  });
  it("돌발 상황에서 지금까지 한 일을 기록하고 남은 시간만 일정으로 남긴다", () => {
    const b = makeBlock("진행", day, 540, 60),
      d = setup(b);
    const running = startFocus(d, b, at(540), true);
    const p = interruptionPlan(running, 560, 560, uid());
    expect(p.remainder).toMatchObject({
      status: "scheduled",
      actual_start_at: null,
      start_min: 560,
      end_min: 600,
    });
    applyInterruption(d, p, at(560));
    expect(blockFocusMinutes(range(d, day)[0])).toBe(20);
    expect(() => applyInterruption(d, p, at(560))).toThrow();
  });
  it("시작과 동시에 중단해도 기록과 남은 시간의 합이 예정 시간을 넘지 않는다", () => {
    const b = makeBlock("진행", day, 540, 60),
      d = setup(b);
    const running = startFocus(d, b, at(540), true);
    const p = interruptionPlan(running, 540, 540, uid());
    expect(p.until).toBe(541);
    expect(p.remainder!.start_min).toBe(p.until);
    applyInterruption(d, p, new Date(at(540).getTime() + 5000));
    expect(
      blockFocusMinutes(range(d, day)[0]) +
        p.remainder!.end_min -
        p.remainder!.start_min,
    ).toBe(60);
  });
  it("지난 타이머는 선택한 종료 시각까지만 기록하고 오늘 일을 시작한다", () => {
    const old = makeBlock("지난 일", day, 540, 60),
      next = makeBlock("오늘 일", tomorrow, 620, 60),
      d = setup(old, next);
    const active = startFocus(d, old, at(540));
    const now = new Date(stamp(tomorrow, 625));
    expect(() => resolvePastTimer(d, active, 539, now)).toThrow();
    resolvePastTimer(d, active, 575, now);
    expect(blockFocusMinutes(range(d, day)[0])).toBe(35);
    expect(startFocus(d, next, now, true).start_min).toBe(625);
  });
  it("더 최근에 시작한 타이머가 있으면 지난 타이머가 중복 복원되지 않는다", () => {
    const b = makeBlock("지난 일", day, 540, 30),
      next = makeBlock("새 일", tomorrow, 600, 30),
      d = setup(b, next);
    const active = startFocus(d, b, at(540)),
      before = structuredClone(d);
    const now = new Date(stamp(tomorrow, 600));
    resolvePastTimer(d, active, 560, now);
    const restore = undoChanged(before, structuredClone(d));
    startFocus(d, next, now);
    expect(() => restore(d)).toThrow();
    expect(range(d, day)[0].status).toBe("done");
    expect(range(d, tomorrow)[0].status).toBe("in_progress");
  });
  it("기록 없이 지난 타이머를 해제해도 일정은 보존한다", () => {
    const old = makeBlock("지난 일", day, 540, 60),
      d = setup(old);
    resolvePastTimer(
      d,
      startFocus(d, old, at(540)),
      null,
      new Date(stamp(tomorrow, 600)),
    );
    expect(range(d, day)).toEqual([old]);
  });
  it("미래의 돌발 일정은 현재 기록을 조기에 종료하지 않는다", () => {
    const b = makeBlock("진행", day, 540, 60),
      d = setup(b);
    const running = startFocus(d, b, at(540), true);
    applyInterruption(d, interruptionPlan(running, 560, 580, uid()), at(560));
    expect(range(d, day)[0]).toMatchObject({
      end_min: 580,
      status: "in_progress",
    });
  });
  it("하루 정리는 수면·진행 중·완료를 제외하고 선택한 일만 빈 시간에 배치한다", () => {
    const a = makeBlock("영어", day, 500, 30),
      b = makeBlock("회의", day, 600, 30);
    const rows: Block[] = [
      a,
      b,
      { ...a, id: uid(), status: "in_progress" },
      { ...a, id: uid(), block_type: "rest" },
      { ...a, id: uid(), status: "done" },
    ];
    const d = setup(...rows, makeBlock("기존", tomorrow, 480, 45));
    expect(reviewable(rows)).toEqual([a, b]);
    expect([...tomorrowSlots(d, day, rows).values()]).toEqual([525, 555]);
    expect(tomorrowSlots(d, day, rows, new Set([b.id])).get(b.id)).toBe(525);
    expect(range(d, tomorrow)).toHaveLength(1);
  });
});
