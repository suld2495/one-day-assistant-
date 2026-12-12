"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Sparkles } from "lucide-react";
import { Goals, usePlaceToday } from "./Goals";
import { weeklyProgress, type WeeklyProgress } from "@/lib/goals";
import { usePlanner } from "./Provider";
import { type Task, makeTask } from "@/lib/model";
import { today, minute, monday, plus, label, duration } from "@/lib/time";
import { range } from "@/lib/calendar";
import { computeWeeklyCapacity } from "@/lib/scheduler";
import { useUI } from "@/lib/ui";
import { Length, ModalBox, Actions } from "./ui/forms";
const priorities = ["must", "should", "could"] as const,
  labels = { must: "필수", should: "권장", could: "여유" },
  english = { must: "Must", should: "Should", could: "Could" };
export function TaskEditor() {
  const { change } = usePlanner(),
    close = () => useUI.getState().open(null),
    [title, setTitle] = useState(""),
    [durationMin, setDurationMin] = useState(60),
    [priority, setPriority] = useState<Task["priority"]>("should"),
    [due, setDue] = useState(""),
    [split, setSplit] = useState(false);
  return (
    <ModalBox title="할 일 추가" close={close}>
      <input
        aria-label="할 일 제목"
        placeholder="할 일 제목"
        value={title}
        maxLength={180}
        onChange={(e) => setTitle(e.target.value)}
      />
      <Length n={durationMin} set={setDurationMin} />
      <label className="row between">
        우선순위
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value as Task["priority"])}
        >
          {priorities.map((k) => (
            <option key={k} value={k}>
              {labels[k]}
            </option>
          ))}
        </select>
      </label>
      <label>
        마감일 (선택)
        <input
          type="date"
          value={due}
          onChange={(e) => setDue(e.target.value)}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={split}
          onChange={(e) => setSplit(e.target.checked)}
        />
        나누어 진행하기
      </label>
      <Actions
        close={close}
        disabled={!title.trim() || durationMin < 1 || durationMin > 1440}
        save={async () => {
          if (
            await change((d) =>
              d.weekly_tasks.push({
                ...makeTask(title.trim(), durationMin, priority),
                due_date: due || null,
                splittable: split,
              }),
            )
          )
            close();
        }}
      />
    </ModalBox>
  );
}
export function Tasks({
  now,
  actions,
}: {
  now: Date;
  actions: React.ReactNode;
}) {
  const { data, change } = usePlanner(),
    router = useRouter(),
    open = useUI((s) => s.open),
    [filter, setFilter] = useState("all");
  const day = today(now),
    week = monday(day),
    rows = range(data, week, plus(week, 6)),
    progress = weeklyProgress(data, day, now),
    tasks = progress.filter((t) => !t.activity_goal),
    cap = computeWeeklyCapacity(
      rows,
      progress,
      day,
      minute(now),
      data.settings,
    );
  const schedule = usePlaceToday();
  const nudge = (t: Task) => (
    <div className="nudge" key={t.id}>
      <div className="row">
        <Sparkles size={18} />
        <b>
          {t.rollover_count}회 이월 · {t.title}
        </b>
      </div>
      <p>30분으로 작게 쪼갤까요?</p>
      <div className="row">
        <button
          onClick={() =>
            void change((d) => {
              const x = d.weekly_tasks.find((a) => a.id === t.id)!;
              x.splittable = true;
              x.rollover_count = 0;
            })
          }
        >
          30분씩 나누기
        </button>
        <button
          onClick={() =>
            void change((d) => {
              const x = d.weekly_tasks.find((a) => a.id === t.id)!;
              x.week_start = plus(week, 7);
              x.rollover_count++;
            })
          }
        >
          다음 주로
        </button>
      </div>
    </div>
  );
  const item = (t: WeeklyProgress) => (
    <div className="task-item card" key={t.id}>
      <div className="row">
        <input
          type="checkbox"
          aria-label={t.title + " 완료"}
          checked={t.status === "done"}
          onChange={(e) => {
            const checked = e.target.checked;
            void change((d) => {
              const x = d.weekly_tasks.find((i) => i.id === t.id)!;
              x.status = checked ? "done" : "open";
            });
          }}
        />
        <b>{t.title}</b>
        {t.needed > 0 && (
          <button className="today-in" onClick={() => schedule(t.id)}>
            오늘 넣기
          </button>
        )}
      </div>
      <div className="row task-progress">
        <progress
          aria-label={t.title + " 실제 시간"}
          value={Math.min(t.completed_min, t.estimated_min)}
          max={t.estimated_min}
        />
        <small>
          {t.completed_min}/{t.estimated_min}분{t.splittable ? " · 분할" : ""}
        </small>
        {t.due_date && (
          <small className="deadline">{label(t.due_date, "EEE")} 마감</small>
        )}
      </div>
      <div className="row between task-extra">
        <small>{t.planned > 0 ? "예정 " + duration(t.planned) : ""}</small>
        <button
          className="text-btn"
          onClick={() => open({ kind: "goal", item: t })}
        >
          매주 목표로 전환
        </button>
      </div>
    </div>
  );
  return (
    <section className="tasks">
      <header className="row between">
        <div>
          <h1>할 일</h1>
          <p>
            {label(week, "M월 d일")} – {label(plus(week, 6), "d일")}
          </p>
        </div>
        <button
          className="primary desktop-only"
          onClick={() => open({ kind: "task" })}
        >
          <Plus /> 할 일 추가
        </button>
        {actions}
      </header>
      <Goals now={now} />
      <div className="card capacity">
        <div className="row between">
          <h2>이번 주 남은 시간</h2>
          <span className={"capacity-state " + (cap.excess ? "over" : "")}>
            {cap.excess ? duration(cap.excess) + " 초과" : cap.status}
          </span>
        </div>
        <div className="row between">
          <span>
            빈 시간 <b>{duration(cap.remainingAvailableMin)}</b>
          </span>
          <span>
            추가 배치 <b>{duration(cap.remainingTaskMin)}</b>
          </span>
        </div>
        <div className="capacity-track">
          <i
            style={{
              width:
                (cap.excess
                  ? (100 * cap.remainingAvailableMin) / cap.remainingTaskMin
                  : Math.min(100, cap.ratio * 100)) + "%",
            }}
          />
          {cap.excess > 0 && (
            <i
              className="excess"
              style={{ width: (100 * cap.excess) / cap.remainingTaskMin + "%" }}
            />
          )}
        </div>
        <div className="densities">
          {cap.days.map((d) => (
            <button
              key={d.date}
              aria-label={label(d.date) + " 시간표 열기"}
              onClick={() => router.push("/week?date=" + d.date)}
            >
              <i
                style={{
                  height: Math.max(5, Math.round(d.density * 90)) + "%",
                  background: d.density > 0.45 ? "#554cd5" : "#72cbb1",
                }}
              />
              <small>{label(d.date, "EEE")}</small>
            </button>
          ))}
        </div>
      </div>
      <h2 className="desktop-only">주간 할 일 체크리스트</h2>
      <div className="filters" role="group" aria-label="우선순위">
        {["all", ...priorities].map((k) => (
          <button
            key={k}
            aria-pressed={filter === k}
            className={filter === k ? "primary" : ""}
            onClick={() => setFilter(k)}
          >
            {k === "all" ? "전체" : labels[k as Task["priority"]]}
          </button>
        ))}
      </div>
      {tasks.length === 0 && (
        <button className="wide" onClick={() => open({ kind: "task" })}>
          <Plus /> 이번 주 할 일 추가
        </button>
      )}
      {filter !== "all" &&
        !tasks.some((t) => t.priority === filter) &&
        tasks.length > 0 && (
          <p className="empty-priority">이 우선순위에 등록한 할 일이 없어요.</p>
        )}
      <div className={"board" + (filter === "all" ? "" : " single-priority")}>
        {priorities
          .filter(
            (k) =>
              (filter === "all" || filter === k) &&
              tasks.some((t) => t.priority === k),
          )
          .map((k) => (
            <section key={k}>
              <h3>
                {labels[k]} <span className="desktop-only">· {english[k]}</span>
              </h3>
              {tasks.filter((t) => t.priority === k).map(item)}
              {tasks
                .filter(
                  (t) =>
                    t.priority === k &&
                    t.rollover_count >= 3 &&
                    t.status === "open",
                )
                .map(nudge)}
            </section>
          ))}
      </div>
    </section>
  );
}
