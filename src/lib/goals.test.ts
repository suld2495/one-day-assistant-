import { describe, it, expect } from "vitest";
import { seed, makeTask, makeBlock, schema, type Data } from "./model";
import { range, linkedGoal, saveBlock } from "./calendar";
import {
  markBlockDone,
  unmarkBlockDone,
  startFocus,
  pauseFocus,
  editFocusBlock,
} from "./focus";
import { completeNow } from "./day";
import {
  placementLength,
  suggestPlacement,
  saveGoal,
  placeToday,
  weeklyProgress,
  linkTemplate,
  templateGroups,
} from "./goals";
import { computeWeeklyCapacity } from "./scheduler";
import { stamp, plus } from "./time";
import { undoChanged } from "./undo";

const mon = "2026-12-07",
  sun = plus(mon, 6),
  next = plus(mon, 7);
const at = (min: number, day = mon) => new Date(stamp(day, min));
function fresh(): Data {
  const d = seed(mon);
  d.schedule_blocks = [];
  d.weekly_tasks = [];
  return d;
}
describe("주간 시간 목표", () => {
  it("목표 3시간, 실제 2시간, 앞으로 40분이면 1시간 남고 20분을 추가 배치한다", () => {
    const d = fresh();
    d.recurring_rules = [];
    const t = saveGoal(d, mon, {
      title: "독서",
      minutes: 180,
      templates: ["독서"],
    });
    const b = { ...makeBlock("독서", mon, 540, 120), weekly_task_id: t.id };
    markBlockDone(d, b, at(670));
    d.schedule_blocks.push(
      { ...makeBlock("예정", sun, 560, 40), weekly_task_id: t.id },
      { ...makeBlock("이미 지남", mon, 480, 30), weekly_task_id: t.id },
      {
        ...makeBlock("제외", mon, 900, 30),
        weekly_task_id: t.id,
        status: "excluded",
      },
      {
        ...makeBlock("휴식", mon, 800, 60),
        weekly_task_id: t.id,
        block_type: "rest",
      },
      { ...makeBlock("다음 주", next, 900, 30), weekly_task_id: t.id },
    );
    const times = () => weeklyProgress(d, mon, at(700));
    expect(times()[0]).toMatchObject({
      completed_min: 120,
      remaining: 60,
      planned: 40,
      needed: 20,
    });
    expect(
      computeWeeklyCapacity(range(d, mon, sun), times(), mon, 700, d.settings)
        .remainingTaskMin,
    ).toBe(20);
    expect(placeToday(d, t.id, at(700))).toMatchObject({
      start_min: 700,
      end_min: 720,
    });
    expect(times()[0]).toMatchObject({
      completed_min: 120,
      planned: 60,
      remaining: 60,
      needed: 0,
    });
    expect(() => placeToday(d, t.id, at(700))).toThrow();
    unmarkBlockDone(d, b);
    expect(times()[0]).toMatchObject({
      completed_min: 0,
      planned: 60,
      remaining: 180,
      needed: 120,
    });
  });
  it("반복, 즐겨찾기, 직접 기록을 함께 집계하고 다음 주에 다시 시작한다", () => {
    const d = fresh();
    const t = saveGoal(d, mon, {
      title: "운동",
      minutes: 180,
      templates: ["헬스장 운동"],
    });
    const recurring = range(d, mon).find((b) => b.title === "헬스장 운동")!;
    const linked = linkedGoal(d, mon, "favoriteIds", d.favorites[0].id);
    expect(linked?.id).toBe(t.id);
    expect(recurring.weekly_task_id).toBe(t.id);
    markBlockDone(d, recurring, at(1180));
    const f = {
      ...makeBlock("운동", mon, 600, 30),
      weekly_task_id: linked!.id,
    };
    markBlockDone(d, f, at(1180));
    markBlockDone(
      d,
      { ...makeBlock("하체", mon, 740, 15), weekly_task_id: t.id },
      at(1180),
    );
    expect(weeklyProgress(d, mon, at(1180))[0].completed_min).toBe(105);
    editFocusBlock(d, f, mon, 600, 20);
    expect(weeklyProgress(d, mon, at(1180))[0].completed_min).toBe(95);
    saveGoal(d, next, {
      id: t.id,
      title: "운동",
      minutes: 120,
      templates: ["헬스장 운동"],
    });
    expect(weeklyProgress(d, next, at(600, next))[0]).toMatchObject({
      estimated_min: 120,
      completed_min: 0,
      remaining: 120,
    });
    expect(weeklyProgress(d, mon, at(600, next))[0]).toMatchObject({
      estimated_min: 180,
      completed_min: 95,
      planned: 0,
    });
    t.activity_goal!.archivedFrom = plus(next, 7);
    expect(weeklyProgress(d, plus(next, 7), at(600, next))).toHaveLength(0);
    expect(schema.parse(d)).toEqual(d);
  });
  it("타이머 시작 전과 휴식 시간은 빼고 진행 중인 시간은 한 번만 누적한다", () => {
    const d = fresh();
    const t = saveGoal(d, mon, { title: "영어", minutes: 60, templates: [] });
    const b = { ...makeBlock("영어", mon, 480, 60), weekly_task_id: t.id };
    saveBlock(d, b);
    const running = startFocus(d, b, at(500), true);
    saveBlock(d, pauseFocus(running, at(510)));
    expect(weeklyProgress(d, mon, at(520))[0]).toMatchObject({
      completed_min: 10,
      planned: 20,
      remaining: 50,
      needed: 30,
    });
    completeNow(d, running, at(520));
    expect(weeklyProgress(d, mon, at(520))[0]).toMatchObject({
      completed_min: 10,
      planned: 0,
      remaining: 50,
      needed: 50,
    });
  });
  it("이미 완료한 반복 기록을 연결하고 이후 링크가 바뀌어도 과거 실적은 유지한다", () => {
    const d = fresh(),
      rule = d.recurring_rules[4];
    markBlockDone(
      d,
      range(d, mon).find((b) => b.recurring_rule_id === rule.id)!,
      at(1200),
    );
    const t = saveGoal(d, mon, { title: "운동", minutes: 180, templates: [] });
    linkTemplate(d, mon, "ruleIds", rule.id, t.id);
    expect(weeklyProgress(d, mon, at(1200))[0].completed_min).toBe(60);
    expect(() =>
      saveGoal(d, mon, {
        title: "다른 목표",
        minutes: 60,
        templates: [rule.title],
      }),
    ).toThrow();
    linkTemplate(d, mon, "ruleIds", rule.id, "");
    expect(weeklyProgress(d, mon, at(1200))[0]).toMatchObject({
      completed_min: 60,
      planned: 0,
    });
    expect(templateGroups(d).map((t) => t.title)).not.toContain("점심 · 휴식");
  });
  it("기존 할 일을 목표로 전환할 때 이미 연결된 시간을 두 번 세지 않는다", () => {
    const d = fresh(),
      task = makeTask("독서", 200, "should", mon);
    d.weekly_tasks.push(task);
    task.completed_min = 20;
    markBlockDone(
      d,
      { ...makeBlock("독서", mon, 600, 60), weekly_task_id: task.id },
      at(700),
    );
    saveGoal(d, mon, {
      id: task.id,
      title: "독서",
      minutes: 180,
      templates: ["독서"],
    });
    expect(weeklyProgress(d, mon, at(700))[0].completed_min).toBe(80);
    expect(weeklyProgress(d, next, at(700, next))[0].completed_min).toBe(0);
  });
  it("나누기 설정과 관계없이 시간 목표의 버튼과 배치 길이가 일치한다", () => {
    const d = seed(mon);
    const task = d.weekly_tasks.find((t) => t.activity_goal)!;
    task.splittable = false;
    d.recurring_rules = [];
    d.schedule_blocks = [];
    const row = weeklyProgress(d, mon, at(650)).find((t) => t.id === task.id)!;
    const b = placeToday(d, task.id, at(650));
    expect(placementLength(row)).toBe(30);
    expect(b.end_min - b.start_min).toBe(placementLength(row));
  });
  it("오늘이 꽉 찼으면 이번 주 안에서 빈 시간을 찾고 제안이 바뀌면 멈춘다", () => {
    const d = fresh();
    d.recurring_rules = [];
    const t = saveGoal(d, mon, { title: "영어", minutes: 120, templates: [] });
    const now = at(1370);
    const p = suggestPlacement(d, weeklyProgress(d, mon, now)[0], now, true)!;
    expect(p).toEqual({ date: plus(mon, 1), start: 480, minutes: 30 });
    expect(() => placeToday(d, t.id, now)).toThrow();
    expect(placeToday(d, t.id, now, p).date).toBe(plus(mon, 1));
    expect(() => placeToday(d, t.id, now, p)).toThrow();
    expect(
      suggestPlacement(
        d,
        weeklyProgress(d, sun, at(1370, sun))[0],
        at(1370, sun),
        true,
      ),
    ).toBeNull();
  });
  it("되돌리기로 더 최근의 목표 설정을 덮어쓰지 않는다", () => {
    const d = fresh();
    const t = saveGoal(d, mon, { title: "언어", minutes: 90, templates: [] });
    const before = structuredClone(d);
    linkTemplate(d, mon, "favoriteIds", d.favorites[1].id, t.id);
    const undo = undoChanged(before, structuredClone(d));
    linkTemplate(d, mon, "favoriteIds", d.favorites[2].id, t.id);
    expect(() => undo(d)).toThrow();
    expect(d.weekly_tasks[0].activity_goal?.favoriteIds).toHaveLength(2);
  });
});

it("다음 주의 빈 시간에 배치하면 이번 주 실적과 일정은 그대로 유지한다", () => {
  const d = fresh();
  d.recurring_rules = [];
  const goal = saveGoal(d, mon, { title: "수영", minutes: 45, templates: [] });
  const now = at(530);
  const task = weeklyProgress(d, next, now)[0];
  const slot = suggestPlacement(d, task, now, true, next)!;
  expect(slot).toEqual({
    date: next,
    start: d.settings.active_start_min,
    minutes: 30,
  });
  expect(placeToday(d, goal.id, now, slot).date).toBe(next);
  expect(weeklyProgress(d, mon, now)[0].needed).toBe(45);
  expect(weeklyProgress(d, next, now)[0].needed).toBe(15);
  expect(suggestPlacement(d, task, now, true, plus(mon, -7))).toBeNull();
});
