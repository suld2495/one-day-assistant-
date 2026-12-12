"use client";
import { useState } from "react";
import { Pencil, Plus, Target } from "lucide-react";
import Link from "next/link";
import { usePlanner } from "./Provider";
import { useScheduleChange } from "./useScheduleChange";
import { ModalBox, Actions } from "./ui/forms";
import { type Task } from "@/lib/model";
import { activeGoals, linkedGoal } from "@/lib/calendar";
import {
  weeklyProgress,
  suggestPlacement,
  templateGroups,
  saveGoal,
  placeToday,
} from "@/lib/goals";
import { clock, duration, today, monday, label, plus } from "@/lib/time";
import { useUI } from "@/lib/ui";

export function GoalSelect({
  date,
  value,
  set,
}: {
  date: string;
  value: string;
  set: (v: string) => void;
}) {
  const { data } = usePlanner();
  const goals = activeGoals(data, date);
  if (!goals.length) return null;
  return (
    <label className="row between link-goal">
      주간 목표
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">연결 안 함</option>
        {goals.map((t) => (
          <option key={t.id} value={t.id}>
            {t.title}
          </option>
        ))}
      </select>
    </label>
  );
}

export function GoalEditor({ item }: { item?: Task }) {
  const { data } = usePlanner(),
    commit = useScheduleChange(),
    close = () => useUI.getState().open(null);
  const day = today(),
    groups = templateGroups(data),
    goal = item?.activity_goal;
  const [title, setTitle] = useState(item?.title ?? ""),
    [hours, setHours] = useState(Math.floor((item?.estimated_min ?? 180) / 60)),
    [mins, setMins] = useState((item?.estimated_min ?? 180) % 60),
    [templates, setTemplates] = useState(() =>
      groups
        .filter((g) =>
          goal
            ? g.ruleIds.some((id) => goal.ruleIds.includes(id)) ||
              g.favoriteIds.some((id) => goal.favoriteIds.includes(id))
            : g.title === item?.title.replace(/\s*\(주\s*\d+회\)$/, ""),
        )
        .map((g) => g.title),
    );
  const minutes = hours * 60 + mins;
  const valid =
    Boolean(title.trim()) &&
    Number.isInteger(hours) &&
    Number.isInteger(mins) &&
    hours >= 0 &&
    mins >= 0 &&
    mins < 60 &&
    minutes > 0 &&
    minutes <= 10080;
  const edit = async () => {
    if (
      await commit(
        (d) => {
          saveGoal(d, day, { id: item?.id, title, minutes, templates });
        },
        "매주 " + duration(minutes) + " 목표를 저장했어요",
      )
    )
      close();
  };
  return (
    <ModalBox
      title={
        goal ? "주간 목표 수정" : item ? "주간 목표로 전환" : "주간 목표 추가"
      }
      close={close}
    >
      <label>
        활동 이름
        <input
          aria-label="활동 이름"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={180}
          placeholder="운동, 독서, 영어 공부"
        />
      </label>
      {groups.length > 0 && (
        <fieldset>
          <legend>함께 집계할 반복 일정 · 즐겨찾기</legend>
          <div className="template-chips">
            {groups.map((g) => {
              const used = [
                ...g.ruleIds.map((id) => linkedGoal(data, day, "ruleIds", id)),
                ...g.favoriteIds.map((id) =>
                  linkedGoal(data, day, "favoriteIds", id),
                ),
              ].find((t) => t && t.id !== item?.id);
              const selected = templates.includes(g.title);
              return (
                <button
                  key={g.title}
                  className={selected ? "selected" : ""}
                  aria-pressed={selected}
                  disabled={!!used && !selected}
                  onClick={() => {
                    if (
                      !title.trim() ||
                      (templates.length === 1 &&
                        title === templates[0] &&
                        selected)
                    )
                      setTitle(selected ? "" : g.title);
                    setTemplates(
                      selected
                        ? templates.filter((x) => x !== g.title)
                        : [...templates, g.title],
                    );
                  }}
                >
                  <i className={"dot " + g.color} />
                  {g.title}
                  {used && " · 연결됨"}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
      <fieldset>
        <legend>매주 목표 시간</legend>
        <div className="row goal-time">
          <input
            type="number"
            inputMode="numeric"
            aria-label="목표 시간"
            min={0}
            max={168}
            value={hours || ""}
            placeholder="0"
            onChange={(e) => setHours(+e.target.value)}
          />
          시간
          <input
            type="number"
            inputMode="numeric"
            aria-label="목표 분"
            min={0}
            max={59}
            value={mins || ""}
            placeholder="0"
            onChange={(e) => setMins(+e.target.value)}
          />
          분
        </div>
      </fieldset>
      <small>
        월요일부터 일요일까지 실제로 쓴 시간을 합산해요. 매주 월요일에 새로
        시작해요.
      </small>
      {goal && (
        <button
          className="text-btn"
          onClick={async () => {
            if (
              await commit(
                (d) => {
                  const g = d.weekly_tasks.find(
                    (t) => t.id === item!.id,
                  )!.activity_goal!;
                  if (goal.archivedFrom) delete g.archivedFrom;
                  else g.archivedFrom = plus(monday(day), 7);
                },
                goal.archivedFrom
                  ? "다음 주에도 계속 집계해요"
                  : "이번 주까지만 집계해요",
              )
            )
              close();
          }}
        >
          {goal.archivedFrom
            ? "다음 주에도 계속하기"
            : "이번 주까지만 집계하기"}
        </button>
      )}
      <Actions
        save={edit}
        close={close}
        disabled={!valid}
        label={goal ? "변경 저장" : item ? "목표로 전환" : "목표 추가"}
      />
    </ModalBox>
  );
}

export function usePlaceToday() {
  const commit = useScheduleChange();
  return (
    id: string,
    proposal?: NonNullable<ReturnType<typeof suggestPlacement>>,
  ) => {
    let message = "";
    return commit(
      (d) => {
        const b = placeToday(d, id, new Date(), proposal);
        message =
          b.title +
          " · " +
          (b.date === today() ? "오늘" : label(b.date, "M/d (EEE)")) +
          " " +
          clock(b.start_min) +
          " – " +
          clock(b.end_min);
      },
      () => message,
    );
  };
}

export function Goals({
  now,
  date = today(now),
  compact = false,
}: {
  now: Date;
  date?: string;
  compact?: boolean;
}) {
  const { data } = usePlanner(),
    open = useUI((s) => s.open),
    schedule = usePlaceToday(),
    day = today(now);
  const current = monday(date) === monday(day);
  const goals = weeklyProgress(data, date, now).filter((t) => t.activity_goal);
  const add = () => open({ kind: "goal" });
  return (
    <section className={"card goals" + (compact ? " compact-goals" : "")}>
      <div className="row between">
        <h2>
          <Target size={18} />
          {current ? "이번 주 시간 목표" : "주간 시간 목표"}
        </h2>
        {current && (
          <button className="text-btn" onClick={add}>
            <Plus size={16} />
            목표 추가
          </button>
        )}
      </div>
      {!goals.length && (
        <p>
          {current
            ? "운동이나 독서에 매주 몇 시간씩 쓸지 정해 보세요."
            : "이 주에 설정한 목표가 없어요."}
        </p>
      )}
      {(compact ? goals.slice(0, 2) : goals).map((t) => {
        const slot = suggestPlacement(data, t, now, true, date);
        const slotText = slot
          ? (slot.date === day
              ? "오늘"
              : slot.date === plus(day, 1)
                ? "내일"
                : label(slot.date, current ? "EEE요일" : "M/d (EEE)")) +
            " " +
            clock(slot.start) +
            " · " +
            duration(slot.minutes) +
            " 넣기"
          : "";
        return (
          <article key={t.id} className="goal-row">
            <div className="row between">
              <b>{t.title}</b>
              <strong>
                {t.remaining
                  ? "목표까지 " + duration(t.remaining)
                  : "목표 달성"}
              </strong>
              {current && !compact && (
                <button
                  className="icon"
                  aria-label={t.title + " 목표 수정"}
                  onClick={() => open({ kind: "goal", item: t })}
                >
                  <Pencil size={15} />
                </button>
              )}
            </div>
            <div className="goal-meter" aria-hidden>
              <i
                style={{
                  width:
                    Math.min(100, (t.completed_min * 100) / t.estimated_min) +
                    "%",
                }}
              />
              <i
                style={{
                  width:
                    (Math.min(t.remaining, t.planned) * 100) / t.estimated_min +
                    "%",
                }}
              />
            </div>
            <div className="goal-values">
              <span>
                목표 <b>{duration(t.estimated_min)}</b>
              </span>
              <span>
                실제 투자 <b>{duration(t.completed_min)}</b>
              </span>
              <span>
                예정 <b>{duration(t.planned)}</b>
              </span>
            </div>
            {(!compact || t.needed > 0) && monday(date) >= monday(day) && (
              <div className="row between goal-needed">
                <small>
                  {t.needed ? (
                    <>
                      추가로 잡을 시간 <b>{duration(t.needed)}</b>
                    </>
                  ) : t.remaining ? (
                    "예정대로 하면 목표 달성"
                  ) : (
                    "추가로 잡을 시간 없음"
                  )}
                </small>
                {slot ? (
                  <button
                    className="today-in"
                    aria-label={t.title + " " + slotText}
                    onClick={() => schedule(t.id, slot)}
                  >
                    {slotText}
                  </button>
                ) : t.needed > 0 ? (
                  <small>이 주에 맞는 빈 시간이 없어요</small>
                ) : null}
              </div>
            )}
          </article>
        );
      })}
      {compact && goals.length > 0 && (
        <Link className="goal-link" href="/tasks">
          시간 목표 관리하기 ›
        </Link>
      )}
    </section>
  );
}
