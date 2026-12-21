"use client";
import { useState } from "react";
import {
  Plus,
  ChevronLeft,
  ChevronRight,
  Play,
  CalendarPlus,
  Pencil,
} from "lucide-react";
import { usePlanner } from "./Provider";
import { useScheduleChange } from "./useScheduleChange";
import { useStartEntry } from "./useStartEntry";
import { useUI } from "@/lib/ui";
import { range } from "@/lib/calendar";
import { blank } from "@/lib/occurrences";
import { blockFocusMinutes, timing } from "@/lib/focus";
import { weeklyProgress } from "@/lib/goals";
import { goalPlan, applyPlan } from "@/lib/capture";
import { type Block } from "@/lib/model";
import { clock, duration, plus, monday, today, label } from "@/lib/time";
import { ModalBox } from "./ui/forms";
export function Weekly({ now }: { now: Date }) {
  const { data } = usePlanner(),
    open = useUI((s) => s.open),
    commit = useScheduleChange(),
    start = useStartEntry();
  const [offset, setOffset] = useState(0),
    [slots, setSlots] = useState<Block[]>([]),
    [skip, setSkip] = useState<string[]>([]);
  const week = plus(monday(today(now)), offset * 7),
    last = plus(week, 6);
  const goals = weeklyProgress(data, week, now).filter((t) => t.activity_goal);
  const records = range(data, week, last).filter(
    (b) =>
      b.block_type === "task" && ["in_progress", "done"].includes(b.status),
  );
  const grouped = new Map<string, number>();
  for (const b of records) {
    const goal = goals.find((g) => g.id === b.weekly_task_id);
    const name = goal?.title || b.capture?.tag || "미분류";
    const minutes =
      b.status === "done"
        ? blockFocusMinutes(b)
        : Math.floor(timing(b, now).elapsed / 60000);
    grouped.set(name, (grouped.get(name) || 0) + minutes);
  }
  const chosen = slots.filter((s) => !skip.includes(s.id));
  const selected = goals.find((t) => t.id === slots[0]?.weekly_task_id);
  const total = chosen.reduce((sum, b) => sum + b.end_min - b.start_min, 0);
  return (
    <>
      <div className="hf-caption">
        <div className="row">
          <button aria-label="지난주" onClick={() => setOffset(offset - 1)}>
            <ChevronLeft size={16} />
          </button>
          <button onClick={() => setOffset(0)}>
            {label(week, "M/d")} – {label(last, "M/d")}
          </button>
          <button aria-label="다음 주" onClick={() => setOffset(offset + 1)}>
            <ChevronRight size={16} />
          </button>
        </div>
        {!offset && (
          <button className="text-btn" onClick={() => open({ kind: "goal" })}>
            <Plus size={16} />
            목표 추가
          </button>
        )}
      </div>
      {!goals.length && (
        <div className="hf-empty">
          <b>주간 시간 목표가 없어요</b>
          <p>‘이번 주 개발 10시간’처럼 입력해 보세요.</p>
        </div>
      )}
      {goals.map((g) => (
        <section key={g.id} className="hf-goal">
          <div className="hf-caption">
            <b>{g.title}</b>
            {!offset && (
              <button
                aria-label={g.title + " 수정"}
                onClick={() => open({ kind: "goal", item: g })}
              >
                <Pencil size={16} />
              </button>
            )}
          </div>
          <div className="hf-caption">
            <span>
              {duration(g.estimated_min)} 중{" "}
              <strong>{duration(g.completed_min)}</strong> 진행
            </span>
            <strong>
              {g.remaining ? duration(g.remaining) + " 남음" : "달성"}
            </strong>
          </div>
          <div className="hf-track">
            <i
              style={{ width: (100 * g.completed_min) / g.estimated_min + "%" }}
            />
            <i style={{ width: (100 * g.planned) / g.estimated_min + "%" }} />
          </div>
          <p>
            예정 {duration(g.planned)}　·　추가 배치 {duration(g.needed)}
          </p>
          {!offset && (
            <>
              <div className="hf-choices">
                <button className="primary" onClick={() => start(g)}>
                  <Play size={15} />
                  지금 시작
                </button>
                {g.needed > 0 && (
                  <button
                    onClick={() => {
                      const plan = goalPlan(data, g.id, new Date());
                      if (!plan.length) {
                        setSkip([]);
                        setSlots([]);
                        alert("이번 주에 배치할 빈 시간이 없어요.");
                        return;
                      }
                      setSlots(plan);
                      setSkip([]);
                    }}
                  >
                    <CalendarPlus size={16} />빈 시간에 배치
                  </button>
                )}
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!g.details?.auto}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    void commit(
                      (d) => {
                        const live = d.weekly_tasks.find((t) => t.id === g.id)!;
                        (live.details ??= blank()).auto = enabled;
                      },
                      enabled
                        ? "자동 배치를 켰어요"
                        : "기존 일정을 유지하고 자동 배치를 껐어요",
                    );
                  }}
                />
                일정이 바뀌면 자동으로 다시 배치
              </label>
            </>
          )}
        </section>
      ))}
      <h3>분류별 실제 시간</h3>
      {[...grouped]
        .sort((a, b) => b[1] - a[1])
        .map(([name, v]) => (
          <div className="hf-line" key={name}>
            <b>{name}</b>
            <span>{duration(v)}</span>
          </div>
        ))}
      {!records.length ? (
        <p>작업을 시작하면 여기에 기록돼요.</p>
      ) : (
        <>
          <h3>작업 기록</h3>
          {records.map((b) => (
            <div key={b.id} className="hf-line">
              <button
                className="hf-text"
                onClick={() => open({ kind: "detail", block: b })}
              >
                {b.title}
                <small>
                  {label(b.date, "M/d")} · {clock(b.start_min)}
                </small>
              </button>
              <small>
                {b.status === "done"
                  ? duration(blockFocusMinutes(b))
                  : "진행 중"}
              </small>
            </div>
          ))}
        </>
      )}
      {slots.length > 0 && selected && (
        <ModalBox title={selected.title + " 배치"} close={() => setSlots([])}>
          <p>
            선택 {duration(total)} · 배치 후 부족{" "}
            {duration(Math.max(0, selected.needed - total))}
          </p>
          {slots.map((b) => (
            <label key={b.id} className="check">
              <input
                type="checkbox"
                checked={!skip.includes(b.id)}
                onChange={() =>
                  setSkip(
                    skip.includes(b.id)
                      ? skip.filter((id) => id !== b.id)
                      : [...skip, b.id],
                  )
                }
              />
              {label(b.date, "M/d (EEE)")}　{clock(b.start_min)} –{" "}
              {clock(b.end_min)}
            </label>
          ))}
          <button
            className="primary"
            disabled={!chosen.length}
            onClick={async () => {
              if (
                await commit(
                  (d) => applyPlan(d, chosen, new Date()),
                  duration(total) + " 배치했어요",
                )
              )
                setSlots([]);
            }}
          >
            선택한 시간 배치
          </button>
        </ModalBox>
      )}
    </>
  );
}
