import { expect, it } from "vitest";
import {
  todoLayout,
  groupTodos,
  dayEntries,
  daySlot,
  dayLanes,
  tasksForDate,
} from "./day-layout";
import { range, moveBlock } from "./calendar";
import { addEntry, parseLine } from "./capture";
import { emptyPlanner, makeBlock, makeTask } from "./model";
import { timetableStart } from "./time";

const day = "2026-12-21";
it("시각만 있는 일, 기간이 있는 일정, 미정인 할 일을 중복 없이 표시한다", () => {
  const d = emptyPlanner();
  for (const s of [
    "오늘 오전 10시 회의 40분",
    "매일 오후 3시 전화",
    "영어 공부 20분",
    "반품",
  ])
    addEntry(d, parseLine(s, day, day), day);
  const blocks = range(d, day);
  moveBlock(d, blocks[0], day, 720);
  const rows = range(d, day);
  const { points, unscheduled } = dayEntries(
    tasksForDate(d, day, day),
    rows,
    day,
  );
  expect(rows.map((x) => x.start_min)).toEqual([720]);
  expect(points).toMatchObject([{ at: 900, task: { title: "전화" } }]);
  expect(unscheduled.map((x) => x.t.title)).toEqual(["영어 공부", "반품"]);
  expect(d.weekly_tasks[1].estimated_min).toBe(0);
});
it("부분적으로 겹친 세 일정의 열을 재사용하고 다음 일정은 전체 폭으로 그린다", () => {
  const blocks = [
    [480, 60],
    [510, 60],
    [540, 30],
    [570, 60],
  ].map(([at, length]) => makeBlock("일", day, at, length));
  const lanes = dayLanes(blocks, [], 1);
  expect(blocks.map((b) => lanes.get(b.id))).toEqual([
    { index: 0, count: 2 },
    { index: 1, count: 2 },
    { index: 0, count: 2 },
    { index: 0, count: 1 },
  ]);
});
it("알림 시각이 겹쳐도 시간표에 따로 표시한다", () => {
  const block = makeBlock("회의", day, 480, 90);
  const point = { task: makeTask("전화", 0), at: 480 };
  const lanes = dayLanes([block], [point], 1);
  expect(lanes.get(point.task.id)?.index).not.toBe(lanes.get(block.id)?.index);
});
it("빈칸을 누르면 다음 일정이나 자정까지의 여유에 맞춘다", () => {
  expect(daySlot(597)).toEqual({ start: 600, length: 30 });
  expect(daySlot(600, 610)).toEqual({ start: 600, length: 10 });
  expect(daySlot(1439)).toEqual({ start: 1425, length: 15 });
});
it("휴대폰과 맥의 초기 스크롤 범위에 현재 시각이 포함된다", () => {
  for (const hours of [5, 6, 7, 8, 9, 10]) {
    for (let min = 0; min < 1440; min++) {
      const start = timetableStart(min, true, hours);
      if (
        start < 0 ||
        start > min ||
        start + hours * 60 <= min ||
        start + hours * 60 > 1440
      )
        throw Error("시간표 범위 오류");
    }
  }
});

it("할 일에는 오늘의 반복 항목과 미완료 항목을 모으고 날짜 미정과 내일 항목은 분리한다", () => {
  const d = emptyPlanner();
  for (const [title, date] of [
    ["밀린 일", "2026-12-20"],
    ["매일 정리", day],
    ["확인", day],
    ["장보기", "2026-12-22"],
    ["수집", null],
  ] as const)
    addEntry(d, parseLine(title, day, date), day);
  const todos = () =>
    dayEntries(tasksForDate(d, day, day), range(d, day), day).unscheduled.map(
      (x) => x.t.title,
    );
  expect(todos()).toEqual(["밀린 일", "정리", "확인"]);
  expect(tasksForDate(d, "2026-12-22", day).map((x) => x.t.title)).toEqual([
    "정리",
    "장보기",
  ]);
  d.weekly_tasks[1].details!.exceptions = { [day]: "done" };
  d.weekly_tasks[2].details!.trashed = true;
  expect(todos()).toEqual(["밀린 일"]);
});
it("시각을 정한 할 일과 다른 날로 옮긴 일정은 오늘 할 일 개수에 남지 않는다", () => {
  const d = emptyPlanner();
  addEntry(d, parseLine("준비 20분", day, day), day);
  const todos = () =>
    dayEntries(tasksForDate(d, day, day), range(d, day), day).unscheduled;
  expect(todos()).toHaveLength(1);
  d.weekly_tasks[0].details!.at = 540;
  expect(todos()).toHaveLength(0);
  moveBlock(d, range(d, day)[0], "2026-12-22", 600);
  expect(todos()).toHaveLength(0);
});

it("오늘 시간을 정하지 않은 할 일을 이전에 시작했던 일과 밀린 일보다 먼저 보여준다", () => {
  const d = emptyPlanner();
  addEntry(d, parseLine("밀린 일", day, "2026-12-20"), day);
  addEntry(d, parseLine("오전 9시 검토 20분", day, day), day);
  addEntry(d, parseLine("도서 반납", day, day), day);
  const { untimed, unfinished } = groupTodos(tasksForDate(d, day, day), day);
  expect(untimed.map((x) => x.t.title)).toEqual(["도서 반납"]);
  expect(unfinished.map((x) => x.t.title)).toEqual(["밀린 일", "검토"]);
});

it("오늘과 날짜 미정만 세고 내일로 옮긴 일은 해당 날짜부터 표시한다", () => {
  const d = emptyPlanner();
  addEntry(d, parseLine("문의하기", day, null), day);
  const t = d.weekly_tasks[0];
  t.due_date = day;
  function counts(date = day) {
    const { unscheduled, undated, count } = todoLayout(d, date);
    return [unscheduled.length, undated.length, count];
  }
  expect(counts()).toEqual([0, 1, 1]);
  t.details!.planned = day;
  expect(counts()).toEqual([1, 0, 1]);
  t.details!.planned = "2026-12-22";
  expect(counts()).toEqual([0, 0, 0]);
  expect(counts("2026-12-22")).toEqual([1, 0, 1]);
  t.details!.pin = true;
  expect(counts()).toEqual([1, 0, 1]);
  t.status = "done";
  expect(counts()).toEqual([0, 0, 0]);
});
it("할 일 탭은 일정과 중복되지 않고 반복은 해당 날짜마다 한 번씩 센다", () => {
  const d = emptyPlanner();
  for (const [title, date] of [
    ["매일 독서", day],
    ["내일 오후 2시 미팅 30분", day],
    ["오전 11시 전화", day],
    ["서류 정리", null],
    ["하위 작업", null],
    ["삭제 작업", null],
  ] as const)
    addEntry(d, parseLine(title, day, date), day);
  d.weekly_tasks[4].details!.parent = d.weekly_tasks[3].id;
  d.weekly_tasks[5].details!.trashed = true;
  const { unscheduled, undated, count } = todoLayout(d, day);
  expect(unscheduled.map((x) => x.t.title)).toEqual(["독서"]);
  expect(undated.map((x) => x.t.title)).toEqual(["서류 정리"]);
  expect(count).toBe(2);
});
