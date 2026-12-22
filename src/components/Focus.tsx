"use client";
import { checkTask } from "@/lib/occurrences";
import { CheckHistory } from "./ProgressCheck";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Zap,
  Check,
  Waves,
  Play,
  Clock3,
  ChevronRight,
  Coffee,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { type Block } from "@/lib/model";
import { minute, today, clock, duration, label, stamp } from "@/lib/time";
import { range, saveBlock, moveBlock, freeSlot } from "@/lib/calendar";
import {
  completeAt,
  previewCompleteEnd,
  resolvePastTimer,
  type CompleteEndChoice,
} from "@/lib/day";
import { useScheduleChange } from "./useScheduleChange";
import { RecordEditor } from "./RecordEditor";
import { Extend } from "./Extend";
import {
  startFocus,
  finishFocus,
  cancelWaiting,
  isRestWaiting,
  planRestWait,
  startWaiting,
  waitDeadline,
  scheduledInstant,
  recordTime,
  recordedMs,
  recordedDuration,
  blockFocusMinutes,
  timing,
  pauseFocus,
  resumeFocus,
  rhythmTiming,
  focusMinutesSchema,
  startRhythmSession,
} from "@/lib/focus";
import { type Modal, useUI } from "@/lib/ui";
import { usePlanner } from "./Provider";
import { ModalBox, TimeChip } from "./ui/forms";
import { BreakPicker, RhythmPicker } from "./TimerOptions";
import { useTimerPreferences } from "./useTimerPreferences";
export { timing } from "@/lib/focus";
export function digits(seconds: number) {
  return [Math.floor(seconds / 60), seconds % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}
export function PastTimer({
  block,
  next,
  fromNow = true,
  page = false,
}: {
  block: Block;
  next?: Block;
  fromNow?: boolean;
  page?: boolean;
}) {
  const [end, setEnd] = useState(block.end_min),
    commit = useScheduleChange(),
    open = useUI((s) => s.open),
    router = useRouter();
  const close = () => {
    open(null);
    if (page) router.replace("/today");
  };
  const valid = end > block.start_min && end <= 1440;
  const actual = valid
    ? blockFocusMinutes(
        finishFocus(
          { ...block, end_min: end },
          new Date(stamp(block.date, end)),
        ),
      )
    : 0;
  async function resolve(record: boolean) {
    const now = new Date();
    if (
      await commit(
        (d) => {
          resolvePastTimer(d, block, record ? end : null, now);
          if (next) startFocus(d, next, now, fromNow);
        },
        (record ? duration(actual) + " 기록했어요" : "기존 일정만 남겼어요") +
          (next ? " · " + next.title + " 시작" : ""),
        next ? () => router.replace("/today") : undefined,
      )
    ) {
      open(null);
      if (next) router.push("/timer/" + next.id);
      else if (page) router.replace("/today");
    }
  }
  return (
    <ModalBox title="이전 타이머 정리" close={close} focusContainerOnOpen>
      <div className="note">
        <b>{block.title}</b>
        <p>
          {label(block.date)} · {clock(block.start_min)} 시작
        </p>
      </div>
      <div className="row between">
        <b>종료 시각</b>
        <TimeChip value={end} set={setEnd} />
      </div>
      <small>
        {valid
          ? "휴식을 뺀 " +
            duration(actual) +
            "을 " +
            label(block.date, "M월 d일") +
            "에 기록해요."
          : "시작 이후의 시각을 선택해 주세요."}
      </small>
      {next && <p>정리하면 ‘{next.title}’ 타이머가 시작돼요.</p>}
      <button
        className="primary wide"
        disabled={!valid}
        onClick={() => resolve(true)}
      >
        {next ? "기록하고 시작" : "기록하고 종료"}
      </button>
      <button onClick={() => resolve(false)}>
        {next ? "기존 일정만 남기고 시작" : "기록 없이 일정만 남기기"}
      </button>
    </ModalBox>
  );
}
export function useFocus() {
  const { change, data } = usePlanner(),
    commit = useScheduleChange(),
    open = useUI((s) => s.open),
    router = useRouter();
  async function start(b: Block, fromNow = true) {
    const now = new Date();
    const past = data.schedule_blocks.find(
      (x) => x.status === "in_progress" && x.date < today(now),
    );
    if (past) {
      open({
        kind: "pastTimer",
        block: past,
        next: b.date === today(now) ? b : undefined,
        fromNow,
      });
      return;
    }
    if (
      b.status !== "in_progress" &&
      !(await commit(
        (d) => {
          startFocus(d, b, now, fromNow);
        },
        clock(fromNow ? minute(now) : Math.min(minute(now), b.start_min)) +
          "부터 기록해요",
        () => router.replace("/today"),
      ))
    )
      return;
    open(null);
    router.push("/timer/" + b.id);
  }
  function complete(b: Block, finishTask = false) {
    open({ kind: "completeEnd", block: b, finishTask });
  }
  async function completeWith(
    b: Block,
    choice: CompleteEndChoice,
    finishTask = false,
  ) {
    const now = new Date();
    let result: ReturnType<typeof completeAt> | undefined;
    if (
      (await change((d) => {
        result = completeAt(d, b, choice, now);
        const task = d.weekly_tasks.find((t) => t.id === b.weekly_task_id);
        if (task?.details && !task.activity_goal && finishTask)
          checkTask(task, b.capture?.occurrence ?? b.date, true);
      })) &&
      result
    ) {
      if (result.overflow)
        toast("자정을 넘는 다음 일정은 원래 시각을 유지했어요.");
      if (
        result.next ||
        result.shifted.length ||
        result.block.check_ins?.length
      ) {
        open(result);
        router.push("/timer/" + b.id);
      } else {
        const finished = result.block;
        open(null);
        router.push("/today");
        toast.success(
          finished.title + " · " + recordedDuration(finished) + " 기록",
          {
            action: {
              label: "기록 수정",
              onClick: () => open({ kind: "record", block: finished }),
            },
          },
        );
      }
      return true;
    }
    return false;
  }
  return { start, complete, completeWith };
}
export function CompleteEndPicker({
  block,
  finishTask = false,
  now,
}: {
  block: Block;
  finishTask?: boolean;
  now: Date;
}) {
  const { completeWith } = useFocus(),
    open = useUI((s) => s.open),
    stopwatch = !!block.capture?.stopwatch,
    [customOpen, setCustomOpen] = useState(false),
    [customEnd, setCustomEnd] = useState(() =>
      today(now) > block.date
        ? block.end_min
        : stopwatch
          ? Math.max(block.start_min + 1, Math.min(1440, minute(now)))
          : Math.max(
              block.start_min + 1,
              Math.min(block.end_min, minute(now)),
            ),
    ),
    [busy, setBusy] = useState(false);
  const preview = (choice: CompleteEndChoice) => {
    try {
      return { block: previewCompleteEnd(block, choice, now), error: "" };
    } catch (e) {
      return { block: undefined, error: (e as Error).message };
    }
  };
  const planned = preview({ kind: "planned" }),
    current = preview({ kind: "now" }),
    custom = preview({ kind: "custom", endMin: customEnd });
  const endLabel = (done: Block) =>
    done.end_min === 1440
      ? "24:00"
      : recordTime(done.actual_end_at!).slice(0, 5);
  async function choose(choice: CompleteEndChoice) {
    if (busy) return;
    setBusy(true);
    if (!(await completeWith(block, choice, finishTask))) setBusy(false);
  }
  const option = (
    choice: CompleteEndChoice,
    title: string,
    result: ReturnType<typeof preview>,
    primary: boolean,
  ) => (
    <button
      type="button"
      className={"complete-end-option" + (primary ? " primary" : "")}
      disabled={busy || !result.block}
      onClick={() => void choose(choice)}
    >
      <span>
        <b>{title}</b>
        <small>
          {result.block
            ? endLabel(result.block) +
              " 종료 · 실제 집중 " +
              recordedDuration(result.block)
            : result.error}
        </small>
      </span>
      <Check size={18} />
    </button>
  );
  return (
    <ModalBox
      title="언제 끝냈어요?"
      close={() => open(null)}
      focusContainerOnOpen
    >
      <div className="note">
        <b>{block.title}</b>
        <p>
          {stopwatch
            ? "스톱워치 기록이에요. "
            : "예정 " +
              clock(block.start_min) +
              " – " +
              clock(block.end_min) +
              " · "}
          자동으로 종료되진 않아요. 고른 시각까지만 기록해요.
          {finishTask && " 할 일도 함께 완료해요."}
        </p>
      </div>
      <div className="complete-end-options">
        {!stopwatch &&
          option(
            { kind: "planned" },
            "예정 종료 시각으로 기록",
            planned,
            !!planned.block,
          )}
        {option(
          { kind: "now" },
          "지금 시각으로 기록",
          current,
          stopwatch || !planned.block,
        )}
        <button
          type="button"
          className={
            "complete-end-option" + (customOpen ? " selected" : "")
          }
          aria-pressed={customOpen}
          disabled={busy}
          onClick={() => setCustomOpen(true)}
        >
          <span>
            <b>직접 입력한 시각으로 기록</b>
            <small>실제로 끝낸 시각을 직접 골라요</small>
          </span>
          <Clock3 size={18} />
        </button>
      </div>
      {customOpen && (
        <>
          <div className="row between">
            <b>종료 시각</b>
            <TimeChip value={customEnd} set={setCustomEnd} />
          </div>
          <small aria-live="polite">
            {custom.block ? (
              "휴식을 뺀 실제 집중 " +
              recordedDuration(custom.block) +
              "으로 기록해요."
            ) : (
              <span role="alert">{custom.error}</span>
            )}
          </small>
          <div className="actions">
            <button type="button" disabled={busy} onClick={() => open(null)}>
              취소
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy || !custom.block}
              onClick={() => void choose({ kind: "custom", endMin: customEnd })}
            >
              이 시각으로 기록
            </button>
          </div>
        </>
      )}
    </ModalBox>
  );
}
export function FocusCard({
  b,
  next,
  now,
  compact = false,
}: {
  compact?: boolean;
  b?: Block;
  next?: Block;
  now: Date;
}) {
  const { start, complete } = useFocus(),
    commit = useScheduleChange(),
    { data } = usePlanner(),
    open = useUI((s) => s.open),
    min = minute(now);
  const running = b?.status === "in_progress";
  const live = b && running ? timing(b, now) : undefined;
  const left = live
      ? Math.sign(live.remaining) * Math.ceil(Math.abs(live.remaining) / 60000)
      : b
        ? b.end_min - min
        : 0,
    gap =
      (next?.start_min ?? data.settings.active_end_min) -
      Math.max(min, b?.end_min ?? 0);
  const focus = b ?? next;
  const postpone = (block: Block) => {
    let placed = 0;
    void commit(
      (d) => {
        const n = block.end_min - block.start_min;
        const slot = freeSlot(
          range(d, block.date).filter((x) => x.id !== block.id),
          Math.max(minute(), block.start_min) + 15,
          d.settings.active_end_min,
          n,
        );
        if (slot === null) throw Error("오늘 남은 빈 시간이 부족해요.");
        placed = slot;
        moveBlock(d, block, block.date, slot);
      },
      () => clock(placed) + "로 미뤘어요",
    );
  };
  const title = (row: Block) => (
    <button
      className="focus-title"
      aria-label={row.title + " 상세"}
      onClick={() => open({ kind: "detail", block: row })}
    >
      <span>{row.title}</span>
      <ChevronRight size={18} />
    </button>
  );
  const status = running
    ? b?.paused_at
      ? "휴식 중"
      : "진행 중"
    : b
      ? "현재 일정"
      : next
        ? "다음 일정"
        : "여유 시간";
  const endTime =
    live && b?.end_min !== 1440
      ? recordTime(new Date(live.end).toISOString())
      : b
        ? clock(b.end_min)
        : "";
  const badge = <span className="pill">{status}</span>;
  const upcoming = next && (
    <>
      다음 {clock(next.start_min)} {next.title}
    </>
  );
  const available =
    gap > 0
      ? clock(data.settings.active_end_min) +
        "까지 " +
        duration(gap) +
        " 쓸 수 있어요."
      : "오늘 활동 시간이 끝났어요.";
  return (
    <section className="card focus-card">
      {!compact && (
        <div className="row between">
          {badge}
          <strong className="now-clock">
            <Clock3 size={15} />
            {clock(min)}
          </strong>
        </div>
      )}
      {focus ? (
        <>
          <div className="row between focus-heading">
            {compact && badge}
            {title(focus)}
            {b ? (
              <b className={left < 0 ? "warning" : "left-time"}>
                {duration(Math.abs(left))} {left < 0 ? "초과" : "남음"}
              </b>
            ) : (
              <b className="left-time">{duration(gap)} 후</b>
            )}
          </div>
          {b ? (
            <>
              <p className="focus-info">
                {compact ? (
                  left < 0 ? (
                    "종료 예정 " + endTime
                  ) : (
                    endTime + " 종료"
                  )
                ) : (
                  <>
                    {clock(b.start_min)} – {endTime} 종료 예정
                  </>
                )}
                {live &&
                  " · 실제 " + duration(Math.floor(live.elapsed / 60000))}
                {compact && next && (
                  <span className="compact-next">
                    {" "}
                    · {upcoming}
                    {gap < 0 && " (" + duration(-gap) + " 겹침)"}
                  </span>
                )}
              </p>
              {!compact && (
                <div className="next-line">
                  {next ? (
                    <>
                      {upcoming} ·{" "}
                      {gap > 0
                        ? duration(gap) + " 여유"
                        : gap === 0
                          ? "바로 시작"
                          : duration(-gap) + " 겹침"}
                    </>
                  ) : (
                    "오늘의 마지막 일정"
                  )}
                </div>
              )}
            </>
          ) : (
            <p>
              {!compact && "다음 일정 "}
              {clock(focus.start_min)} – {clock(focus.end_min)}
            </p>
          )}
        </>
      ) : (
        <>
          <h2>오늘 남은 일정이 없어요</h2>
          <p>{available}</p>
        </>
      )}
      {focus && (
        <div className="daily-actions">
          <button
            className={running ? "" : "primary"}
            onClick={() => start(focus)}
          >
            <Play size={15} />
            {running ? "타이머" : b ? "지금 시작" : "미리 시작"}
          </button>
          {b && (
            <button
              className={running ? "primary" : ""}
              onClick={() => complete(b)}
            >
              <Check size={17} />
              완료
            </button>
          )}
          {b && !b.capture?.stopwatch && <Extend block={b} />}
          {!running && (
            <button className="text-btn" onClick={() => postpone(focus)}>
              미루기
            </button>
          )}
        </div>
      )}
    </section>
  );
}
function Ring({
  fraction,
  small = false,
  overtime = false,
}: {
  fraction: number;
  small?: boolean;
  overtime?: boolean;
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 120 120"
      className={
        (small ? "ring-small" : "ring") + " " + (overtime ? "overtime" : "")
      }
    >
      <circle cx="60" cy="60" r="54" className="track" />
      <circle
        cx="60"
        cy="60"
        r="54"
        pathLength="100"
        strokeDasharray={Math.max(1, Math.min(100, fraction * 100)) + " 100"}
        transform="rotate(-90 60 60)"
      />
    </svg>
  );
}
export function Timer({ b, now }: { b?: Block; now: Date }) {
  const { data, change } = usePlanner(),
    router = useRouter(),
    params = useSearchParams(),
    open = useUI((s) => s.open),
    { start, complete } = useFocus(),
    starting = useRef(false);
  const { preferences, ready, update, current } = useTimerPreferences(b);
  const [picker, setPicker] = useState<"break" | "rhythm" | null>(null);
  const [busy, setBusy] = useState(false);
  const changing = useRef(false);
  const session = b ? rhythmTiming(b, now, preferences) : undefined;
  const paused = b?.status === "in_progress" && !!b.paused_at;
  const alertId = "focus-alert-" + b?.id;

  async function beginRest(minutes: number | null) {
    if (minutes !== null && !focusMinutesSchema.safeParse(minutes).success)
      return;
    if (!b || changing.current || !ready) return;
    changing.current = true;
    setBusy(true);
    let pausedAt: string | null = null;
    try {
      const ok = await change((d) => {
        const row = d.schedule_blocks.find((x) => x.id === b.id);
        if (
          !row ||
          row.status !== "in_progress" ||
          row.paused_at ||
          row.actual_start_at !== b.actual_start_at
        )
          return;
        const next = pauseFocus(row, new Date());
        pausedAt = next.paused_at;
        saveBlock(d, next);
      });
      if (ok && pausedAt) {
        await update((value) => ({
          ...value,
          breakStartedAt: pausedAt,
          breakMinutes: minutes,
          breakNotified: false,
        }));
        setPicker(null);
        toast.dismiss(alertId);
      }
    } finally {
      changing.current = false;
      setBusy(false);
    }
  }
  async function resume() {
    if (!b || changing.current || !ready) return;
    changing.current = true;
    setBusy(true);
    let elapsed: number | undefined;
    try {
      const ok = await change((d) => {
        const row = d.schedule_blocks.find((x) => x.id === b.id);
        if (!row || row.status !== "in_progress" || !row.paused_at) return;
        const at = new Date();
        elapsed = timing(row, at).elapsed;
        saveBlock(d, resumeFocus(row, at));
      });
      if (ok && elapsed !== undefined) {
        toast.dismiss(alertId);
        await update((value) => startRhythmSession(value, elapsed!));
      }
    } finally {
      changing.current = false;
      setBusy(false);
    }
  }
  async function chooseRhythm(rhythm: number, breakMinutes: number) {
    if (
      (rhythm !== 0 && !focusMinutesSchema.safeParse(rhythm).success) ||
      !focusMinutesSchema.safeParse(breakMinutes).success
    )
      return;
    if (!b || changing.current || !ready) return;
    changing.current = true;
    setBusy(true);
    const sessionStart = b.paused_ms === 0 ? 0 : preferences.sessionElapsed;
    try {
      const saved = await update((value) => {
        if (
          rhythm === value.rhythm &&
          breakMinutes === value.rhythmBreakMinutes &&
          sessionStart === value.sessionElapsed
        )
          return value;
        toast.dismiss(alertId);
        return startRhythmSession(value, sessionStart, rhythm, breakMinutes);
      });
      if (saved) setPicker(null);
    } finally {
      changing.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    if (
      !ready ||
      !b ||
      b.status !== "in_progress" ||
      !session ||
      isRestWaiting(b, now.getTime())
    )
      return;
    const latest = current.current?.value;
    if (!latest) return;
    let message: string;
    if (
      paused &&
      session.breakRemaining !== null &&
      session.breakRemaining <= 0 &&
      !latest.breakNotified
    ) {
      void update((value) => ({ ...value, breakNotified: true }));
      message = "휴식 시간이 끝났어요. 준비되면 집중을 다시 시작해 주세요.";
      toast(message, { id: alertId, position: "top-center", duration: 10000 });
    } else if (
      !paused &&
      preferences.rhythm &&
      session.focusRemaining <= 0 &&
      !latest.focusNotified
    ) {
      void update((value) => ({ ...value, focusNotified: true }));
      const minutes = preferences.rhythmBreakMinutes;
      message =
        preferences.rhythm + "분 집중 완료! " + minutes + "분 쉬어갈까요?";
      toast(message, {
        id: alertId,
        position: "top-center",
        duration: Infinity,
        action: {
          label: minutes + "분 휴식 시작",
          onClick: () => void beginRest(minutes),
        },
      });
    } else return;
    if (
      typeof Notification !== "undefined" &&
      Notification.permission === "granted"
    ) {
      try {
        new Notification("하루비서", { body: message, tag: alertId });
      } catch {
        /* Toast remains available on unsupported browsers. */
      }
    }
  }, [now, b, ready, preferences, paused]);
  useEffect(
    () => () => {
      toast.dismiss(alertId);
    },
    [
      alertId,
      b?.paused_at,
      preferences.rhythm,
      preferences.rhythmBreakMinutes,
      preferences.sessionElapsed,
    ],
  );
  const back = () => router.push("/today");
  const t = b ? timing(b, now) : undefined,
    waiting =
      !!b &&
      ((b.status === "scheduled" && params.get("wait") === "1") ||
        isRestWaiting(b, now.getTime()));
  const waitUntil =
    b?.status === "scheduled" && waiting
      ? scheduledInstant(b, Number(params.get("until")))
      : (t?.waitUntil ?? 0);
  const waitRemaining = Math.max(0, waitUntil - now.getTime());
  async function startNow(auto: boolean) {
    if (!b || starting.current) return;
    starting.current = true;
    const at = auto ? new Date(waitUntil) : new Date();
    const ok = await change((d) => {
      if (b.date !== today())
        throw Error("오늘 시간표에서 일정을 확인해 주세요.");
      startWaiting(d, b.id, b.date, minute(at), at.toISOString(), true);
    });
    if (ok) router.replace("/timer/" + b.id);
    else starting.current = false;
  }
  async function cancelWait() {
    if (!b) return;
    if (
      isRestWaiting(b, Date.now()) &&
      !(await change((d) => cancelWaiting(d, b.id, Date.now())))
    )
      return;
    back();
  }
  const due = waiting && waitRemaining === 0 && b.date === today(now);
  useEffect(() => {
    starting.current = false;
  }, [b?.id]);
  useEffect(() => {
    if (due) void startNow(true);
  }, [due]);
  if (!b || !t)
    return (
      <section className="timer">
        <button onClick={back}>오늘로 돌아가기</button>
        <h2>이 일정을 찾을 수 없어요</h2>
      </section>
    );
  const rhythmOn =
    !waiting && b.status === "in_progress" && preferences.rhythm > 0;
  const done = b.status === "done";
  const linked = data.weekly_tasks.find(
    (t) => t.id === b.weekly_task_id && t.details && !t.activity_goal,
  );
  const displayAt = (ms: number) =>
    ms === Date.parse(stamp(b.date, 1440))
      ? "24:00"
      : recordTime(new Date(ms).toISOString());
  const startAt = waiting ? waitUntil : t.start;
  const endAt = waiting
    ? Math.min(
        Date.parse(stamp(b.date, 1440)),
        startAt + (b.end_min - b.start_min) * 60000,
      )
    : t.end;
  const faceTime = done
    ? recordedMs(b)
    : paused
      ? (session!.breakRemaining ?? session!.breakElapsed)
      : rhythmOn
        ? session!.focusRemaining
        : waiting
          ? waitRemaining
          : b.capture?.stopwatch
            ? t.elapsed
            : t.wait || t.remaining;
  const over = paused
    ? session!.breakRemaining !== null && faceTime < 0
    : !waiting && faceTime < 0;
  const fraction = done
    ? 1
    : paused
      ? preferences.breakMinutes
        ? 1 - Math.max(0, faceTime) / (preferences.breakMinutes * 60000)
        : 0
      : rhythmOn
        ? 1 - Math.max(0, faceTime) / (preferences.rhythm * 60000)
        : 1 - Math.max(0, t.remaining) / ((b.end_min - b.start_min) * 60000);
  const focusedText =
    "실제 집중 " +
    (done ? recordedDuration(b) : duration(Math.floor(t.elapsed / 60000)));
  const pausedMinutes = Math.floor(t.pausedTotal / 60000);
  const sessionDue = rhythmOn && !paused && session!.focusRemaining <= 0;
  const suggestedBreak = preferences.rhythmBreakMinutes;
  const next = range(data, b.date).find(
      (x) =>
        x.id !== b.id && x.status === "scheduled" && x.start_min >= b.start_min,
    ),
    min = minute(now),
    gap = next ? next.start_min - Math.max(b.end_min, min) : 0;
  return (
    <section className="timer">
      <header className="row between">
        <button onClick={back}>
          <ArrowLeft /> 오늘
        </button>
        <span>{clock(min)}</span>
        <button
          className="timer-zap"
          aria-label="돌발 상황"
          onClick={() => open({ kind: "sudden" })}
        >
          <Zap />
        </button>
      </header>
      <div className="timer-title">
        <span className="pill">
          {done
            ? "완료"
            : waiting
              ? "휴식 중"
              : b.status === "scheduled"
                ? "시작 대기"
                : b.paused_at
                  ? "휴식 중"
                  : over && b.status === "in_progress"
                    ? "초과 진행 중"
                    : "집중 타이머"}
        </span>
        <h1>{b.title}</h1>
        <p>
          {done
            ? "기록 " +
              displayAt(
                Date.parse(b.actual_start_at ?? stamp(b.date, b.start_min)),
              ) +
              " – " +
              displayAt(Date.parse(b.actual_end_at ?? stamp(b.date, b.end_min)))
            : b.capture?.stopwatch
              ? "스톱워치 · " + displayAt(startAt) + " 시작"
              : "예정 " +
                displayAt(startAt) +
                " – " +
                displayAt(endAt) +
                " · " +
                duration(Math.ceil((endAt - startAt) / 60000))}
        </p>
      </div>
      <div className="timer-face">
        <Ring fraction={over ? 1 : fraction} overtime={over} />
        <div>
          <strong>
            {over ? "+" : ""}
            {digits(Math.ceil(Math.abs(faceTime) / 1000))}
          </strong>
          <p>
            {waiting
              ? recordTime(new Date(waitUntil).toISOString()) + " 시작까지 휴식"
              : paused || rhythmOn
                ? (paused && over ? "휴식 종료 · " : "") +
                  focusedText +
                  " · " +
                  displayAt(endAt) +
                  " 종료 예정"
                : focusedText +
                  (pausedMinutes ? " · 휴식 " + duration(pausedMinutes) : "")}
          </p>
        </div>
      </div>
      <div className="timer-controls">
        {linked && b.status === "in_progress" && (
          <button
            className="text-btn"
            disabled={busy}
            onClick={() => complete(b, true)}
          >
            기록 종료하고 할 일도 완료
          </button>
        )}
        <small>
          {done
            ? "완료한 일정이에요"
            : waiting
              ? "휴식이 끝나면 자동으로 시작돼요"
              : "기록 종료를 누르면 종료 시각을 고를 수 있어요"}
        </small>
        {waiting ? (
          <>
            <button className="primary wide" onClick={() => startNow(false)}>
              <Play /> 지금 바로 시작
            </button>
            <button className="secondary wide" onClick={cancelWait}>
              <X /> 대기 취소
            </button>
          </>
        ) : b.status === "done" ? (
          <button onClick={back}>오늘 시간표로 돌아가기</button>
        ) : b.status !== "in_progress" ? (
          <button className="primary wide" onClick={() => start(b)}>
            <Play /> 집중 시작
          </button>
        ) : paused ? (
          <>
            <button
              className="primary wide"
              disabled={busy || !ready}
              onClick={resume}
            >
              <Play /> 집중 다시 시작
            </button>
            <button
              className="secondary wide"
              disabled={busy}
              onClick={() => complete(b)}
            >
              <Check /> 기록 종료
            </button>
          </>
        ) : (
          <>
            <button
              className="primary wide"
              disabled={busy || !!t.wait}
              onClick={() => complete(b)}
            >
              <Check /> 기록 종료
            </button>
            <div className="segments">
              <button
                disabled={busy || !ready || !!t.wait}
                onClick={() =>
                  sessionDue && suggestedBreak
                    ? void beginRest(suggestedBreak)
                    : setPicker("break")
                }
              >
                <Coffee />{" "}
                {sessionDue ? suggestedBreak + "분 휴식 시작" : "잠시 쉬기"}
              </button>
              {!b.capture?.stopwatch && <Extend block={b} />}
              <button disabled={!ready} onClick={() => setPicker("rhythm")}>
                <Waves />{" "}
                {preferences.rhythm
                  ? preferences.rhythm + "분 · " + suggestedBreak + "분"
                  : "집중 리듬"}
              </button>
            </div>
          </>
        )}
      </div>
      <div className="card impact">
        <Clock3 />
        {next
          ? gap < 0
            ? "다음 · " +
              next.title +
              " 예정 " +
              clock(next.start_min) +
              " · 지금 시각으로 종료하면 밀려요"
            : "다음 · " + clock(next.start_min) + " " + next.title
          : "오늘의 마지막 일정"}
        {next && gap >= 0 && <span>여유 {gap}분</span>}
      </div>
      {picker === "break" && (
        <BreakPicker
          close={() => setPicker(null)}
          start={beginRest}
          busy={busy}
        />
      )}
      {picker === "rhythm" && (
        <RhythmPicker
          preferences={preferences}
          close={() => setPicker(null)}
          apply={chooseRhythm}
          busy={busy}
        />
      )}
    </section>
  );
}
export function Transition({
  m,
  now,
}: {
  m: Extract<Modal, { kind: "complete" }>;
  now: Date;
}) {
  const { change } = usePlanner(),
    open = useUI((s) => s.open),
    router = useRouter(),
    [rest, setRest] = useState<number | null>(null),
    [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false),
    next = m.next,
    delay = rest ?? Math.max(0, (next?.start_min ?? minute(now)) - minute(now)),
    diff = Math.trunc(
      (Date.parse(m.block.actual_end_at!) - timing(m.original, now).end) /
        60000,
    );
  if (editing)
    return (
      <RecordEditor
        block={m.block}
        close={() => setEditing(false)}
        saved={(block) => {
          open({ ...m, block });
          setEditing(false);
        }}
      />
    );
  const back = () => {
    open(null);
    router.push("/today");
  };
  async function follow(wait: number | null) {
    if (!next || busy) return;
    setBusy(true);
    const at = new Date();
    let query = "";
    if (
      await change((d) => {
        const row = range(d, next.date).find((b) => b.id === next.id);
        if (
          !row ||
          row.status !== "scheduled" ||
          row.start_min !== next.start_min ||
          row.end_min !== next.end_min
        )
          throw Error("다음 일정이 바뀌었어요. 오늘 시간표를 확인해 주세요.");
        const deadline = waitDeadline(next, at, wait);
        if (deadline > at.getTime()) {
          planRestWait(d, next.id, next.date, minute(new Date(deadline)));
          query = "?wait=1&until=" + deadline;
        } else
          startWaiting(
            d,
            next.id,
            next.date,
            minute(at),
            at.toISOString(),
            true,
          );
      })
    ) {
      // Planner closes this dialog when the next timer route is active.
      // Keep it open until then so the waiting screen owns its start reminder.
      router.push("/timer/" + next.id + query);
    } else setBusy(false);
  }
  return (
    <ModalBox
      title={m.block.title + " 완료!"}
      close={back}
      className="transition"
    >
      <div className="success">
        <Check />{" "}
        {diff === 0
          ? "예정대로 완료"
          : Math.abs(diff) + "분 " + (diff < 0 ? "일찍 완료" : "더 진행")}
      </div>
      <div className="row between record-summary">
        <div>
          <p>
            {recordTime(m.block.actual_start_at!)} –{" "}
            {recordTime(m.block.actual_end_at!)}
          </p>
          <b>작업 기록 {recordedDuration(m.block)}</b>
          {m.block.paused_ms >= 60000 &&
            " · 휴식 " + duration(Math.floor(m.block.paused_ms / 60000))}
        </div>
        <button className="text-btn" onClick={() => setEditing(true)}>
          기록 수정
        </button>
      </div>
      <CheckHistory block={m.block} />
      {next && (
        <>
          <div className="next-card">
            <small>다음 일정</small>
            <div className="row between">
              <b>{next.title}</b>
              <small>
                {duration(next.end_min - next.start_min)} · 예정{" "}
                {clock(next.start_min)}
              </small>
            </div>
          </div>
          <b>잠시 쉬고 시작할까요?</b>
          <div className="rest-chips">
            {[5, 10, 15, null].map((v) => (
              <button
                key={String(v)}
                aria-pressed={v === rest}
                disabled={
                  v !== null &&
                  minute(now) + v + (next.end_min - next.start_min) > 1440
                }
                className={v === rest ? "selected" : ""}
                onClick={() => setRest(v)}
              >
                {v ? v + "분" : "원래 시각 (" + clock(next.start_min) + ")"}
              </button>
            ))}
          </div>
          {delay > 0 && (
            <button
              className="primary"
              disabled={busy}
              onClick={() => follow(rest)}
            >
              <Coffee />
              {rest === null
                ? clock(next.start_min) + "에 시작"
                : rest + "분 쉬고 " + clock(minute(now) + rest) + " 시작"}
            </button>
          )}
          <button
            className={delay > 0 ? "secondary" : "primary"}
            disabled={busy}
            onClick={() => follow(0)}
          >
            <Play />
            바로 이어서 시작
          </button>
        </>
      )}
      {m.shifted.length > 0 && (
        <small>
          {m.shifted
            .map(({ after }) => after.title + " " + clock(after.start_min))
            .join(" · ")}{" "}
          시작으로 조정했어요.
        </small>
      )}
      {m.shifted.length > 0 && (
        <button
          className="text-btn"
          onClick={async () => {
            if (
              await change((d) => {
                for (const { before, after } of m.shifted) {
                  const row = d.schedule_blocks.find((b) => b.id === after.id);
                  if (
                    row?.status === "scheduled" &&
                    row.start_min === after.start_min &&
                    row.end_min === after.end_min
                  )
                    saveBlock(d, {
                      ...row,
                      start_min: before.start_min,
                      end_min: before.end_min,
                    });
                }
              })
            )
              back();
          }}
        >
          밀린 일정의 원래 시각 유지
        </button>
      )}
      <button className="text-btn" onClick={back}>
        오늘 시간표로 돌아가기
      </button>
    </ModalBox>
  );
}
