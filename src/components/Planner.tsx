"use client";
import { useState, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import {
  Sun,
  Sparkles,
  X,
  LocateFixed,
  CalendarDays,
  SquareCheck,
  Settings as Gear,
  Zap,
  Plus,
  ChevronLeft,
  ChevronRight,
  Moon,
  List,
  CalendarRange,
  CalendarCheck2,
  Timer as TimerIcon,
  CheckCircle2,
  RotateCcw,
  PencilLine,
  Trash2,
} from "lucide-react";
import { usePlanner } from "./Provider";
import { TimetableGrid } from "./Grid";
import { AddSchedule, TemplateEditor } from "./Editors";
import { Settings, Manage, Hours } from "./Settings";
import { ModalBox, TimeChip, Length, DateChip, Actions } from "./ui/forms";
import { range, saveBlock, activeGoals } from "@/lib/calendar";
import {
  recordedDuration,
  editFocusBlock,
  markBlockDone,
  unmarkBlockDone,
} from "@/lib/focus";
import { useUI } from "@/lib/ui";
import {
  clock,
  minute,
  today,
  monday,
  shiftThreeDayView,
  plus,
  label,
  duration,
} from "@/lib/time";
import { type Block, type Data } from "@/lib/model";
import {
  FocusCard,
  PastTimer,
  Timer,
  Transition,
  timing,
  digits,
  useFocus,
} from "./Focus";
import { RecordEditor } from "./RecordEditor";
import { Sudden } from "./Sudden";
import { Tasks, TaskEditor } from "./Tasks";
import { Evening } from "./Evening";
import { dayState, reviewable, dayTotals } from "@/lib/day";
import { weeklyProgress, suggestPlacement } from "@/lib/goals";
import { Goals, GoalEditor, GoalSelect, usePlaceToday } from "./Goals";
import { useScheduleChange } from "./useScheduleChange";
import { Quick } from "./Quick";
import { KeyEditor, ServiceSettings, ServiceWorker } from "./Services";
import { usePushDevice, PushSettings, ScheduleReminders } from "./Reminders";
const tabs = [
  { path: "/today", title: "오늘", icon: Sun },
  { path: "/week", title: "주간", icon: CalendarDays },
  { path: "/tasks", title: "할 일", icon: SquareCheck },
  { path: "/settings", title: "설정", icon: Gear },
];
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
  const { remaining, seconds } = timing(block, now);
  return (remaining < 0 ? "+" : "") + digits(seconds);
}
function Detail({ b, now }: { b: Block; now: Date }) {
  const { data } = usePlanner(),
    commit = useScheduleChange(),
    open = useUI((x) => x.open),
    close = () => open(null),
    [startMin, setStartMin] = useState(b.start_min),
    [selectedDate, setSelectedDate] = useState(b.date),
    [durationMin, setDurationMin] = useState(b.end_min - b.start_min),
    [goalId, setGoalId] = useState(b.weekly_task_id ?? "");
  const { start, complete } = useFocus();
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
    startMin !== b.start_min ||
    selectedDate !== b.date ||
    end !== b.end_min ||
    (link || null) !== b.weekly_task_id;
  const invalid =
    !Number.isInteger(durationMin) ||
    durationMin < 1 ||
    end > 1440 ||
    (done && !past && dirty) ||
    (running &&
      (selectedDate !== b.date ||
        (selectedDate === day && startMin > minute(now))));
  function edit(d: Data) {
    const moved = editFocusBlock(d, b, selectedDate, startMin, durationMin);
    if (canLink) {
      moved.weekly_task_id = link || null;
      saveBlock(d, moved);
    }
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
  return (
    <ModalBox title={b.title} close={close} focusContainerOnOpen>
      <div className="row date-chips">
        <DateChip value={selectedDate} set={setSelectedDate} />
        <TimeChip value={startMin} set={setStartMin} />
        <small>{end <= 1440 ? "→ " + clock(end) : "자정을 넘어요"}</small>
      </div>
      <Length n={durationMin} set={setDurationMin} />
      {canLink && (
        <GoalSelect date={selectedDate} value={link ?? ""} set={setGoalId} />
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
      {!dirty && !done && current && !running && minute(now) > b.start_min && (
        <button className="text-btn" onClick={() => start(b, false)}>
          {clock(b.start_min)}부터 하고 있었어요
        </button>
      )}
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
              지금 완료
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
          {!dirty && (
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
              제외
            </button>
          )}
        </div>
      )}
      {dirty && (
        <footer className="detail-footer">
          <Actions
            close={close}
            save={() => save()}
            disabled={invalid}
            label="변경 저장"
          />
        </footer>
      )}
    </ModalBox>
  );
}

function Agenda({ rows, now }: { rows: Block[]; now: Date }) {
  const open = useUI((s) => s.open),
    commit = useScheduleChange();
  return (
    <div className="agenda">
      {rows.map((b) => {
        const done = b.status === "done",
          rest = b.block_type === "rest",
          past = b.end_min <= minute(now) && b.status === "scheduled",
          active = b.status === "in_progress";
        return (
          <div key={b.id} className={"agenda-row " + b.color}>
            <button
              className="agenda-open"
              onClick={() => open({ kind: "detail", block: b })}
            >
              <time>
                {clock(b.start_min)}
                <small>{clock(b.end_min)}</small>
              </time>
              <span>
                <b>{b.title}</b>
                <small>
                  {done
                    ? "완료 · 실제 " + recordedDuration(b)
                    : active
                      ? "진행 중"
                      : rest
                        ? "휴식"
                        : past
                          ? "기록 확인"
                          : b.start_min <= minute(now)
                            ? "현재 일정"
                            : "예정"}
                </small>
              </span>
            </button>
            {past && !rest && (
              <button
                className="record"
                aria-label={b.title + " 예정대로 완료"}
                onClick={() =>
                  commit((d) => markBlockDone(d, b), "예정대로 완료했어요")
                }
              >
                <CheckCircle2 size={16} />
                예정대로 완료
              </button>
            )}
          </div>
        );
      })}
      {!rows.length && <p>오늘 등록한 일정이 없어요.</p>}
    </div>
  );
}

export function Planner() {
  const quickToggle = useRef<HTMLButtonElement>(null);
  const closeQuick = () => {
    setQuickOpen(false);
    quickToggle.current?.focus({ preventScroll: true });
  };
  const push = usePushDevice();
  const path = usePathname(),
    { data } = usePlanner(),
    { modal, open } = useUI(),
    now = useClock(),
    day = today(now),
    min = minute(now),
    [anchor, setAnchor] = useState(day),
    [sevenDays, setSevenDays] = useState(false),
    [mobile, setMobile] = useState(false),
    [showPool, setShowPool] = useState(false),
    [quickOpen, setQuickOpen] = useState(false),
    [jumpToNow, setJumpToNow] = useState(0),
    [view, setView] = useState<"list" | "grid" | null>(null),
    [showGoals, setShowGoals] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(max-width: 767px)");
    const update = () => setMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    setQuickOpen(false);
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
    tasks = path === "/tasks",
    settings = path.startsWith("/settings"),
    manage = settings && path !== "/settings",
    timer = path.startsWith("/timer/");
  const rows = range(data, day),
    totals = dayTotals(rows, now),
    pending = reviewable(rows).filter((b) => b.end_min <= min),
    { current, next } = dayState(rows, min),
    list = view ? view === "list" : !current && !next && rows.length > 0;
  const weekStart = monday(anchor),
    short = mobile && !sevenDays,
    count = short ? 3 : 7,
    first = short
      ? anchor > plus(weekStart, 4)
        ? plus(weekStart, 4)
        : anchor
      : weekStart,
    dates = Array.from({ length: count }, (_, i) => plus(first, i));
  const add = () => {
    if (tasks) {
      open({ kind: "task" });
      return;
    }
    const date = week ? anchor : day;
    open({
      kind: "add",
      weekly: week,
      date,
      suggestTime: true,
      start: date === day ? min : data.settings.active_start_min,
    });
  };
  const place = usePlaceToday();
  const pool =
    week && weekStart >= monday(day)
      ? weeklyProgress(data, weekStart, now).filter(
          (t) => t.status === "open" && t.needed > 0,
        )
      : [];
  const weekMove = (dir: number) =>
    setAnchor(
      short && !showGoals
        ? shiftThreeDayView(first, dir)
        : plus(anchor, dir * 7),
    );
  const focusCard = (
    <FocusCard b={current} now={now} next={next} compact={mobile} />
  );
  const mobileActions = (
    <div className="row mobile-only mobile-actions">
      {path === "/today" && (
        <button
          ref={quickToggle}
          className="quick-toggle"
          aria-label={quickOpen ? "문장 입력 닫기" : "문장으로 일정 추가"}
          title={quickOpen ? "문장 입력 닫기" : "문장으로 일정 추가"}
          aria-expanded={quickOpen}
          onClick={() => setQuickOpen((v) => !v)}
        >
          {quickOpen ? <X size={19} /> : <Sparkles size={19} />}
        </button>
      )}
      <button
        aria-label="돌발 상황"
        className="amber"
        onClick={() => open({ kind: "sudden" })}
      >
        <Zap size={19} />
      </button>
      <button
        aria-label={tasks ? "할 일 추가" : "일정 등록"}
        className="primary"
        onClick={add}
      >
        <Plus size={19} />
        <span>{tasks ? "할 일" : "일정"}</span>
      </button>
    </div>
  );
  const active = data.schedule_blocks.find((b) => b.status === "in_progress");
  const previous = active && active.date < day ? active : undefined;
  const reminder = previous && (
    <button
      className="previous-timer"
      onClick={() => open({ kind: "pastTimer", block: previous })}
    >
      <TimerIcon size={18} />
      <span>
        {label(previous.date, "M/d")} · {previous.title}
      </span>
      <b>종료 시각 확인</b>
      <ChevronRight size={15} />
    </button>
  );
  const timerId = path.split("/")[2];
  const timerBlock =
    data.schedule_blocks.find((b) => b.id === timerId) ||
    rows.find((b) => b.id === timerId);
  return (
    <>
      <ServiceWorker />
      <ScheduleReminders
        now={now}
        device={push.device}
        timerId={timer ? timerId : undefined}
      />
      {!timer && (
        <aside className="nav">
          <Link href="/today" className="brand">
            <span>
              <CalendarCheck2 />
            </span>
            하루비서
          </Link>
          <nav>
            {tabs.map((t) => (
              <Link
                key={t.path}
                className={
                  path === t.path || (settings && t.path === "/settings")
                    ? "active"
                    : ""
                }
                href={t.path}
              >
                <t.icon />
                {t.title}
              </Link>
            ))}
          </nav>
          <button
            className="amber side-action"
            onClick={() => open({ kind: "sudden" })}
          >
            <Zap /> 돌발 상황
          </button>
        </aside>
      )}
      <main
        className={
          timer
            ? "timer-page"
            : path === "/today"
              ? "workspace today-page"
              : week
                ? "workspace week-page"
                : "workspace"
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
                  )}{" "}
                  –{" "}
                  {label(
                    showGoals ? plus(weekStart, 6) : dates[count - 1],
                    mobile ? "M/d" : "M월 d일",
                  )}
                </h1>
                <button onClick={() => setAnchor(day)}>이번 주</button>
              </div>
              {mobileActions}
              <div className="week-actions desktop-only">
                <button className="primary" onClick={add}>
                  <Plus /> 일정 추가
                </button>
              </div>
            </header>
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
                  {[3, 7].map((n) => (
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
                        시간을 눌러 빈칸에 넣으세요.
                        {!mobile && " 시간표에 직접 끌어 놓을 수도 있어요."}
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
                          draggable={!mobile}
                          onDragStart={(e) =>
                            e.dataTransfer.setData(
                              "application/haruflow-task",
                              t.id,
                            )
                          }
                          aria-disabled={!slot}
                          onClick={async () => {
                            if (slot && (await place(t.id, slot))) {
                              setAnchor(slot.date);
                              if (mobile) setShowPool(false);
                            }
                          }}
                        >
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
                  dates={dates}
                  now={now}
                  selectedDate={anchor}
                  swipe={short ? weekMove : undefined}
                />
              </div>
            )}
          </>
        ) : tasks ? (
          <Tasks now={now} actions={mobileActions} />
        ) : (
          <div className="today-layout">
            <div className="today-overview">
              <header className="today-head mobile-only">
                <h1>
                  {label(day, "M월 d일")} <span>{label(day, "(EEE)")}</span>
                </h1>
                {mobileActions}
              </header>
              {(!mobile || quickOpen) && (
                <Quick onClose={mobile ? closeQuick : undefined} />
              )}
              {mobile && focusCard}
              <section className="timeline card">
                <div className="row between agenda-head">
                  <div className="row agenda-name">
                    <h2>{mobile ? "오늘 일정" : label(day)}</h2>
                    {mobile && (
                      <button
                        className="text-btn jump-now"
                        aria-label={"현재 시각으로 이동, " + clock(min)}
                        title="현재 시각으로 이동"
                        onClick={() => {
                          setView("grid");
                          setJumpToNow((n) => n + 1);
                        }}
                      >
                        <LocateFixed size={15} />
                        {clock(min)}
                      </button>
                    )}
                  </div>
                  <div className="segments">
                    <button
                      aria-pressed={!list}
                      className={list ? "" : "primary"}
                      onClick={() => setView("grid")}
                    >
                      <CalendarRange size={16} />
                      시간표
                    </button>
                    <button
                      aria-pressed={list}
                      className={list ? "primary" : ""}
                      onClick={() => setView("list")}
                    >
                      <List size={16} />
                      목록
                    </button>
                  </div>
                </div>
                <div className="row between day-totals">
                  <span>
                    완료 {totals.done}개 · 누적 {duration(totals.actual)}
                  </span>
                  <button
                    className="text-btn"
                    onClick={() => open({ kind: "evening" })}
                  >
                    <Moon size={16} />
                    {pending.length
                      ? "기록 확인 " + pending.length + "개"
                      : "하루 정리"}
                  </button>
                </div>
                {list ? (
                  <Agenda rows={rows} now={now} />
                ) : (
                  <TimetableGrid
                    dates={[day]}
                    single
                    now={now}
                    jumpToNow={jumpToNow}
                  />
                )}
              </section>
            </div>
            <div className="right-rail">
              {!mobile && focusCard}
              {reminder}
              <Goals now={now} compact />
            </div>
          </div>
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
      {active && !timer && (week || tasks || settings) && (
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
          <Detail b={modal.block} now={now} />
        ))}
    </>
  );
}
