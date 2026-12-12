"use client";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { markBlockDone, editFocusBlock } from "@/lib/focus";
import { range } from "@/lib/calendar";
import { today, plus, clock, duration, minute, monday } from "@/lib/time";
import { reviewable, tomorrowSlots, dayTotals } from "@/lib/day";
import { type Move } from "@/lib/scheduler";
import { useUI } from "@/lib/ui";
import { usePlanner } from "./Provider";
import { Actions, ModalBox, TimeChip, Length } from "./ui/forms";
import { applyChoices } from "./Sudden";
import { useScheduleChange } from "./useScheduleChange";

type Choice = "done" | "edit" | "tomorrow" | "backlog" | "exclude" | "split";
type Edit = { start: number; length: number };
export function Evening({ now }: { now: Date }) {
  const { data } = usePlanner(),
    commit = useScheduleChange(),
    close = () => useUI.getState().open(null),
    [day] = useState(() => today(now)),
    tomorrow = plus(day, 1),
    at = day === today(now) ? minute(now) : 1440,
    rows = range(data, day),
    totals = dayTotals(rows, now),
    left = reviewable(rows),
    pending = left.filter((b) => b.end_min <= at),
    [showUpcoming, setShowUpcoming] = useState(!pending.length),
    [expanded, setExpanded] = useState<string[]>([]),
    [choices, setChoices] = useState<Record<string, Choice>>({}),
    [edits, setEdits] = useState<Record<string, Edit>>({});

  const slots = tomorrowSlots(
    data,
    day,
    left,
    new Set(left.filter((b) => choices[b.id] === "tomorrow").map((b) => b.id)),
  );
  const chosen = left.filter((b) => choices[b.id]);
  const future = left.filter(
    (b) => b.start_min > at && !b.recurring_rule_id && !choices[b.id],
  );
  function recommend() {
    const selected = new Set(
      [...chosen.filter((b) => choices[b.id] === "tomorrow"), ...future].map(
        (b) => b.id,
      ),
    );
    const suggested = tomorrowSlots(data, day, left, selected);
    if (
      chosen.some(
        (b) => choices[b.id] === "tomorrow" && suggested.get(b.id) == null,
      )
    )
      return;
    const updated = { ...choices };
    for (const b of future)
      if (suggested.get(b.id) != null) updated[b.id] = "tomorrow";
    setChoices(updated);
  }
  const invalid = chosen.some((b) => {
    if (choices[b.id] === "tomorrow") return slots.get(b.id) == null;
    const edit = edits[b.id];
    return (
      choices[b.id] === "edit" &&
      edit &&
      (!Number.isInteger(edit.length) ||
        edit.length < 1 ||
        edit.start + edit.length > at)
    );
  });
  function select(id: string, c: Choice) {
    const updated = { ...choices };
    if (updated[id] === c) delete updated[id];
    else updated[id] = c;
    setChoices(updated);
  }
  async function finish() {
    if (!chosen.length || invalid) return;
    if (
      await commit((d) => {
        for (const b of chosen) {
          const fresh = range(d, day).find((r) => r.id === b.id);
          if (
            !fresh ||
            fresh.status !== "scheduled" ||
            fresh.start_min !== b.start_min ||
            fresh.end_min !== b.end_min
          )
            throw Error("일정이 바뀌었어요. 다시 확인해 주세요.");
          const c = choices[b.id];
          if (c === "done" || c === "edit") {
            const edit = edits[b.id];
            const row =
              c === "edit" && edit
                ? editFocusBlock(d, b, b.date, edit.start, edit.length)
                : b;
            if (row.end_min > at)
              throw Error("지금까지 한 시간만 기록할 수 있어요.");
            markBlockDone(d, row);
            continue;
          }
          const move: Record<string, Move> = {};
          const task = d.weekly_tasks.find((t) => t.id === b.weekly_task_id);
          if (c === "tomorrow") {
            const start = slots.get(b.id);
            if (
              start == null ||
              range(d, tomorrow).some(
                (row) =>
                  row.start_min < start + b.end_min - b.start_min &&
                  row.end_min > start,
              )
            )
              throw Error("내일 빈 시간을 다시 확인해 주세요.");
            move[b.id] = { action: "move", date: tomorrow, start };
            if (task && !task.activity_goal) {
              task.rollover_count++;
              if (monday(day) !== monday(tomorrow))
                task.week_start = monday(tomorrow);
            }
          } else if (c === "backlog" || c === "split")
            move[b.id] = { action: "backlog" };
          applyChoices(d, [b], null, [], move);
          if (c === "split" && task && !task.activity_goal)
            task.splittable = true;
        }
      }, chosen.length + "개 일정을 정리했어요")
    )
      close();
  }
  return (
    <ModalBox title="하루 정리" close={close} focusContainerOnOpen>
      <div className="note">
        완료 {totals.done}개 · 누적 {duration(totals.actual)} · 기록 확인{" "}
        {pending.length}개
      </div>
      {left.length > 0 ? (
        <small>선택한 일정만 변경해요.</small>
      ) : (
        <p>지금 정리할 일정이 없어요.</p>
      )}
      {showUpcoming && future.length > 1 && (
        <button onClick={recommend}>
          반복을 제외한 남은 일정에 내일 시간 추천
        </button>
      )}
      <div className="evening-list">
        {left
          .filter((b) => showUpcoming || b.end_min <= at)
          .map((b) => {
            const more = expanded.includes(b.id);
            const moved =
              choices[b.id] &&
              ["tomorrow", "backlog", "split"].includes(choices[b.id]);
            const ended = b.end_min <= at,
              slot = slots.get(b.id),
              task = data.weekly_tasks.find((t) => t.id === b.weekly_task_id);
            const edit = edits[b.id] ?? {
              start: b.start_min,
              length: b.end_min - b.start_min,
            };
            const option = (c: Choice, name: string, disabled = false) => (
              <button
                aria-pressed={choices[b.id] === c}
                className={choices[b.id] === c ? "selected" : ""}
                disabled={disabled}
                onClick={() => select(b.id, c)}
              >
                {name}
              </button>
            );
            return (
              <div key={b.id}>
                <b>{b.title}</b>{" "}
                <small>
                  {clock(b.start_min)} – {clock(b.end_min)} ·{" "}
                  {ended ? "기록 확인" : b.start_min <= at ? "현재" : "예정"}
                </small>
                <div className="review-actions">
                  {ended && option("done", "예정대로 완료")}
                  {ended && option("edit", "시간 수정")}
                  {option("exclude", "건너뛰기")}
                  {ended && (
                    <button
                      aria-label={b.title + " 이동 및 보류"}
                      aria-expanded={more}
                      onClick={() =>
                        setExpanded(
                          more
                            ? expanded.filter((x) => x !== b.id)
                            : [...expanded, b.id],
                        )
                      }
                    >
                      <ChevronDown size={16} />
                    </button>
                  )}
                  {(!ended || more || moved) && (
                    <>
                      {option(
                        "tomorrow",
                        slot == null
                          ? "내일 빈 시간 없음"
                          : "내일 " + clock(slot),
                        slot == null && choices[b.id] !== "tomorrow",
                      )}
                      {!task?.activity_goal &&
                        option("backlog", "할 일로 보류")}
                      {task &&
                        !task.activity_goal &&
                        task.rollover_count >= 3 &&
                        option("split", "30분씩 나누기")}
                    </>
                  )}
                </div>
                {choices[b.id] === "edit" && (
                  <section className="review-edit">
                    <small>수정한 시간으로 완료해요.</small>
                    <div className="row">
                      <TimeChip
                        value={edit.start}
                        set={(start) =>
                          setEdits({ ...edits, [b.id]: { ...edit, start } })
                        }
                      />
                      <small>
                        {edit.start + edit.length > at
                          ? "현재 시각을 넘어요"
                          : "→ " + clock(edit.start + edit.length)}
                      </small>
                    </div>
                    <Length
                      n={edit.length}
                      set={(length) =>
                        setEdits({ ...edits, [b.id]: { ...edit, length } })
                      }
                    />
                  </section>
                )}
              </div>
            );
          })}
      </div>
      {!showUpcoming && left.length > pending.length && (
        <button className="text-btn" onClick={() => setShowUpcoming(true)}>
          남은 일정 {left.length - pending.length}개도 정리하기{" "}
          <ChevronDown size={15} />
        </button>
      )}
      {left.length > 0 ? (
        <Actions
          close={close}
          save={finish}
          disabled={invalid || !chosen.length}
          label={
            chosen.length
              ? chosen.length + "개 정리하기"
              : "일정을 선택해 주세요"
          }
        />
      ) : (
        <button onClick={close}>닫기</button>
      )}
    </ModalBox>
  );
}
