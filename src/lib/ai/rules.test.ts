import { it, expect } from "vitest";
import { parseSchedule, parseCommand } from "./rules";
it("내일과 오후, 시각에 붙은 분, 소요시간을 분리한다", () =>
  expect(
    parseSchedule({
      text: "내일 오후 3시 20분 치과 40분",
      day: "2026-11-21",
      defaultStart: 0,
    }).items[0],
  ).toMatchObject({
    date: "2026-11-22",
    title: "치과",
    startMin: 920,
    durationMin: 40,
  }));
it("남길 일과 사용자가 언급한 이동을 분리한다", () =>
  expect(
    parseCommand({
      text: "운동만 남기고 영어는 내일 14시 20분으로",
      day: "2026-11-21",
      items: [
        { id: "A", title: "헬스장 운동" },
        { id: "B", title: "영어 공부" },
      ],
    }),
  ).toEqual({
    keepIds: ["A"],
    uncheckIds: ["B"],
    moves: [
      { id: "B", action: "move_datetime", date: "2026-11-22", startMin: 860 },
    ],
  }));

it("소요시간 한 시간과 시작 시각 한 시를 구분한다", () =>
  expect(
    parseSchedule({ text: "독서 1시간", day: "2026-11-21", defaultStart: 800 })
      .items[0],
  ).toMatchObject({ title: "독서", startMin: 800, durationMin: 60 }));
