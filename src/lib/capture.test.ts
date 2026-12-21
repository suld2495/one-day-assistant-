import { expect, it } from "vitest";
import { emptyPlanner, makeBlock, schema, seed, uid } from "./model";
import { range, saveBlock, moveBlock } from "./calendar";
import {
  addEntry,
  parseLine,
  updateEntry,
  toggleDone,
  applyPlan,
  goalPlan,
  startScheduledEntry,
  startEntry,
  refreshAutomatic,
} from "./capture";
import { plus, stamp } from "./time";
import { nextDates, onDay } from "./occurrences";
import { weeklyProgress } from "./goals";
import { progressState, recordCheck } from "./check-ins";
import { timing } from "./focus";
import { completeNow } from "./day";
import { undoChanged } from "./undo";

const day = "2026-12-21",
  at = (min: number) => new Date(stamp(day, min));
const data = (...lines: string[]) => {
  const d = emptyPlanner();
  for (const line of lines) addEntry(d, parseLine(line, day), day);
  return d;
};
it("첫 실행에서는 실제 데이터만 표시하고 이전 문서도 읽는다", () => {
  expect(emptyPlanner().weekly_tasks).toHaveLength(0);
  const legacy = seed(day);
  expect(schema.parse(legacy)).toEqual(legacy);
});
it("시각 없는 일은 임의의 한 시간을 차지하지 않는다", () => {
  const d = data(
    "택배 반품",
    "내일 치과 예약",
    "금요일까지 기획안",
    "내일 오후 3시 전화",
  );
  expect(d.weekly_tasks[0]).toMatchObject({
    estimated_min: 0,
    details: { planned: null },
  });
  expect(d.weekly_tasks[1].details?.planned).toBe(plus(day, 1));
  expect(d.weekly_tasks[2].due_date).toBe(plus(day, 4));
  expect(d.weekly_tasks[3].details?.at).toBe(900);
  expect(range(d, day, plus(day, 2))).toHaveLength(0);
});
it("입력한 분 단위 시각과 예상 시간을 구분한다", () => {
  const x = parseLine("내일 오후 3시 20분 치과 40분 #개인", day);
  expect(x).toMatchObject({
    title: "치과",
    info: { planned: plus(day, 1), at: 920, tag: "개인" },
    minutes: 40,
  });
  expect(parseLine("2시간의 비밀 읽기", day).title).toBe("2시간의 비밀 읽기");
  expect(parseLine("오늘 2시간 복습", day, null, ["minutes"]).title).toBe(
    "2시간 복습",
  );
});
it("재전송은 한 번만 저장하며 같은 제목은 별도로 허용한다", () => {
  const d = emptyPlanner(),
    id = uid();
  for (const k of [id, id, uid()]) addEntry(d, parseLine("복습", day), day, k);
  expect(schema.parse(d).weekly_tasks).toHaveLength(2);
});
it("반복 한 회 수정 및 완료는 다른 날짜에 영향을 주지 않는다", () => {
  const d = data("매주 월수금 오전 7시 운동 40분");
  const t = d.weekly_tasks[0];
  expect(range(d, day, plus(day, 6))).toHaveLength(3);
  toggleDone(d, t, day, true);
  expect(onDay(t, day)).toBe(false);
  const wed = plus(day, 2);
  updateEntry(d, t, parseLine("오전 9시 수영 25분", day, wed), wed, "one");
  expect(range(d, wed)).toMatchObject([{ title: "수영", start_min: 540 }]);
  expect(range(d, plus(day, 4))[0].title).toBe("운동");
});
it("31일과 말일을 구분한다", () => {
  const d = data("매월 31일 납부", "매월 말일 정산");
  expect(nextDates(d.weekly_tasks[0].details!, day)).toEqual([
    "2026-12-31",
    "2027-01-31",
    "2027-03-31",
  ]);
  expect(nextDates(d.weekly_tasks[1].details!, day)[2]).toBe("2027-02-28");
});
it("가상 일정을 옮겨도 복제하지 않는다", () => {
  const d = data("오늘 오전 9시 개발 1시간");
  moveBlock(d, range(d, day)[0], plus(day, 1), 780);
  expect(range(schema.parse(d), day, plus(day, 2))).toHaveLength(1);
  expect(d.weekly_tasks[0].details?.planned).toBe(plus(day, 1));
});
it("제목만 등록해도 스톱워치에서 한 번만 질문한다", () => {
  const d = data("리뷰");
  const b = startEntry(d, at(540), d.weekly_tasks[0]);
  expect(b.capture?.stopwatch).toBe(true);
  expect(progressState(b, "once", at(559))).toBeNull();
  recordCheck(d, b, at(560));
  recordCheck(d, b, at(561), {
    askedAt: at(560).toISOString(),
    answer: "skipped",
    note: "",
  });
  expect(progressState(d.schedule_blocks[0], "once", at(600))).toBeNull();
  expect(() => startEntry(d, at(580), d.weekly_tasks[0])).toThrow();
  completeNow(d, b, at(600));
  expect(d.weekly_tasks[0]).toMatchObject({
    status: "open",
    completed_min: 60,
  });
});
it("40분은 중간에 한 번 묻고 짧은 일에는 생략한다", () => {
  for (const n of [5, 40]) {
    const d = data("영어 " + n + "분");
    const b = startEntry(d, at(540), d.weekly_tasks[0]);
    if (n === 5) expect(progressState(b, "once", at(543))).toBeNull();
    else {
      expect(progressState(b, "once", at(559))).toBeNull();
      recordCheck(d, b, at(560));
      expect(
        progressState(d.schedule_blocks[0], "once", at(565))?.followUp,
      ).toBe(false);
    }
  }
});
it("주간 10시간 중 실적 2시간 예정 3시간이면 추가 5시간을 여러 날에 배치한다", () => {
  const d = data(
    "이번 주 개발 10시간",
    "오늘 코드 작성 2시간 #개발",
    "내일 오후 2시 리뷰 3시간 #개발",
  );
  const [goal, task] = d.weekly_tasks;
  const b = startEntry(d, at(540), task);
  completeNow(d, b, at(660));
  const progress = () => weeklyProgress(d, day, at(660))[0];
  expect(progress()).toMatchObject({
    completed_min: 120,
    remaining: 480,
    needed: 300,
    planned: 180,
  });
  const plan = goalPlan(d, goal.id, at(660));
  expect(new Set(plan.map((b) => b.date)).size).toBe(5);
  const before = structuredClone(d);
  applyPlan(d, plan, at(660));
  expect(progress().needed).toBe(0);
  expect(goalPlan(d, goal.id, at(660))).toHaveLength(0);
  expect(() => applyPlan(d, plan, at(660))).toThrow();
  expect(
    weeklyProgress(d, plus(day, 7), at(660)).some((t) => t.id === goal.id),
  ).toBe(false);
  undoChanged(before, d)(d);
  expect(progress().needed).toBe(300);
});
it("예정 구간 충돌을 다시 확인하며 수동 조정을 보존한다", () => {
  const d = data("매주 공부 3시간");
  const g = d.weekly_tasks[0],
    now = at(480);
  const items = goalPlan(d, g.id, now);
  saveBlock(d, makeBlock("휴식", day, 480, 60));
  expect(() => applyPlan(d, items, now)).toThrow();
  g.details = {
    tag: "",
    at: null,
    planned: null,
    repeat: "",
    auto: true,
    notes: "",
  };
  refreshAutomatic(d, now);
  const first = d.schedule_blocks.find((b) => b.capture?.automatic)!;
  moveBlock(d, first, day, 840);
  refreshAutomatic(d, now);
  expect(d.schedule_blocks.find((b) => b.id === first.id)).toMatchObject({
    start_min: 840,
    capture: { automatic: false },
  });
  expect(d.schedule_blocks).toHaveLength(4);
});
it("완료를 취소하면 옮겨 둔 시간대로 복원한다", () => {
  const d = data("오늘 오전 9시 복습 30분");
  moveBlock(d, range(d, day)[0], day, 840);
  toggleDone(d, d.weekly_tasks[0], day, true);
  const saved = schema.parse(d);
  expect(range(saved, day)).toHaveLength(0);
  toggleDone(saved, saved.weekly_tasks[0], day, false);
  expect(range(saved, day)).toMatchObject([{ start_min: 840 }]);
});
it("이후 반복 편집은 사용자가 미리 옮긴 회차를 보존한다", () => {
  const d = data("매일 오전 9시 복습 30분");
  const wed = plus(day, 2),
    tue = plus(day, 1);
  moveBlock(d, range(d, wed)[0], wed, 840);
  updateEntry(
    d,
    d.weekly_tasks[0],
    parseLine("매일 오전 10시 복습 30분", day, tue),
    tue,
    "future",
  );
  expect(range(d, day, wed).map((b) => b.start_min)).toEqual([540, 600, 840]);
});
it("잘못된 날짜는 제목에 보존한다", () => {
  expect(parseLine("2026-02-30 치과", day).title).toBe("2026-02-30 치과");
});
it("화목 반복을 월요일에 등록하면 첫 회차인 화요일을 계획일로 쓴다", () => {
  const d = data("매주 화목 오후 7시 수영 40분 #운동");
  expect(d.weekly_tasks[0].details?.planned).toBe(plus(day, 1));
  expect(range(d, day)).toHaveLength(0);
  expect(range(d, plus(day, 1))).toMatchObject([
    { start_min: 1140, end_min: 1180 },
  ]);
});

it("옮긴 회차부터 수정하면 해당 회차는 새 값으로 바뀌고 나중에 옮긴 회차는 보존한다", () => {
  const d = data("매일 오전 9시 독서 30분");
  const tue = plus(day, 1),
    wed = plus(day, 2);
  moveBlock(d, range(d, tue)[0], tue, 840);
  moveBlock(d, range(d, wed)[0], wed, 960);
  const edit = parseLine("매일 오후 1시 독서 45분 #취미", day, tue);
  edit.info.notes = "소설";
  updateEntry(d, d.weekly_tasks[0], edit, tue, "future");
  const saved = schema.parse(d);
  expect(range(saved, day, wed).map((b) => [b.start_min, b.end_min])).toEqual([
    [540, 570],
    [780, 825],
    [960, 990],
  ]);
  expect(saved.weekly_tasks.at(-1)?.details).toMatchObject({
    notes: "소설",
    tag: "취미",
  });
});
it("날짜를 옮긴 회차만 수정하면 원래 날짜의 예약은 생기지 않는다", () => {
  const d = data("매주 월 오전 9시 독서 30분");
  const tue = plus(day, 1);
  moveBlock(d, range(d, day)[0], tue, 840);
  updateEntry(
    d,
    d.weekly_tasks[0],
    parseLine("오후 1시 독서 45분", day, tue),
    day,
    "one",
  );
  expect(range(d, day, plus(day, 7)).map((b) => [b.date, b.start_min])).toEqual(
    [
      [tue, 780],
      [plus(day, 7), 540],
    ],
  );
});
it("단독 일정의 분류와 메모를 보존한다", () => {
  const d = emptyPlanner();
  const b = makeBlock("회의", day, 600, 30);
  b.capture = { tag: "업무", notes: "안건 2개" };
  saveBlock(d, b);
  expect(range(schema.parse(d), day)[0].capture).toEqual(b.capture);
});

it("이미 나눈 반복 일정을 다시 수정해도 다음 구간과 겹치지 않는다", () => {
  const d = data("매일 오전 9시 독서 30분");
  const tue = plus(day, 1),
    wed = plus(day, 2);
  updateEntry(
    d,
    d.weekly_tasks[0],
    parseLine("매일 오후 1시 독서 45분", day, wed),
    wed,
    "future",
  );
  const t = d.weekly_tasks[0];
  const edit = parseLine("매일 오후 2시 독서 45분", day, tue);
  updateEntry(d, t, edit, tue, "future");
  expect(range(d, day, wed).map((b) => b.start_min)).toEqual([540, 840, 780]);
});

it.each([635, 690])(
  "옮긴 일정의 시작부터 기록하면 종료 전후 모두 새 시각을 기준으로 삼는다 (%i)",
  (now) => {
    const d = data("오늘 오전 9시 공부 30분");
    const moved = moveBlock(d, range(d, day)[0], day, 620, 45);
    const task = d.weekly_tasks[0];
    const live = startScheduledEntry(d, task.id, day, 620, at(now));
    expect(live).toMatchObject({
      id: moved.id,
      start_min: 620,
      end_min: 665,
      actual_start_at: stamp(day, 620),
      status: "in_progress",
    });
    expect(timing(live, at(now)).elapsed).toBe((now - 620) * 60000);
    expect(range(d, day)).toHaveLength(1);
  },
);
it("이전 날짜의 반복 한 회만 오늘로 옮기고 변경 시각부터 시작한다", () => {
  const prev = plus(day, -1);
  const d = emptyPlanner();
  addEntry(d, parseLine("매일 오전 9시 공부 30분", prev), prev);
  const t = d.weekly_tasks[0];
  const saved = updateEntry(
    d,
    t,
    parseLine("오늘 오후 1시 공부 50분", day),
    prev,
    "one",
  );
  const live = startScheduledEntry(d, saved.id, day, 780, at(790));
  expect(live).toMatchObject({
    weekly_task_id: saved.id,
    start_min: 780,
    end_min: 830,
    actual_start_at: stamp(day, 780),
  });
  expect(range(d, prev)).toHaveLength(0);
  expect(range(d, day).filter((b) => b.status === "scheduled")).toMatchObject([
    { weekly_task_id: t.id, start_min: 540 },
  ]);
});
it("다른 날로 옮겨 놓은 회차는 원래 회차의 ID로 구분한다", () => {
  const d = data("매일 오전 9시 공부 30분");
  const tomorrow = plus(day, 1);
  const b = moveBlock(d, range(d, tomorrow)[0], day, 645);
  expect(
    startScheduledEntry(d, d.weekly_tasks[0].id, tomorrow, 645, at(665)).id,
  ).toBe(b.id);
  expect(range(d, day)[0].status).toBe("scheduled");
});
it("종료 미정은 예약한 시각부터 스톱워치로 기록한다", () => {
  const d = data("오늘 오전 9시 산책");
  const b = startScheduledEntry(d, d.weekly_tasks[0].id, day, 540, at(560));
  expect(b.capture?.stopwatch).toBe(true);
  expect(timing(b, at(560)).elapsed).toBe(20 * 60000);
});
it("미래 시각, 잘못된 시각, 중복 시작은 차단한다", () => {
  const d = data("오늘 오전 9시 공부 30분", "오늘 오전 10시 운동 30분");
  const [t, other] = d.weekly_tasks;
  expect(() => startScheduledEntry(d, t.id, day, 540, at(500))).toThrow();
  expect(() => startScheduledEntry(d, t.id, day, 520, at(545))).toThrow();
  startScheduledEntry(d, t.id, day, 540, at(545));
  expect(() => startScheduledEntry(d, other.id, day, 600, at(620))).toThrow();
  expect(d.schedule_blocks).toHaveLength(1);
});
