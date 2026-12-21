"use client";
import { useState, useEffect, type ReactNode } from "react";
import {
  Pin,
  Play,
  Trash2,
  Star,
  Check,
  SkipForward,
  ChevronRight,
  ListChecks,
  SlidersHorizontal,
} from "lucide-react";
import {
  type Task,
  type Details,
  type Block,
  type Data,
  uid,
} from "@/lib/model";
import { blank, matches } from "@/lib/occurrences";
import {
  type Draft,
  addEntry,
  updateEntry,
  toggleDone,
  startScheduledEntry,
} from "@/lib/capture";
import { today, label } from "@/lib/time";
import { ScheduledStart } from "./ScheduledStart";
import { ScheduleFields } from "./ScheduleForm";
import { ModalBox } from "./ui/forms";
import { range } from "@/lib/calendar";
import { scheduleTime } from "@/lib/schedule-time";
import { usePlanner } from "./Provider";
import { useScheduleChange } from "./useScheduleChange";
import { useUI } from "@/lib/ui";

export function EntryDetail({
  now,
  item,
  date,
  close,
  start,
  navigate,
  onComplete,
  completeLabel = "완료",
  onStart,
  block,
  actions,
}: {
  now: Date;
  block?: Block;
  actions?: ReactNode;
  completeLabel?: string;
  onStart?: (() => void) | null;
  onComplete?: () => Promise<void>;
  item: Task;
  navigate: (t: Task) => void;
  date: string;
  close: () => void;
  start: (t: Task) => void;
}) {
  const { data, draftKey } = usePlanner(),
    commit = useScheduleChange();
  const [scope, setScope] = useState<"all" | "one" | "future">(
    item.details?.repeat ? "one" : "all",
  );
  const [more, setMore] = useState("");
  const [cleared, setCleared] = useState(false);
  const slot =
    block ??
    data.schedule_blocks.find(
      (b) => b.weekly_task_id === item.id && b.capture?.occurrence === date,
    );
  const scheduled = slot?.status === "scheduled" ? slot : undefined;
  const [original] = useState<Draft>(() => ({
    title: item.title,
    minutes: scheduled
      ? scheduled.end_min - scheduled.start_min
      : item.estimated_min,
    info: {
      ...blank(),
      ...item.details,
      ...(item.details?.repeat ? { planned: date } : {}),
      ...(scheduled
        ? { planned: scheduled.date, at: scheduled.start_min }
        : {}),
    },
    goal: "",
    priority: item.priority,
    splittable: item.splittable,
    due: item.due_date,
  }));
  const [x, set] = useState(original);
  const key = draftKey + ".edit." + item.id + "." + date;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(key);
      if (saved) {
        const r = JSON.parse(saved);
        if (
          r.original === JSON.stringify([item, original]) ||
          (!block && r.original === JSON.stringify(item))
        ) {
          set(r.x);
          setScope(r.scope);
          setCleared(!!r.cleared);
        }
      }
    } catch {}
    setReady(true);
  }, [key]);
  useEffect(() => {
    if (!ready) return;
    try {
      sessionStorage.setItem(
        key,
        JSON.stringify({
          original: JSON.stringify([item, original]),
          x,
          scope,
          cleared,
        }),
      );
    } catch {}
  }, [x, scope, cleared, key, ready]);
  const [child, setChild] = useState("");
  const [busy, setBusy] = useState(false);
  const children = data.weekly_tasks.filter(
    (t) => t.details?.parent === item.id && !t.details.trashed,
  );
  const patch = (fields: Partial<Details>) =>
    set((prev) => ({
      ...prev,
      info: {
        ...prev.info,
        ...fields,
        ...(fields.at != null && !prev.info.planned
          ? { planned: today() }
          : {}),
      },
    }));
  const info = x.info;
  const timed = original.info.at !== null;
  const schedule = timed && !cleared;
  const dirty = JSON.stringify(x) !== JSON.stringify(original);
  const invalid =
    (schedule && info.at === null) ||
    !x.title.trim() ||
    !!scheduleTime(info.at, x.minutes).error;
  const at = info.at;
  const conflict =
    info.planned && at !== null && x.minutes > 0
      ? range(data, info.planned).find(
          (b) =>
            !(b.weekly_task_id === item.id && b.capture?.occurrence === date) &&
            b.start_min < at + x.minutes &&
            b.end_min > at,
        )
      : undefined;
  const canStartAt =
    item.status === "open" &&
    !info.trashed &&
    (!slot || slot.status === "scheduled") &&
    (scope === "one" || matches(info, today(now)));
  function confirmEdit() {
    const changedTime =
      info.planned !== original.info.planned ||
      at !== original.info.at ||
      x.minutes !== original.minutes;
    return (
      !conflict ||
      !changedTime ||
      confirm("‘" + conflict.title + "’와 겹쳐요. 함께 등록할까요?")
    );
  }
  function applyEdit(d: Data) {
    return dirty ? updateEntry(d, item, x, date, scope) : item;
  }
  function closeSaved() {
    try {
      sessionStorage.removeItem(key);
    } catch {}
    close();
  }
  async function save(run = false) {
    if (busy || invalid || !confirmEdit()) return;
    let saved = item;
    if (dirty) {
      setBusy(true);
      const ok = await commit((d) => {
        saved = applyEdit(d);
      }, "변경 사항을 저장했어요");
      setBusy(false);
      if (!ok) return;
    }
    closeSaved();
    if (run) start(saved);
  }
  async function childAdd() {
    if (!child.trim()) return;
    if (
      await commit(
        (d) =>
          addEntry(
            d,
            {
              title: child.trim(),
              minutes: 0,
              info: { ...blank(), parent: item.id, tag: info.tag },
              due: null,
              goal: "",
            },
            today(),
          ),
        "하위 할 일을 추가했어요",
      )
    )
      setChild("");
  }
  const parent = data.weekly_tasks.find((t) => t.id === info.parent);
  const existing = data.favorites.some((f) => f.title === item.title);
  const toggle = (v: string) => setMore((m) => (m === v ? "" : v));
  return (
    <ModalBox
      title={timed ? "일정 수정" : "할 일 수정"}
      className="hf-sheet"
      close={close}
      focusContainerOnOpen
    >
      <div
        className="schedule-form"
        onKeyDown={(e) => {
          if (
            e.key === "Enter" &&
            (e.metaKey || e.ctrlKey) &&
            !e.nativeEvent.isComposing
          ) {
            e.preventDefault();
            void save();
          }
        }}
      >
        <div className="sf-content">
          {parent && (
            <button className="text-btn" onClick={() => navigate(parent)}>
              ‹ {parent.title}
            </button>
          )}
          <div className="sf-title">
            <input
              aria-label={timed ? "일정 제목" : "할 일 제목"}
              placeholder={timed ? "일정 제목" : "할 일 제목"}
              value={x.title}
              maxLength={180}
              onChange={(e) => set({ ...x, title: e.target.value })}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.metaKey &&
                  !e.ctrlKey &&
                  !e.nativeEvent.isComposing
                )
                  void save();
              }}
            />
          </div>
          <ScheduleFields
            info={info}
            minutes={x.minutes}
            due={x.due}
            schedule={schedule}
            patch={patch}
            setMinutes={(minutes) => set((prev) => ({ ...prev, minutes }))}
            more={more}
            toggle={toggle}
            conflict={conflict?.title}
            series={
              scope === "all"
                ? undefined
                : {
                    scope,
                    set: (value) => {
                      if (value === "one")
                        patch({ repeat: original.info.repeat });
                      setScope(value);
                    },
                    date,
                  }
            }
          />
          {!info.parent && (
            <div className="sf-option">
              <button
                className="sf-line"
                aria-expanded={more === "children"}
                onClick={() => toggle("children")}
              >
                <ListChecks size={17} />
                <b>하위 할 일</b>
                <span>
                  {children.length
                    ? children.filter((t) => t.status === "done").length +
                      " / " +
                      children.length
                    : "추가"}
                </span>
                <ChevronRight size={16} />
              </button>
              {more === "children" && (
                <div className="sf-panel hf-children">
                  {children.map((c) => (
                    <div className="row" key={c.id}>
                      <input
                        type="checkbox"
                        aria-label={c.title + " 완료"}
                        checked={c.status === "done"}
                        onChange={(e) => {
                          const done = e.target.checked;
                          void commit(
                            (d) => toggleDone(d, c, today(), done),
                            "하위 할 일을 변경했어요",
                          );
                        }}
                      />
                      <button onClick={() => navigate(c)}>{c.title}</button>
                    </div>
                  ))}
                  <div className="row">
                    <input
                      placeholder="하위 할 일 추가"
                      value={child}
                      onChange={(e) => setChild(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          e.key === "Enter" &&
                          !e.nativeEvent.isComposing &&
                          !e.metaKey
                        )
                          void childAdd();
                      }}
                    />
                    <button
                      aria-label="하위 할 일 저장"
                      disabled={!child.trim()}
                      onClick={childAdd}
                    >
                      <Check size={16} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          <div className="sf-option">
            <button
              className="sf-line"
              aria-expanded={more === "extra"}
              onClick={() => toggle("extra")}
            >
              <SlidersHorizontal size={17} />
              <b>추가 설정</b>
              <span>
                {info.pin
                  ? "오늘에 고정"
                  : x.due
                    ? label(x.due, "M/d") + " 마감"
                    : "마감일 · 우선순위"}
              </span>
              <ChevronRight size={16} />
            </button>
            {more === "extra" && (
              <div className="sf-panel sf-extra">
                <label>
                  마감일
                  <input
                    type="date"
                    value={x.due ?? ""}
                    onChange={(e) => set({ ...x, due: e.target.value || null })}
                  />
                </label>
                <label>
                  우선순위
                  <select
                    value={x.priority}
                    onChange={(e) =>
                      set({
                        ...x,
                        priority: e.target.value as Task["priority"],
                      })
                    }
                  >
                    <option value="must">높음</option>
                    <option value="should">보통</option>
                    <option value="could">낮음</option>
                  </select>
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={x.splittable ?? false}
                    onChange={(e) =>
                      set({ ...x, splittable: e.target.checked })
                    }
                  />
                  나눠서 진행 가능
                </label>

                <div className="sf-extra-actions">
                  {!dirty && actions}
                  {item.details?.repeat ? (
                    <button
                      onClick={async () => {
                        if (
                          await commit((d) => {
                            const t = d.weekly_tasks.find(
                              (t) => t.id === item.id,
                            )!;
                            (t.details!.exceptions ??= {})[date] = "skip";
                            d.schedule_blocks = d.schedule_blocks.filter(
                              (row) =>
                                row.status !== "scheduled" ||
                                row.weekly_task_id !== item.id ||
                                row.capture?.occurrence !== date,
                            );
                          }, "이번 회차를 건너뛰었어요")
                        )
                          close();
                      }}
                    >
                      <SkipForward size={16} />
                      이번만 건너뛰기
                    </button>
                  ) : (
                    <button
                      className={info.pin ? "selected" : ""}
                      onClick={() => patch({ pin: !info.pin })}
                    >
                      <Pin size={16} />
                      {info.pin ? "고정 해제" : "오늘에 고정"}
                    </button>
                  )}
                  <button
                    onClick={() => {
                      close();
                      useUI.getState().open({ kind: "goal", item });
                    }}
                  >
                    매주 목표로 전환
                  </button>
                  {x.minutes > 0 && !existing && (
                    <button
                      onClick={() =>
                        commit((d) => {
                          d.favorites.push({
                            id: uid(),
                            title: x.title,
                            duration_min: x.minutes,
                            color: item.color,
                            sort_order: d.favorites.length,
                            block_type: "task",
                          });
                        }, "즐겨찾기에 추가했어요")
                      }
                    >
                      <Star size={15} />
                      즐겨찾기
                    </button>
                  )}

                  {schedule && (
                    <button
                      onClick={() => {
                        setCleared(true);
                        patch({ at: null });
                        if (x.minutes < 0)
                          set((prev) => ({ ...prev, minutes: 0 }));
                        setMore("minutes");
                      }}
                    >
                      시작 시각 지우기
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
        {canStartAt && at !== null && (
          <ScheduledStart
            now={now}
            date={info.planned}
            at={at}
            dirty={dirty}
            disabled={busy || invalid}
            confirmEdit={confirmEdit}
            close={closeSaved}
            begin={(d, clickTime) => {
              const saved = applyEdit(d);
              return startScheduledEntry(
                d,
                saved.id,
                dirty ? today(clickTime) : date,
                at,
                clickTime,
              );
            }}
          />
        )}
        <footer className="sf-footer sf-edit-footer">
          <button
            className="icon sf-trash"
            title="휴지통으로 이동"
            aria-label="휴지통으로 이동"
            disabled={busy}
            onClick={async () => {
              if (
                item.details?.repeat &&
                !confirm("전체 반복 일정을 휴지통으로 옮길까요?")
              )
                return;
              if (
                await commit((d) => {
                  const t = d.weekly_tasks.find((t) => t.id === item.id)!;
                  if (
                    d.schedule_blocks.some(
                      (b) =>
                        b.status === "in_progress" && b.weekly_task_id === t.id,
                    )
                  )
                    throw Error("작업을 종료한 뒤 옮겨 주세요.");
                  t.details = { ...blank(), ...t.details, trashed: true };
                }, "휴지통으로 옮겼어요")
              )
                close();
            }}
          >
            <Trash2 size={16} />
          </button>

          {(onStart !== null || (dirty && info.planned === today(now))) && (
            <button
              disabled={busy || invalid}
              onClick={() => (onStart && !dirty ? onStart() : save(true))}
            >
              <Play size={15} />
              지금 시작
            </button>
          )}
          {onComplete && !dirty && (
            <button
              disabled={busy}
              aria-label={
                completeLabel === "완료" ? "할 일 완료" : completeLabel
              }
              onClick={onComplete}
            >
              <Check size={16} />
              {completeLabel}
            </button>
          )}
          <button
            className="primary"
            disabled={busy || invalid}
            onClick={() => save()}
          >
            변경 저장
          </button>
        </footer>
      </div>
    </ModalBox>
  );
}
