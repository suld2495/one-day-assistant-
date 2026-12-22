"use client";
import { taskDragProps } from "@/lib/grid-gesture";
import { Workspace, WorkspaceNav, ComposeSheet } from "./Workspace";
import { ProgressCheck, CheckHistory } from "./ProgressCheck";
import { plannerRoutes } from "@/lib/planner-routes";
import {
  createContext,
  useContext,
  type ReactNode,
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
} from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import {
  Zap,
  GripVertical,
  Plus,
  ChevronLeft,
  ChevronRight,
  Timer as TimerIcon,
  CheckCircle2,
  RotateCcw,
  Repeat2,
  PencilLine,
  Trash2,
} from "lucide-react";
import { usePlanner } from "./Provider";
import { TimetableGrid } from "./Grid";
import { AddSchedule, TemplateEditor } from "./Editors";
import { Settings, Manage, Hours } from "./Settings";
import { ModalBox } from "./ui/forms";
import { ScheduleFields } from "./ScheduleForm";
import { ScheduledStart } from "./ScheduledStart";
import { EntryDetail } from "./EntryDetail";
import { useStartEntry } from "./useStartEntry";
import { blank, repeatText } from "@/lib/occurrences";
import { scheduleTime } from "@/lib/schedule-time";
import { range, saveBlock, activeGoals } from "@/lib/calendar";
import {
  startFocus,
  recordedDuration,
  editFocusBlock,
  markBlockDone,
  unmarkBlockDone,
} from "@/lib/focus";
import { daySlot, todoLayout } from "@/lib/day-layout";
import { useUI } from "@/lib/ui";
import {
  clock,
  minute,
  today,
  monday,
  plus,
  label,
  duration,
} from "@/lib/time";
import { type Block, type Data, type Task } from "@/lib/model";
import {
  CompleteEndPicker,
  PastTimer,
  Timer,
  Transition,
  timing,
  digits,
  useFocus,
} from "./Focus";
import { RecordEditor } from "./RecordEditor";
import { Sudden } from "./Sudden";
import { TaskEditor } from "./Tasks";
import { Evening } from "./Evening";

import { weeklyProgress, suggestPlacement } from "@/lib/goals";
import { Goals, GoalEditor, GoalSelect, usePlaceToday } from "./Goals";
import { useScheduleChange } from "./useScheduleChange";

import { KeyEditor, ServiceSettings, ServiceWorker } from "./Services";
import { usePushDevice, PushSettings, ScheduleReminders } from "./Reminders";
export function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const t = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}
function miniBarStatus(block: Block, now: Date) {
  if (block.paused_at) return "휴식 중";
  if (block.capture?.stopwatch)
    return digits(Math.floor(timing(block, now).elapsed / 1000));
  const { remaining, seconds } = timing(block, now);
  return (remaining < 0 ? "+" : "") + digits(seconds);
}
function Detail({ b, now }: { b: Block; now: Date }) {
  const { data } = usePlanner(),
    commit = useScheduleChange(),
    open = useUI((x) => x.open),
    close = () => open(null),
    [title, setTitle] = useState(b.title),
    [tag, setTag] = useState(b.capture?.tag ?? ""),
    [notes, setNotes] = useState(b.capture?.notes ?? ""),
    [more, setMore] = useState(""),
    [child, setChild] = useState<Task | null>(null),
    [time, setTime] = useState<number | null>(b.start_min),
    [selectedDate, setSelectedDate] = useState(b.date),
    [durationMin, setDurationMin] = useState(b.end_min - b.start_min),
    [goalId, setGoalId] = useState(b.weekly_task_id ?? "");
  const { start, complete } = useFocus();
  const startEntry = useStartEntry();
  const startMin = time ?? b.start_min;
  const task =
    b.status === "scheduled" && b.capture?.occurrence
      ? data.weekly_tasks.find(
          (t) => t.id === b.weekly_task_id && t.details && !t.activity_goal,
        )
      : undefined;
  const rule = data.recurring_rules.find((r) => r.id === b.recurring_rule_id);
  const done = b.status === "done",
    running = b.status === "in_progress",
    day = today(now);
  const end = startMin + durationMin,
    past = selectedDate < day || (selectedDate === day && end <= minute(now));
  const current =
    running ||
    (b.date === day && b.start_min <= minute(now) && minute(now) < b.end_min);
  const canLink =
    b.block_type === "task" &&
    (!b.weekly_task_id ||
      data.weekly_tasks.find((t) => t.id === b.weekly_task_id)?.activity_goal);
  const link =
    canLink && activeGoals(data, selectedDate).some((t) => t.id === goalId)
      ? goalId
      : canLink
        ? ""
        : b.weekly_task_id;
  const dirty =
    title.trim() !== b.title ||
    tag !== (b.capture?.tag ?? "") ||
    notes !== (b.capture?.notes ?? "") ||
    time === null ||
    startMin !== b.start_min ||
    selectedDate !== b.date ||
    end !== b.end_min ||
    (link || null) !== b.weekly_task_id;
  const invalid =
    !title.trim() ||
    time === null ||
    !!scheduleTime(time, durationMin).error ||
    durationMin < 1 ||
    end > 1440 ||
    (done && !past && dirty) ||
    (running &&
      (selectedDate !== b.date ||
        (selectedDate === day && startMin > minute(now))));
  function edit(d: Data) {
    const moved = editFocusBlock(d, b, selectedDate, startMin, durationMin);
    if (canLink) moved.weekly_task_id = link || null;
    moved.title = title.trim();
    if (tag !== (b.capture?.tag ?? "") || notes !== (b.capture?.notes ?? ""))
      moved.capture = { ...moved.capture, tag, notes };
    saveBlock(d, moved);
    return moved;
  }
  async function save(asDone = false) {
    if (
      await commit(
        (d) => {
          const row = dirty ? edit(d) : b;
          if (asDone) markBlockDone(d, row, new Date());
        },
        asDone ? "완료로 기록했어요" : "일정을 수정했어요",
      )
    )
      close();
  }
  const exclude = !dirty && (
    <button
      className="detail-exclude"
      aria-label="시간표에서 제외"
      onClick={async () => {
        if (
          await commit((d) => {
            if (done) unmarkBlockDone(d, b);
            saveBlock(d, {
              ...b,
              status: "excluded",
              actual_start_at: null,
              actual_end_at: null,
              paused_at: null,
              paused_ms: 0,
            });
          }, "이 일정만 시간표에서 제외했어요")
        )
          close();
      }}
    >
      <Trash2 aria-hidden />
      {task ? "시간표에서 제외" : "제외"}
    </button>
  );
  const actions = (
    <div className="sf-block-actions">
      <CheckHistory block={b} />
      {(!dirty || (past && !running && !done)) && (
        <div className="detail-actions">
          {!dirty && !done && (b.date === day || running) && (
            <button onClick={() => start(b)}>
              <TimerIcon aria-hidden />
              {running ? "타이머 열기" : "지금 시작"}
            </button>
          )}
          {done && !dirty && (
            <button onClick={() => open({ kind: "record", block: b })}>
              <PencilLine aria-hidden />
              기록 수정
            </button>
          )}
          {done ? (
            !dirty && (
              <button
                onClick={async () => {
                  if (
                    await commit(
                      (d) => unmarkBlockDone(d, b),
                      "완료를 취소했어요",
                    )
                  )
                    close();
                }}
              >
                <RotateCcw aria-hidden />
                완료 취소
              </button>
            )
          ) : current && !dirty ? (
            <button onClick={() => complete(b)}>
              <CheckCircle2 aria-hidden />
              완료
            </button>
          ) : (
            past &&
            !running && (
              <button disabled={invalid} onClick={() => save(true)}>
                <CheckCircle2 aria-hidden />
                {dirty ? "수정 후 완료" : "예정대로 완료"}
              </button>
            )
          )}
          {exclude}
        </div>
      )}
    </div>
  );
  if (task) {
    const item = child ?? task;
    const date = child
      ? (item.details?.planned ?? day)
      : b.capture!.occurrence!;
    return (
      <EntryDetail
        now={now}
        key={item.id + date}
        item={item}
        date={date}
        close={close}
        block={child ? undefined : b}
        actions={
          child ? undefined : (
            <>
              <CheckHistory block={b} />
              {!item.details?.repeat && exclude}
            </>
          )
        }
        onComplete={
          child
            ? undefined
            : current
              ? async () => {
                  await complete(b);
                }
              : past
                ? () => save(true)
                : undefined
        }
        completeLabel={current ? "완료" : "예정대로 완료"}
        onStart={child ? undefined : b.date === day ? () => start(b) : null}
        navigate={(item) => setChild(item.id === task.id ? null : item)}
        start={(t) => startEntry(t, undefined, date)}
      />
    );
  }
  const conflict =
    time !== null && durationMin > 0
      ? range(data, selectedDate).find(
          (row) => row.id !== b.id && row.start_min < end && row.end_min > time,
        )
      : undefined;
  return (
    <ModalBox
      className="hf-sheet"
      title="일정 수정"
      close={close}
      focusContainerOnOpen
    >
      <div className="schedule-form">
        <div className="sf-content">
          <div className="sf-title">
            <input
              aria-label="일정 제목"
              placeholder="일정 제목"
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && !invalid)
                  void save();
              }}
            />
          </div>
          <ScheduleFields
            schedule
            info={{ ...blank(), planned: selectedDate, at: time, tag, notes }}
            minutes={durationMin}
            more={more}
            toggle={(name) => setMore((m) => (m === name ? "" : name))}
            setMinutes={setDurationMin}
            conflict={conflict?.title}
            patch={(fields) => {
              if (fields.planned) setSelectedDate(fields.planned);
              if (fields.at !== undefined) setTime(fields.at);
              if (fields.tag !== undefined) setTag(fields.tag);
              if (fields.notes !== undefined) setNotes(fields.notes);
            }}
            block={{
              repeat: rule && (
                <div className="sf-option">
                  <div className="sf-line">
                    <Repeat2 size={17} />
                    <b>반복</b>
                    <span>
                      {repeatText([...rule.days_of_week].sort().join(""))} ·
                      이번만 수정
                    </span>
                  </div>
                </div>
              ),
            }}
          />
          <div className="sf-block-meta">
            {canLink && (
              <GoalSelect
                date={selectedDate}
                value={link ?? ""}
                set={setGoalId}
              />
            )}
            {done && (
              <small>
                {!past && dirty
                  ? "완료한 일정은 현재 시각까지만 기록할 수 있어요."
                  : "실제 " +
                    recordedDuration(b) +
                    " · 휴식 " +
                    duration(Math.floor(b.paused_ms / 60000))}
              </small>
            )}

            {running && invalid && (
              <small>
                진행 중인 일정은 같은 날짜에서 현재 시각 이전에 시작해야 해요.
              </small>
            )}
          </div>
          {actions}
        </div>
        {b.status === "scheduled" && (
          <ScheduledStart
            date={selectedDate}
            at={time}
            now={now}
            dirty={dirty}
            disabled={invalid}
            begin={(d, clickTime) =>
              startFocus(d, dirty ? edit(d) : b, clickTime, false)
            }
            close={close}
          />
        )}
        <footer className="sf-footer">
          <button onClick={close}>취소</button>
          <button
            className="primary"
            disabled={invalid}
            onClick={() => (dirty ? save() : close())}
          >
            변경 저장
          </button>
        </footer>
      </div>
    </ModalBox>
  );
}

function useShellState() {
  const { data } = usePlanner();
  const push = usePushDevice();
  const now = useClock();
  const day = today(now);
  const [mobile, setMobile] = useState(false);
  useLayoutEffect(() => {
    const mq = matchMedia("(max-width: 767px)");
    const update = () => setMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  const todayLayout = useMemo(() => todoLayout(data, day), [data, day]);
  const active = data.schedule_blocks.find((b) => b.status === "in_progress");
  return { push, now, day, mobile, todayLayout, active };
}

const ShellContext = createContext<ReturnType<typeof useShellState> | null>(
  null,
);

export function PlannerShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const state = useShellState();
  const { push, now, active, todayLayout } = state;
  const timer = path.startsWith("/timer/");
  const timerId = path.split("/")[2];
  return (
    <ShellContext.Provider value={state}>
      <ServiceWorker />
      {active && <ProgressCheck key={active.id} block={active} now={now} />}
      <ScheduleReminders
        now={now}
        device={push.device}
        timerId={timer ? timerId : undefined}
      />
      {plannerRoutes.includes(path.slice(1)) && (
        <WorkspaceNav todoCount={todayLayout.count} />
      )}
      {children}
    </ShellContext.Provider>
  );
}

function usePlannerShell() {
  const state = useContext(ShellContext);
  if (!state) throw Error("PlannerShell not ready");
  return state;
}

export function Planner() {
  const { push, now, day, mobile, todayLayout, active } = usePlannerShell();
  const path = usePathname(),
    { data } = usePlanner(),
    { modal, open } = useUI(),
    [anchor, setAnchor] = useState(day),
    [sevenDays, setSevenDays] = useState(false),
    [showPool, setShowPool] = useState(false),
    [showGoals, setShowGoals] = useState(false);
  useEffect(() => {
    const last = useUI.getState().modal;
    if (!(last?.kind === "complete" && path === "/timer/" + last.block.id))
      open(null);
    if (path === "/week") {
      const date = new URLSearchParams(location.search).get("date");
      if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) setAnchor(date);
    }
    if (
      path === "/today" &&
      new URLSearchParams(location.search).get("modal") === "evening"
    )
      open({ kind: "evening" });
  }, [path, open]);
  const week = path === "/week",
    settings = path.startsWith("/settings"),
    manage = settings && path !== "/settings",
    timer = path.startsWith("/timer/");
  const { rows } = todayLayout;
  const weekStart = monday(anchor),
    short = mobile && !sevenDays,
    count = short ? 1 : 7,
    first = short ? anchor : weekStart,
    dates = Array.from({ length: count }, (_, i) => plus(first, i));
  const add = () => {
    const start =
      anchor === day
        ? Math.ceil(minute(now) / 15) * 15
        : data.settings.active_start_min;
    open({
      kind: "compose",
      date: anchor,
      ...daySlot(
        start,
        range(data, anchor).find((b) => b.start_min > start)?.start_min,
      ),
    });
  };
  const place = usePlaceToday();
  const pool =
    week && weekStart >= monday(day)
      ? weeklyProgress(data, weekStart, now).filter(
          (t) => t.status === "open" && t.needed > 0 && !t.details?.repeat,
        )
      : [];
  const weekMove = (dir: number) =>
    setAnchor(short && !showGoals ? plus(first, dir) : plus(anchor, dir * 7));
  const mobileActions = (
    <button
      className="mobile-only icon"
      aria-label="돌발 상황"
      onClick={() => open({ kind: "sudden" })}
    >
      <Zap size={19} />
    </button>
  );
  const previous = active && active.date < day ? active : undefined;
  const timerId = path.split("/")[2];
  const timerBlock =
    data.schedule_blocks.find((b) => b.id === timerId) ||
    rows.find((b) => b.id === timerId);
  return (
    <>
      <main
        className={
          timer
            ? "timer-page"
            : week
              ? "workspace week-page"
              : settings
                ? "workspace"
                : "workspace hf-page"
        }
      >
        {timer ? (
          previous && timerId === previous.id ? (
            <PastTimer block={previous} page />
          ) : (
            <Timer b={timerBlock} now={now} />
          )
        ) : settings ? (
          manage ? (
            <Manage recurring={path.endsWith("/recurring")} />
          ) : (
            <Settings
              extras={<ServiceSettings />}
              notify={<PushSettings {...push} />}
            />
          )
        ) : week ? (
          <>
            <header className="week-header">
              <div className="row">
                <button
                  className="icon"
                  aria-label="이전 기간"
                  onClick={() => weekMove(-1)}
                >
                  <ChevronLeft />
                </button>
                <button
                  className="icon"
                  aria-label="다음 기간"
                  onClick={() => weekMove(1)}
                >
                  <ChevronRight />
                </button>
                <h1 className="week-range">
                  <span className="sr-only">주간 </span>
                  {label(
                    showGoals ? weekStart : first,
                    mobile ? "M/d" : "M월 d일",
                  )}
                  {(showGoals || !short) &&
                    " – " +
                      label(
                        showGoals ? plus(weekStart, 6) : dates[count - 1],
                        mobile ? "M/d" : "M월 d일",
                      )}
                </h1>
                <button onClick={() => setAnchor(day)}>오늘</button>
              </div>
              {mobileActions}
              <div className="week-actions desktop-only">
                <button className="primary" onClick={add}>
                  <Plus /> 일정 추가
                </button>
              </div>
            </header>
            {short && !showGoals && (
              <div className="hf-strip">
                {Array.from({ length: 7 }, (_, i) => plus(weekStart, i)).map(
                  (d) => (
                    <button
                      key={d}
                      aria-pressed={d === anchor}
                      onClick={() => setAnchor(d)}
                    >
                      {label(d, "EEE")}
                      <b>{label(d, "d")}</b>
                    </button>
                  ),
                )}
              </div>
            )}
            {data.weekly_tasks
              .filter(
                (t) =>
                  t.details?.planned &&
                  t.details.at != null &&
                  !t.estimated_min &&
                  dates.includes(t.details.planned) &&
                  !t.details.trashed &&
                  t.status === "open",
              )
              .map((t) => (
                <Link key={t.id} href="/upcoming">
                  {label(t.details!.planned!, "M/d")} {clock(t.details!.at!)}{" "}
                  {t.title}　
                </Link>
              ))}
            <div className="row between week-toolbar">
              <div className="segments week-mode">
                <button
                  aria-pressed={!showGoals}
                  className={!showGoals ? "primary" : ""}
                  onClick={() => setShowGoals(false)}
                >
                  시간표
                </button>
                <button
                  aria-pressed={showGoals}
                  className={showGoals ? "primary" : ""}
                  onClick={() => setShowGoals(true)}
                >
                  시간 목표
                </button>
              </div>
              {!showGoals && (
                <div className="segments mobile-only">
                  {[1, 7].map((n) => (
                    <button
                      aria-pressed={n === count}
                      className={n === count ? "primary" : ""}
                      key={n}
                      onClick={() => setSevenDays(n === 7)}
                    >
                      {n}일
                    </button>
                  ))}
                </div>
              )}
              {!showGoals && weekStart >= monday(day) && (
                <button
                  className="pool-toggle"
                  aria-expanded={showPool}
                  onClick={() => setShowPool(!showPool)}
                >
                  추가 배치 ({pool.length})
                </button>
              )}
            </div>
            {showGoals ? (
              <Goals now={now} date={weekStart} />
            ) : (
              <div className="week-body">
                {showPool && weekStart >= monday(day) && (
                  <aside className="card pool" aria-label="추가 배치">
                    <div className="row between">
                      <b>추가 배치</b>
                      <button
                        className="text-btn"
                        onClick={() => setShowPool(false)}
                      >
                        접기
                      </button>
                    </div>
                    {!pool.length ? (
                      <small>더 배치할 시간이 없어요.</small>
                    ) : (
                      <small>
                        {mobile
                          ? "누르면 추천 시간에 배치돼요."
                          : "누르면 추천 시간에, 끌어 놓으면 원하는 시간에 배치돼요."}
                      </small>
                    )}
                    {pool.map((t) => {
                      const slot = suggestPlacement(
                        data,
                        t,
                        now,
                        true,
                        weekStart,
                      );
                      return (
                        <button
                          key={t.id}
                          className="pool-item"
                          {...taskDragProps(t, !mobile)}
                          aria-disabled={!slot}
                          onClick={async () => {
                            if (slot && (await place(t.id, slot))) {
                              setAnchor(slot.date);
                              if (mobile) setShowPool(false);
                            }
                          }}
                        >
                          {!mobile && (
                            <span className="hf-grip" aria-hidden="true">
                              <GripVertical size={17} />
                            </span>
                          )}
                          <span className="row between">
                            <b>{t.title}</b>
                            <small>{duration(t.needed)} 필요</small>
                          </span>
                          <span>
                            {slot
                              ? (slot.date === day
                                  ? "오늘"
                                  : label(slot.date, "M/d (EEE)")) +
                                " " +
                                clock(slot.start) +
                                " · " +
                                duration(slot.minutes) +
                                " 넣기"
                              : "맞는 빈 시간이 없어요"}
                          </span>
                        </button>
                      );
                    })}
                  </aside>
                )}
                <TimetableGrid
                  mobile={mobile}
                  dates={dates}
                  now={now}
                  selectedDate={anchor}
                  swipe={short ? weekMove : undefined}
                />
              </div>
            )}
          </>
        ) : (
          <Workspace
            key={path}
            now={now}
            mobile={mobile}
            todayLayout={todayLayout}
          />
        )}
        {week && mobile && (
          <button className="hf-plus" aria-label="일정 추가" onClick={add}>
            <Plus />
          </button>
        )}
        {modal?.kind === "compose" && (
          <ComposeSheet
            date={modal.date}
            at={modal.start}
            minutes={modal.length}
            close={() => open(null)}
          />
        )}
      </main>
      {modal?.kind === "goal" && <GoalEditor item={modal.item} />}
      {modal?.kind === "key" && <KeyEditor />}{" "}
      {modal?.kind === "sudden" && <Sudden mobile={mobile} />}{" "}
      {modal?.kind === "task" && <TaskEditor />}{" "}
      {modal?.kind === "evening" && <Evening now={now} />}{" "}
      {modal?.kind === "add" && <AddSchedule m={modal} now={now} />}{" "}
      {modal && (modal.kind === "favorite" || modal.kind === "rule") && (
        <TemplateEditor m={modal} />
      )}{" "}
      {modal?.kind === "record" && (
        <RecordEditor block={modal.block} close={() => open(null)} />
      )}
      {modal?.kind === "complete" && <Transition m={modal} now={now} />}{" "}
      {modal?.kind === "completeEnd" && (
        <CompleteEndPicker
          block={modal.block}
          finishTask={modal.finishTask}
          now={now}
        />
      )}
      {active && !timer && (
        <Link
          className={settings ? "mini-bar mini-bar-wide" : "mini-bar"}
          data-running={previous || active.paused_at ? undefined : ""}
          href={"/timer/" + active.id}
        >
          <span className="mini-bar-dot" aria-hidden="true" />
          <span className="mini-title">{active.title}</span> ·{" "}
          {previous
            ? label(active.date, "M/d") + " 종료 시각 확인"
            : miniBarStatus(active, now)}{" "}
          ›
        </Link>
      )}{" "}
      {modal?.kind === "hours" && <Hours />}
      {modal?.kind === "pastTimer" && <PastTimer {...modal} />}
      {modal?.kind === "detail" &&
        (previous && modal.block.id === previous.id ? (
          <PastTimer block={previous} />
        ) : (
          <Detail key={"detail-" + modal.block.id} b={modal.block} now={now} />
        ))}
    </>
  );
}
