import { expect, it } from "vitest";
import { checkDelay, progressState, recordCheck } from "./check-ins";
import { completeNow, interruptionPlan } from "./day";
import { pauseFocus, resumeFocus, startFocus } from "./focus";
import { makeBlock, schema, seed } from "./model";
import { stamp } from "./time";

const day = "2026-12-12";
const at = (minutes: number) =>
  new Date(Date.parse(stamp(day, 720)) + 12000 + minutes * 60000);
function setup() {
  const d = seed(day);
  const b = makeBlock("검수", day, 720, 90);
  d.schedule_blocks = [b];
  d.recurring_rules = [];
  d.settings.progress_interval = "5";
  startFocus(d, b, at(0), true);
  return { d, b: d.schedule_blocks[0] };
}

it("불시 확인은 재접속해도 같은 시점에 뜨며 짧은 일정은 중간에 묻는다", () => {
  const { b } = setup();
  const delay = checkDelay(b, undefined);
  expect(delay).toBeGreaterThanOrEqual(600000);
  expect(delay).toBeLessThanOrEqual(1800000);
  expect(checkDelay(structuredClone(b), "random")).toBe(delay);
  expect(checkDelay({ ...b, end_min: 728 }, "random")).toBe(240000);
});
it("실제 시작 후 휴식 제외 5분, 종료·대기·휴식·비활성 상태는 제외", () => {
  const { b } = setup();
  const paused = pauseFocus(b, at(3));
  const resumed = resumeFocus(paused, at(8));
  expect(progressState(resumed, "5", at(9.99))).toBeNull();
  expect(progressState(resumed, "5", at(10))).toBeTruthy();
  expect(progressState(paused, "5", at(7))).toBeNull();
  expect(progressState(b, "off", at(15))).toBeNull();
  expect(progressState(b, "5", at(90))).toBeNull();
  expect(progressState(b, "5", at(1445))).toBeNull();
  expect(progressState({ ...b, block_type: "rest" }, "5", at(15))).toBeNull();
  for (const status of ["scheduled", "done", "excluded"] as const)
    expect(progressState({ ...b, status }, "5", at(15))).toBeNull();
});
it("응답 전에는 같은 질문을 유지하고 3분 뒤 다시 묻는다", () => {
  const { d, b } = setup();
  recordCheck(d, b, at(5));
  expect(() => recordCheck(d, b, at(6))).toThrow();
  expect(progressState(b, "5", at(7.99))?.followUp).toBe(false);
  expect(progressState(b, "5", at(8))?.followUp).toBe(true);
  recordCheck(d, b, at(9), {
    askedAt: at(5).toISOString(),
    answer: "skipped",
    note: "",
  });
  expect(progressState(b, "5", at(11.99))).toBeNull();
  recordCheck(d, b, at(12));
  expect(progressState(b, "5", at(12))?.followUp).toBe(true);
  expect(b.check_ins).toHaveLength(2);
});
it("답변과 메모는 완료 기록과 백업에 남고 중단 후 남은 일정으로 복제되지 않는다", () => {
  const { d, b } = setup();
  recordCheck(d, b, at(5));
  const reply = {
    askedAt: at(5).toISOString(),
    answer: "distracted" as const,
    note: "  화면 공유  ",
  };
  recordCheck(d, b, at(6), reply);
  expect(progressState(b, "5", at(10.99))).toBeNull();
  expect(progressState(b, "5", at(11))).toBeTruthy();
  expect(
    interruptionPlan(b, 730, 730, crypto.randomUUID()).remainder?.check_ins,
  ).toBeUndefined();
  completeNow(d, b, at(14));
  const copy = schema.parse(JSON.parse(JSON.stringify(d)));
  expect(copy.schedule_blocks[0].check_ins).toMatchObject([
    { answer: "distracted", note: "화면 공유" },
  ]);
  expect(() => recordCheck(d, b, at(15), reply)).toThrow();
});
it("다른 질문의 답변은 거부하고 휴식을 고르면 일정 타이머도 정지한다", () => {
  const { d, b } = setup();
  recordCheck(d, b, at(5));
  expect(() =>
    recordCheck(d, b, at(6), {
      askedAt: at(4).toISOString(),
      answer: "focused",
      note: "",
    }),
  ).toThrow();
  recordCheck(d, b, at(6), {
    askedAt: at(5).toISOString(),
    answer: "break",
    note: "",
  });
  expect(b.paused_at).toBe(at(6).toISOString());
  expect(progressState(b, "5", at(20))).toBeNull();
  expect(progressState(resumeFocus(b, at(20)), "5", at(24))).toBeNull();
});
