import { expect, it } from "vitest";
import {
  gridPanTop,
  selectedRange,
  touchTarget,
  taskDragProps,
} from "./grid-gesture";
const view = { left: 0, top: 100, bottom: 640, right: 400 };
const grid = { left: 50, right: 400, top: -500, bottom: 940 };
it("스크롤 후 시간표 원점 기준으로 15분씩 맞춘다", () => {
  expect(touchTarget(65, 125, grid, view, 1, 1)).toEqual({
    column: 0,
    at: 630,
  });
  expect(touchTarget(65, 126, grid, view, 1, 2)).toEqual({
    column: 0,
    at: 315,
  });
});
it("주간 날짜 열을 구분하고 시간표 밖에서 놓으면 취소한다", () => {
  for (let i = 0; i < 7; i++)
    expect(touchTarget(50 + 50 * i, 100, grid, view, 7, 1)).toEqual({
      column: i,
      at: 600,
    });
  for (const [x, y] of [
    [0, 100],
    [49, 101],
    [400, 100],
    [120, 640],
    [120, 99],
  ])
    expect(touchTarget(x, y, grid, view, 7, 1)).toBeNull();
});
it("자정 직전에도 오늘에 남는다", () => {
  expect(
    touchTarget(110, 639, { ...grid, top: -800, bottom: 640 }, view, 1, 1)?.at,
  ).toBe(1425);
  expect(selectedRange(1425, 1425)).toEqual({ start: 1425, length: 15 });
});
it("빈칸을 위로 끌어도 동일한 기간을 잡는다", () => {
  expect(selectedRange(690, 630)).toEqual({ start: 630, length: 60 });
  expect(selectedRange(630, 690)).toEqual(selectedRange(690, 630));
});

it("모바일 작업은 기본 드래그와 길게 눌러 이동을 모두 비활성화한다", () => {
  const task = { id: "task", title: "회의" };
  expect(taskDragProps(task, false)).toEqual({ draggable: false });
  expect(taskDragProps(task, true)).toMatchObject({
    draggable: true,
    "data-schedule-task": "task",
    "data-task-title": "회의",
    onDragStart: expect.any(Function),
  });
});

it("모바일에서 위아래로 끈 만큼 시간표를 스크롤한다", () => {
  const start = { x: 209, y: 344, top: 689 };
  expect(gridPanTop(start, 209, 246, false)).toBe(787);
  expect(gridPanTop(start, 207, 442, false)).toBe(591);
  expect(gridPanTop(start, 209, 344, true)).toBe(689);
});
it("탭의 작은 움직임과 날짜를 넘기는 가로 동작은 스크롤하지 않는다", () => {
  const start = { x: 209, y: 344, top: 689 };
  expect(gridPanTop(start, 208, 350, false)).toBeNull();
  expect(gridPanTop(start, 100, 366, false)).toBeNull();
});
