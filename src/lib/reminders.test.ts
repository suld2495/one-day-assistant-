import { expect, it } from "vitest";
import { makeBlock, seed } from "./model";
import { defaultFocusPreferences } from "./focus";
import { dueReminders } from "./reminders";
import { stamp } from "./time";
const day = "2026-12-12",
  settings = {
    ...seed(day).settings,
    notify_before_min: 5 as const,
    notify_end_checkin: true,
    notify_evening_enabled: true,
    notify_evening_min: 1320,
    active_start_min: 480,
    active_end_min: 1380,
  };
const b = makeBlock("연습", day, 720, 15);
const at = (min: number, s = 0) =>
  new Date(Date.parse(stamp(day, min)) + s * 1000);
it("시작 5분 전 한 분 동안 같은 알림을 한 번 식별하고 완료·제외 일정은 건너뛴다", () => {
  const list = dueReminders(
    [b, { ...b, status: "done" }, { ...b, status: "excluded" }],
    settings,
    at(715),
  );
  expect(list.map((r) => r.kind)).toEqual(["start"]);
  expect(dueReminders([b], settings, at(715, 59))).toEqual(list);
  expect(dueReminders([b], settings, at(716))).toEqual([]);
  expect(
    dueReminders([b], { ...settings, notify_before_min: 0 }, at(715)),
  ).toEqual([]);
  expect(
    dueReminders([b], { ...settings, active_start_min: 718 }, at(715)),
  ).toEqual([]);
  expect(
    dueReminders([b], { ...settings, notify_before_min: 10 }, at(710)),
  ).toHaveLength(1);
});
it("타이머가 끝나는 초에 체크인하고 연장·완료하면 원래 알림은 취소한다", () => {
  const row = {
    ...b,
    status: "in_progress" as const,
    actual_start_at: at(720, 52).toISOString(),
  };
  expect(dueReminders([row], settings, at(735, 51))).toHaveLength(0);
  expect(dueReminders([row], settings, at(735, 52))[0]?.kind).toBe("end");
  expect(
    dueReminders(
      [
        { ...row, end_min: 745 },
        { ...row, status: "done" },
      ],
      settings,
      at(735, 52),
    ),
  ).toHaveLength(0);
  expect(dueReminders([b], settings, at(735))[0]?.kind).toBe("end");
  expect(
    dueReminders([b], { ...settings, notify_end_checkin: false }, at(735)),
  ).toHaveLength(0);
});
it("하루 정리는 켜진 날의 설정 시각에만 표시한다", () => {
  expect(dueReminders([], settings, at(1320))[0]?.kind).toBe("evening");
  expect(
    dueReminders([], { ...settings, notify_evening_enabled: false }, at(1320)),
  ).toHaveLength(0);
  expect(dueReminders([], settings, at(1321))).toHaveLength(0);
});
it("휴식 종료는 트리거로 노출되고 자유 휴식·재개 후에는 뜨지 않는다", () => {
  const pausedAt = at(720).toISOString();
  const row = {
    ...b,
    end_min: 780,
    status: "in_progress" as const,
    actual_start_at: at(700).toISOString(),
    paused_at: pausedAt,
  };
  const prefs = new Map([
    [
      b.id,
      {
        ...defaultFocusPreferences(row),
        breakStartedAt: pausedAt,
        breakMinutes: 10,
      },
    ],
  ]);
  expect(dueReminders([row], settings, at(729), prefs)).toEqual([]);
  const due = dueReminders([row], settings, at(730), prefs);
  expect(due.map((r) => r.kind)).toEqual(["break-end"]);
  // A periodic checker still sees the same key a few minutes later.
  expect(dueReminders([row], settings, at(734), prefs)).toEqual(due);
  expect(dueReminders([row], settings, at(735), prefs)).toEqual([]);
  // Without focus preferences, or with a free break, there is no trigger.
  expect(dueReminders([row], settings, at(730))).toEqual([]);
  const free = new Map([
    [b.id, { ...defaultFocusPreferences(row), breakStartedAt: pausedAt }],
  ]);
  expect(dueReminders([row], settings, at(730), free)).toEqual([]);
  // Resuming clears paused_at, so the trigger no longer fires.
  expect(
    dueReminders([{ ...row, paused_at: null }], settings, at(730), prefs),
  ).toEqual([]);
});
