import { describe, expect, it } from "vitest";
import { makeBlock, seed, uid, type Data } from "./model";
import {
  activeBlock,
  cancelWaiting,
  isRestWaiting,
  planRestWait,
  startWaiting,
  workedMinutes,
  timing,
  pauseFocus,
  resumeFocus,
  finishFocus,
  defaultFocusPreferences,
  rhythmTiming,
  startRhythmSession,
  focusPreferencesSchema,
  focusMinutesSchema,
  startFocus,
  blockFocusMinutes,
  markBlockDone,
  unmarkBlockDone,
  editFocusBlock,
} from "./focus";
import { deleteRule, range } from "./calendar";
import { extensionEnd } from "./scheduler";
import { stamp } from "./time";

const day = "2026-11-23";
const at = (minute: number) => new Date(stamp(day, minute));

describe("한 블록 안의 집중과 휴식", () => {
  const studying = () => ({
    ...makeBlock("10시간 공부", day, 540, 600),
    status: "in_progress" as const,
    actual_start_at: stamp(day, 540),
  });

  it("누적 휴식과 현재 휴식 중에도 예정 종료는 19:00으로 고정된다", () => {
    const b = {
      ...studying(),
      paused_ms: 60 * 60000,
      paused_at: stamp(day, 1020),
    };
    expect(timing(b, at(1080))).toMatchObject({
      remaining: 60 * 60000,
      elapsed: 7 * 60 * 60000,
      pausedTotal: 2 * 60 * 60000,
    });
    expect(timing(b, at(1150)).remaining).toBe(-10 * 60000);
    expect(b.end_min).toBe(1140);
  });

  it("재개는 휴식을 한 번만 누적하고 순수 집중 시간부터 이어간다", () => {
    const paused = pauseFocus(studying(), at(600));
    expect(pauseFocus(paused, at(610))).toBe(paused);
    const resumed = resumeFocus(paused, at(630));
    expect(resumed).toMatchObject({
      paused_at: null,
      paused_ms: 30 * 60000,
      end_min: 1140,
    });
    expect(resumeFocus(resumed, at(640))).toBe(resumed);
    expect(timing(resumed, at(660)).elapsed).toBe(90 * 60000);
  });

  it("휴식 중 완료도 현재까지 쉰 시간을 차감한다", () => {
    const b = {
      ...studying(),
      paused_ms: 60 * 60000,
      paused_at: stamp(day, 1110),
    };
    const finished = finishFocus(b, at(1140));
    expect(finished).toMatchObject({
      status: "done",
      paused_at: null,
      paused_ms: 90 * 60000,
      actual_end_at: stamp(day, 1140),
    });
    expect(
      workedMinutes(
        finished.actual_start_at!,
        finished.actual_end_at!,
        finished.paused_ms,
      ),
    ).toBe(510);
  });

  it("지정 휴식이 끝나도 자동 재개하지 않고 초과 휴식도 누적한다", () => {
    const b = pauseFocus(studying(), at(590));
    const prefs = {
      ...defaultFocusPreferences(b),
      breakStartedAt: b.paused_at,
      breakMinutes: 10 as const,
    };
    expect(rhythmTiming(b, at(600), prefs).breakRemaining).toBe(0);
    expect(rhythmTiming(b, at(605), prefs).breakRemaining).toBe(-5 * 60000);
    expect(b.paused_at).toBe(stamp(day, 590));
    expect(timing(b, at(605)).elapsed).toBe(50 * 60000);
    expect(resumeFocus(b, at(605)).paused_ms).toBe(15 * 60000);
    expect(finishFocus(b, at(605)).paused_ms).toBe(15 * 60000);
  });

  it("자유 휴식은 경과 시간을 표시하고 이전 휴식 목표를 재사용하지 않는다", () => {
    const b = pauseFocus(studying(), at(600));
    const prefs = {
      ...defaultFocusPreferences(b),
      breakStartedAt: stamp(day, 580),
      breakMinutes: 5 as const,
    };
    expect(rhythmTiming(b, at(612), prefs)).toMatchObject({
      breakRemaining: null,
      breakElapsed: 12 * 60000,
    });
  });

  it.each([25, 50, 90] as const)(
    "%i분 리듬 세션과 휴식 후 새로운 세션을 계산한다",
    (rhythm) => {
      let b = studying();
      let prefs = startRhythmSession(defaultFocusPreferences(b), 0, rhythm);
      expect(rhythmTiming(b, at(550), prefs).focusRemaining).toBe(
        (rhythm - 10) * 60000,
      );
      expect(rhythmTiming(b, at(540 + rhythm), prefs).focusRemaining).toBe(0);
      expect(timing(b, at(545 + rhythm)).elapsed).toBe((rhythm + 5) * 60000);
      const paused = pauseFocus(b, at(545 + rhythm));
      const resumed = resumeFocus(paused, at(560 + rhythm));
      prefs = startRhythmSession(
        prefs,
        timing(resumed, at(560 + rhythm)).elapsed,
      );
      expect(
        rhythmTiming(resumed, at(560 + rhythm), prefs).focusRemaining,
      ).toBe(rhythm * 60000);
      expect(
        rhythmTiming(resumed, at(561 + rhythm), prefs).focusRemaining,
      ).toBe((rhythm - 1) * 60000);
      expect(resumed.end_min).toBe(1140);
      expect(startRhythmSession(prefs, 0, 0).rhythm).toBe(0);
    },
  );

  it("새로고침용 설정은 목표와 알림 여부를 보존하고 손상된 값은 거부한다", () => {
    const prefs = {
      ...defaultFocusPreferences(studying()),
      rhythm: 50 as const,
      breakStartedAt: stamp(day, 590),
      breakMinutes: 10 as const,
      focusNotified: true,
    };
    expect(
      focusPreferencesSchema.parse(JSON.parse(JSON.stringify(prefs))),
    ).toEqual(prefs);
    expect(
      focusPreferencesSchema.safeParse({ ...prefs, rhythm: 13.5 }).success,
    ).toBe(false);
    expect(
      focusPreferencesSchema.safeParse({ ...prefs, sessionElapsed: -1 })
        .success,
    ).toBe(false);
  });

  it("45분 작업·12분 휴식 조합으로 집중, 초과 휴식, 새 세션을 이어간다", () => {
    const b = studying();
    let prefs = startRhythmSession(defaultFocusPreferences(b), 0, 45, 12);
    expect(prefs).toMatchObject({ rhythm: 45, rhythmBreakMinutes: 12 });
    expect(rhythmTiming(b, at(570), prefs).focusRemaining).toBe(15 * 60000);
    expect(rhythmTiming(b, at(585), prefs).focusRemaining).toBe(0);
    const paused = pauseFocus(b, at(585));
    prefs = {
      ...prefs,
      breakStartedAt: paused.paused_at,
      breakMinutes: prefs.rhythmBreakMinutes,
    };
    expect(rhythmTiming(paused, at(590), prefs).breakRemaining).toBe(7 * 60000);
    expect(rhythmTiming(paused, at(600), prefs).breakRemaining).toBe(
      -3 * 60000,
    );
    expect(paused.paused_at).toBe(stamp(day, 585));
    const resumed = resumeFocus(paused, at(600));
    prefs = startRhythmSession(prefs, timing(resumed, at(600)).elapsed);
    expect(prefs).toMatchObject({ rhythm: 45, rhythmBreakMinutes: 12 });
    expect(rhythmTiming(resumed, at(605), prefs).focusRemaining).toBe(
      40 * 60000,
    );
    const finished = finishFocus(resumed, at(610));
    expect(
      workedMinutes(
        finished.actual_start_at!,
        finished.actual_end_at!,
        finished.paused_ms,
      ),
    ).toBe(55);
    expect(resumed.end_min).toBe(1140);
  });

  it.each([
    [25, 5],
    [50, 10],
    [90, 15],
  ])("기존 %i분 리듬 저장값을 %i분 휴식과 함께 읽는다", (rhythm, rest) => {
    const { rhythmBreakMinutes, ...legacy } =
      defaultFocusPreferences(studying());
    const restored = focusPreferencesSchema.parse({ ...legacy, rhythm });
    expect(restored.rhythmBreakMinutes).toBe(rest);
  });

  it("직접 입력한 휴식 목표와 독립적인 리듬 설정을 저장한다", () => {
    const prefs = {
      ...defaultFocusPreferences(studying()),
      rhythm: 45,
      rhythmBreakMinutes: 12,
      breakMinutes: 7,
      breakStartedAt: stamp(day, 600),
    };
    expect(
      focusPreferencesSchema.parse(JSON.parse(JSON.stringify(prefs))),
    ).toEqual(prefs);
    for (const value of [0, -1, 1.5, NaN, Infinity]) {
      expect(focusMinutesSchema.safeParse(value).success).toBe(false);
    }
    expect(focusMinutesSchema.safeParse(1).success).toBe(true);
    expect(focusMinutesSchema.safeParse(600).success).toBe(true);
  });
});
function empty(): Data {
  return {
    ...seed(day),
    favorites: [],
    recurring_rules: [],
    weekly_tasks: [],
    schedule_blocks: [],
  };
}

describe("일정 시작 시각과 사후 완료", () => {
  function setup() {
    const data = empty();
    const task = {
      ...seed(day).weekly_tasks[0],
      estimated_min: 120,
      completed_min: 20,
      status: "open" as const,
    };
    const block = {
      ...makeBlock("공부", day, 900, 120),
      weekly_task_id: task.id,
    };
    data.weekly_tasks.push(task);
    data.schedule_blocks.push(block);
    return { data, task, block };
  }

  it.each([
    [940, 40, 80],
    [1030, 130, -10],
  ])(
    "%i분에 타이머를 열어도 15:00–17:00을 유지한다",
    (opened, elapsed, remaining) => {
      const { data, block } = setup();
      const active = startFocus(data, block, at(opened));
      expect(data.schedule_blocks[0]).toMatchObject({
        status: "in_progress",
        start_min: 900,
        end_min: 1020,
        actual_start_at: stamp(day, 900),
      });
      expect(timing(active, at(opened))).toMatchObject({
        elapsed: elapsed * 60000,
        remaining: remaining * 60000,
      });
      expect(
        timing({ ...active, actual_start_at: stamp(day, opened) }, at(opened))
          .elapsed,
      ).toBe(elapsed * 60000);
    },
  );

  it("14:30에 미리 시작하면 소요시간을 유지하면서 시작을 앞당긴다", () => {
    const { data, block } = setup();
    expect(startFocus(data, block, at(870))).toMatchObject({
      start_min: 870,
      end_min: 990,
      actual_start_at: stamp(day, 870),
    });
  });

  it("사후 완료는 일정 시간을 유지하고 휴식을 제외한 시간만 한 번 누적한다", () => {
    const { data, task, block } = setup();
    data.schedule_blocks[0] = { ...block, paused_ms: 20 * 60000 };
    markBlockDone(data, block);
    markBlockDone(data, block);
    const done = data.schedule_blocks[0];
    expect(done).toMatchObject({
      start_min: 900,
      end_min: 1020,
      status: "done",
      actual_start_at: stamp(day, 900),
      actual_end_at: stamp(day, 1020),
      paused_at: null,
      paused_ms: 20 * 60000,
    });
    expect(blockFocusMinutes(done)).toBe(100);
    expect(task).toMatchObject({ completed_min: 120, status: "done" });
    expect(
      blockFocusMinutes({
        ...done,
        actual_start_at: null,
        actual_end_at: null,
      }),
    ).toBe(100);
  });

  it.each([
    { completedAt: 1005, pausedMinutes: 35, focusedMinutes: 85 },
    { completedAt: 1035, pausedMinutes: 50, focusedMinutes: 70 },
    { completedAt: 985, pausedMinutes: 20, focusedMinutes: 100 },
  ])(
    "휴식 중 $completedAt분에 사후 완료하면 휴식을 $pausedMinutes분으로 기록한다",
    ({ completedAt, pausedMinutes, focusedMinutes }) => {
      const { data, task, block } = setup();
      data.schedule_blocks[0] = {
        ...block,
        status: "in_progress",
        actual_start_at: stamp(day, 900),
        paused_at: stamp(day, 990),
        paused_ms: 20 * 60000,
      };

      markBlockDone(data, block, at(completedAt));

      const done = data.schedule_blocks[0];
      expect(done).toMatchObject({
        status: "done",
        actual_end_at: stamp(day, 1020),
        paused_at: null,
        paused_ms: pausedMinutes * 60000,
      });
      expect(blockFocusMinutes(done)).toBe(focusedMinutes);
      expect(task.completed_min).toBe(20 + focusedMinutes);
    },
  );

  it("완료 취소는 해당 기록만 차감하고 다시 열어 준다", () => {
    const { data, task, block } = setup();
    markBlockDone(data, block);
    unmarkBlockDone(data, block);
    unmarkBlockDone(data, block);
    expect(data.schedule_blocks[0]).toMatchObject({
      status: "scheduled",
      actual_start_at: null,
      actual_end_at: null,
      start_min: 900,
      end_min: 1020,
    });
    expect(task).toMatchObject({ completed_min: 20, status: "open" });
  });

  it("이전 완료 기록을 취소해도 할 일 누적 시간이 음수가 되지 않는다", () => {
    const { data, task, block } = setup();
    data.schedule_blocks[0] = { ...block, status: "done" };
    unmarkBlockDone(data, block);
    expect(task.completed_min).toBe(0);
  });

  it("진행 중인 일정과 완료 기록의 수정 시각을 동기화하고 할 일에 차이를 반영한다", () => {
    const { data, task, block } = setup();
    const active = startFocus(data, block, at(940));
    editFocusBlock(data, active, day, 910, 120);
    expect(data.schedule_blocks[0].actual_start_at).toBe(stamp(day, 910));
    markBlockDone(data, active);
    editFocusBlock(data, active, "2026-11-22", 840, 30);
    expect(data.schedule_blocks[0]).toMatchObject({
      actual_start_at: stamp("2026-11-22", 840),
      actual_end_at: stamp("2026-11-22", 870),
    });
    expect(task).toMatchObject({ completed_min: 50, status: "open" });
  });
});

describe("휴식 대기 모드", () => {
  const setup = () => {
    const d = empty(),
      next = makeBlock("영어", day, 900, 60),
      after = makeBlock("운동", day, 960, 30),
      other = makeBlock("독서", day, 1200, 30);
    d.schedule_blocks.push(next, after, other);
    return { d, next, after, other };
  };

  it("N분 쉬고 시작을 고르면 다음 일정은 scheduled로 남고 예정 시각만 밀린다", () => {
    const { d, next, after } = setup();
    planRestWait(d, next.id, day, 910);
    const rows = range(d, day);
    const n = rows.find((b) => b.id === next.id)!;
    expect(n).toMatchObject({
      status: "scheduled",
      start_min: 910,
      end_min: 970,
      actual_start_at: null,
    });
    // 이어 붙은 다음 일정도 함께 밀리고 여전히 scheduled
    expect(rows.find((b) => b.id === after.id)).toMatchObject({
      status: "scheduled",
      start_min: 970,
    });
    expect(d.schedule_blocks.some((b) => b.status === "in_progress")).toBe(
      false,
    );
  });

  it("대기 중에도 다른 일정 타이머를 시작할 수 있다", () => {
    const { d, next, other } = setup();
    planRestWait(d, next.id, day, 910);
    expect(() => activeBlock(d, other)).not.toThrow();
  });

  it("지금 바로 시작하면 현재 시각으로 in_progress 전환된다", () => {
    const { d, next } = setup();
    planRestWait(d, next.id, day, 910);
    const nowIso = stamp(day, 903);
    startWaiting(d, next.id, day, 903, nowIso);
    const n = d.schedule_blocks.find((b) => b.id === next.id)!;
    expect(n).toMatchObject({
      status: "in_progress",
      start_min: 903,
      end_min: 963,
      actual_start_at: nowIso,
    });
  });

  it("카운트다운 종료(예정 시각 도달) 시 예정 시각 그대로 시작된다", () => {
    const { d, next } = setup();
    planRestWait(d, next.id, day, 910);
    startWaiting(d, next.id, day, 910, stamp(day, 910));
    expect(d.schedule_blocks.find((b) => b.id === next.id)).toMatchObject({
      status: "in_progress",
      start_min: 910,
    });
  });

  it("대기 중 탭을 늦게 열어도 시작·종료 시각을 밀지 않는다", () => {
    const { d, next } = setup();
    planRestWait(d, next.id, day, 910);
    const active = startWaiting(d, next.id, day, 925, stamp(day, 925));
    expect(active).toMatchObject({
      start_min: 910,
      end_min: 970,
      actual_start_at: stamp(day, 910),
    });
  });

  it("대기 취소는 scheduled 상태를 유지한다", () => {
    const { d, next } = setup();
    planRestWait(d, next.id, day, 910);
    cancelWaiting(d, next.id, Date.parse(stamp(day, 902)));
    expect(d.schedule_blocks.find((b) => b.id === next.id)).toMatchObject({
      status: "scheduled",
      start_min: 910,
      actual_start_at: null,
    });
  });

  it("미래 actual_start_at으로 잠긴 기존 데이터도 취소·즉시 시작할 수 있다", () => {
    const { d, next } = setup();
    const legacy = {
      ...next,
      status: "in_progress" as const,
      actual_start_at: stamp(day, 910),
    };
    d.schedule_blocks = d.schedule_blocks.map((b) =>
      b.id === next.id ? legacy : b,
    );
    const now = Date.parse(stamp(day, 902));
    expect(isRestWaiting(legacy, now)).toBe(true);
    cancelWaiting(d, next.id, now);
    expect(d.schedule_blocks.find((b) => b.id === next.id)!.status).toBe(
      "scheduled",
    );
    d.schedule_blocks = d.schedule_blocks.map((b) =>
      b.id === next.id ? legacy : b,
    );
    startWaiting(d, next.id, day, 902, stamp(day, 902));
    expect(d.schedule_blocks.find((b) => b.id === next.id)).toMatchObject({
      status: "in_progress",
      start_min: 902,
      actual_start_at: stamp(day, 902),
    });
  });
});

describe("할 일 누적 시간", () => {
  it("시작 후 1분 미만으로 완료해도 최소 1분을 기록한다", () => {
    expect(
      workedMinutes("2026-11-23T05:00:00.000Z", "2026-11-23T05:00:20.000Z", 0),
    ).toBe(1);
  });
  it("일시정지 시간을 빼고 분 단위로 내림한다", () => {
    expect(
      workedMinutes(
        "2026-11-23T05:00:00.000Z",
        "2026-11-23T05:30:30.000Z",
        5 * 60000,
      ),
    ).toBe(25);
  });
  it("실제 작업 시간이 없으면 0분", () => {
    expect(
      workedMinutes("2026-11-23T05:00:00.000Z", "2026-11-23T05:00:00.000Z", 0),
    ).toBe(0);
  });
});

describe("반복 일정 삭제", () => {
  it("규칙을 지우고 기존 블록의 recurring_rule_id를 null로 정리한다", () => {
    const d = empty(),
      id = uid();
    d.recurring_rules.push({
      id,
      title: "아침 운동",
      color: "mint",
      start_min: 420,
      duration_min: 30,
      days_of_week: [0, 1, 2, 3, 4, 5, 6],
      is_active: true,
      starts_on: null,
      block_type: "task",
    });
    const done = {
      ...range(d, "2026-11-20")[0],
      status: "done" as const,
      is_recurring_override: true,
    };
    const excluded = {
      ...range(d, "2026-11-21")[0],
      status: "excluded" as const,
      is_recurring_override: true,
    };
    const unrelated = makeBlock("독서", day, 600, 30);
    d.schedule_blocks.push(done, excluded, unrelated);

    deleteRule(d, id);

    expect(d.recurring_rules).toHaveLength(0);
    expect(d.schedule_blocks.find((b) => b.id === done.id)).toMatchObject({
      recurring_rule_id: null,
      is_recurring_override: false,
      status: "done",
    });
    expect(d.schedule_blocks.some((b) => b.id === excluded.id)).toBe(false);
    expect(d.schedule_blocks.find((b) => b.id === unrelated.id)).toEqual(
      unrelated,
    );
    // 백업 참조 무결성: 존재하지 않는 규칙을 가리키는 블록이 없다
    expect(d.schedule_blocks.every((b) => b.recurring_rule_id === null)).toBe(
      true,
    );
    // 더 이상 반복 인스턴스가 생성되지 않는다
    expect(range(d, day).map((b) => b.title)).toEqual(["독서"]);
  });
});

describe("지금 작업 길어짐", () => {
  it("15:30 종료 예정 작업에 60분을 고르면 16:30까지 연장된다", () => {
    expect(extensionEnd(930, 60)).toBe(990);
  });
  it("자정을 넘지 않도록 제한한다", () => {
    expect(extensionEnd(1400, 60)).toBe(1440);
  });
});
