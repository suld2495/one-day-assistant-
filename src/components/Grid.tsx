"use client";
import { taskDragProps } from "@/lib/grid-gesture";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  useDraggable,
  type DragEndEvent,
  type Modifier,
  type DropAnimation,
} from "@dnd-kit/core";
import { Repeat2, Check, Play } from "lucide-react";
import { type Block, type Task, makeBlock } from "@/lib/model";
import { range, moveBlock, saveBlock } from "@/lib/calendar";
import { clock, minute, today, label, timetableStart } from "@/lib/time";
import { useUI } from "@/lib/ui";
import { weeklyProgress, placementLength } from "@/lib/goals";
import { useGridTouch } from "./useGridTouch";
import { useScheduleChange } from "./useScheduleChange";
import { usePlanner } from "./Provider";
import { dayLanes, daySlot, type DayPoint, type Lane } from "@/lib/day-layout";
function laneStyle(lane?: Lane) {
  if (!lane || lane.count <= 1) return;
  return {
    left: "calc(" + (lane.index * 100) / lane.count + "% + 4px)",
    right:
      "calc(" + ((lane.count - lane.index - 1) * 100) / lane.count + "% + 3px)",
  };
}
function BlockLabel({ b }: { b: Block }) {
  return (
    <>
      <b>
        {b.status === "done" && <Check size={13} />} {b.title}{" "}
        {b.recurring_rule_id && <Repeat2 size={12} />}
      </b>
      <small>
        {b.capture?.stopwatch
          ? "스톱워치"
          : clock(b.start_min) + "–" + clock(b.end_min)}
      </small>
    </>
  );
}
function Tile({
  mobile,
  b,
  unit,
  current,
  onResize,
  settling,
  nextStart,
  lane,
  onStart,
  onOpen,
}: {
  mobile: boolean;
  b: Block;
  unit: number;
  current: boolean;
  onResize: (b: Block, end: number) => Promise<boolean>;
  settling: boolean;
  nextStart: number;
  lane?: Lane;
  onStart?: (b: Block) => void;
  onOpen?: (b: Block) => void;
}) {
  const [previewEnd, setPreviewEnd] = useState<number | null>(null);
  const resizeGesture = useRef<{
    pointerId: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const editable = !mobile && b.status === "scheduled";
  const canDrag = editable && !settling && previewEnd === null;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
      id: b.id,
      data: b,
      disabled: !canDrag,
    }),
    open = useUI((s) => s.open);
  const end = previewEnd ?? b.end_min;
  const playable =
    onStart &&
    b.status === "scheduled" &&
    b.block_type === "task" &&
    (end - b.start_min) * unit >= 33 &&
    (lane?.count ?? 1) <= 2;
  const show = () => (onOpen ? onOpen(b) : open({ kind: "detail", block: b }));

  function relativeY(event: PointerEvent<HTMLButtonElement>) {
    return (
      event.clientY -
      event.currentTarget.parentElement!.getBoundingClientRect().top
    );
  }

  function resizeEnd(
    event: PointerEvent<HTMLButtonElement>,
    gesture: NonNullable<typeof resizeGesture.current>,
  ) {
    const delta = relativeY(event) - gesture.startY;
    if (!gesture.moved && Math.abs(delta) < 4) return null;

    const firstEnd = Math.ceil((b.start_min + 1) / 15) * 15;
    const snappedEnd = Math.round((b.end_min + delta / unit) / 15) * 15;
    return Math.min(1440, Math.max(firstEnd, snappedEnd));
  }

  function cancelResize(event: PointerEvent<HTMLButtonElement>) {
    if (resizeGesture.current?.pointerId !== event.pointerId) return;
    resizeGesture.current = null;
    setPreviewEnd(null);
  }

  return (
    <div
      ref={setNodeRef}
      className={[
        "tile",
        playable ? "has-play" : "",
        lane && lane.count > 1 ? "shared-tile" : "",
        (end - b.start_min) * unit >= 50 ? "tall-tile" : "",
        (end - b.start_min) * unit < 25 ? "short-tile" : "",
        (end - b.start_min) * unit < 19 && (nextStart - b.start_min) * unit < 21
          ? "thin-tile"
          : "",
        b.color,
        b.status,
        current ? "current" : "",
        isDragging ? "dragging" : "",
        previewEnd !== null ? "resizing" : "",
      ].join(" ")}
      style={{
        ...laneStyle(lane),
        top: b.start_min * unit,
        height: Math.max(
          4,
          Math.min(24, (nextStart - b.start_min) * unit - 2),
          (end - b.start_min) * unit - 2,
        ),
        opacity: isDragging || settling ? 0 : undefined,
        pointerEvents: settling ? "none" : undefined,
      }}
    >
      <button
        {...(canDrag ? attributes : undefined)}
        {...(canDrag ? listeners : undefined)}
        className="tile-body"
        aria-label={
          b.title + " " + clock(b.start_min) + " – " + clock(end) + " 상세"
        }
        onClick={show}
      >
        <BlockLabel b={previewEnd === null ? b : { ...b, end_min: end }} />
      </button>
      {playable && (
        <button
          className="hf-tile-play"
          aria-label={b.title + " 시작"}
          onClick={() => onStart(b)}
        >
          <Play size={14} fill="currentColor" />
        </button>
      )}
      {previewEnd !== null && (
        <small className="resize-preview" aria-hidden="true">
          {clock(end)}
        </small>
      )}
      {editable && (
        <button
          className="resize"
          aria-label={b.title + " 소요시간 조절"}
          onPointerDown={(e) => {
            if (e.button !== 0 || !e.isPrimary || !canDrag || isDragging)
              return;
            resizeGesture.current = {
              pointerId: e.pointerId,
              startY: relativeY(e),
              moved: false,
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const gesture = resizeGesture.current;
            if (gesture?.pointerId !== e.pointerId) return;
            const nextEnd = resizeEnd(e, gesture);
            if (nextEnd === null) return;
            gesture.moved = true;
            setPreviewEnd(nextEnd);
          }}
          onPointerUp={async (e) => {
            const gesture = resizeGesture.current;
            if (gesture?.pointerId !== e.pointerId) return;
            resizeGesture.current = null;
            const nextEnd = resizeEnd(e, gesture);
            if (nextEnd === null) show();
            else if (nextEnd !== b.end_min) {
              setPreviewEnd(nextEnd);
              await onResize(b, nextEnd);
            }
            setPreviewEnd(null);
          }}
          onPointerCancel={cancelResize}
          onLostPointerCapture={cancelResize}
          onClick={(e) => {
            if (e.detail === 0 && canDrag) open({ kind: "detail", block: b });
          }}
        />
      )}
    </div>
  );
}
export function TimetableGrid({
  mobile,
  dates,
  single = false,
  jumpToNow = 0,
  now,
  swipe,
  selectedDate,
  points = [],
  onPoint,
  onPlace,
  onStart,
  onOpen,
}: {
  mobile: boolean;
  dates: string[];
  single?: boolean;
  jumpToNow?: number;
  now: Date;
  selectedDate?: string;
  points?: DayPoint[];
  onPoint?: (t: Task) => void;
  onPlace?: (taskId: string, start: number) => void;
  onStart?: (b: Block) => void;
  onOpen?: (b: Block) => void;
  swipe?: (dir: number) => void;
}) {
  const { data } = usePlanner(),
    open = useUI((s) => s.open),
    scroller = useRef<HTMLDivElement>(null),
    cols = useRef<HTMLDivElement>(null),
    gesture = useRef<{
      date: string;
      min: number;
      x: number;
      y: number;
    } | null>(null);
  const [height, setHeight] = useState(540);
  const [dragging, setDragging] = useState<Block | null>(null);
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const drop = useRef<{
    x: number;
    y: number;
    scrollTop: number;
    commit: () => Promise<boolean>;
  } | null>(null);
  // Cancel any pending desktop gesture when crossing the layout breakpoint.
  useLayoutEffect(() => {
    gesture.current = null;
    drop.current = null;
    setDragging(null);
    setSettlingId(null);
  }, [mobile]);
  const animateDrop: DropAnimation = async ({
    active,
    dragOverlay,
    transform,
  }) => {
    const destination = drop.current;
    if (destination && scroller.current)
      scroller.current.scrollTop = destination.scrollTop;
    const x = destination?.x ?? active.rect.left;
    const y = destination?.y ?? active.rect.top;
    const animation = dragOverlay.node.animate(
      [
        { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` },
        {
          transform: `translate3d(${transform.x + x - dragOverlay.rect.left}px, ${transform.y + y - dragOverlay.rect.top}px, 0)`,
        },
      ],
      {
        duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? 0
          : 240,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "forwards",
      },
    );
    await animation.finished.catch(() => {});
    if (drop.current === destination) await destination?.commit();
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
    if (drop.current === destination) {
      drop.current = null;
      setSettlingId(null);
    }
  };
  const visibleHours = single
    ? Math.max(5, Math.min(10, Math.round(height / 60)))
    : 6;
  const unit = height / (visibleHours * 60);
  const key = dates.join(",");
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      if (el.clientHeight > 0) setHeight(el.clientHeight);
    };
    measure();
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  // Follow the clock only while the grid is still where we placed it.
  const nowMin = minute(now);
  const viewport = useRef<{
    key: string;
    unit: number;
    jump: number;
    anchor: number;
    hours: number;
    following: boolean;
  } | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const last = viewport.current;
    let anchor = last?.anchor ?? 0;
    if (
      !last ||
      key !== last.key ||
      jumpToNow !== last.jump ||
      (single &&
        (last.unit !== unit ||
          last.hours !== visibleHours ||
          nowMin >= anchor + (visibleHours - 1) * 60) &&
        last.following)
    ) {
      anchor = timetableStart(nowMin, single, visibleHours);
      el.scrollTop = anchor * unit;
    } else if (last.unit !== unit) {
      el.scrollTop = (el.scrollTop / last.unit) * unit;
    }
    viewport.current = {
      key,
      unit,
      jump: jumpToNow,
      anchor,
      hours: visibleHours,
      following: Math.abs(el.scrollTop - anchor * unit) < 2,
    };
  }, [key, unit, jumpToNow, nowMin, single, visibleHours]);
  const sensors = useSensors(
      useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
    ),
    rows = range(data, dates[0], dates[dates.length - 1]);
  const commit = useScheduleChange();
  const resize = (b: Block, end: number) =>
    commit(
      (d) => {
        const current = range(d, b.date).find((row) => row.id === b.id);
        if (
          current?.status !== "scheduled" ||
          current.start_min !== b.start_min ||
          current.end_min !== b.end_min
        )
          throw Error("일정 시간이 변경됐어요. 다시 조절해 주세요.");
        moveBlock(d, current, b.date, b.start_min, end - b.start_min);
      },
      clock(end) + " 종료로 변경했어요",
    );
  const keepVisible: Modifier = ({ transform, draggingNodeRect }) => {
    if (!draggingNodeRect || !cols.current || !scroller.current)
      return transform;
    const columns = cols.current.getBoundingClientRect();
    const viewport = scroller.current.getBoundingClientRect();
    const left = columns.left - draggingNodeRect.left;
    const right = columns.right - draggingNodeRect.right;
    const top = viewport.top - draggingNodeRect.top;
    const bottom =
      viewport.bottom -
      draggingNodeRect.top -
      Math.min(draggingNodeRect.height, viewport.height);
    return {
      ...transform,
      x: Math.max(left, Math.min(right, transform.x)),
      y: Math.max(top, Math.min(bottom, transform.y)),
    };
  };
  const drag = (e: DragEndEvent) => {
    setDragging(null);
    const b = e.active.data.current as Block;
    if (mobile || !b || !cols.current) return;
    const i = dates.indexOf(b.date),
      length = b.end_min - b.start_min;
    const j = Math.max(
      0,
      Math.min(
        dates.length - 1,
        i + Math.round(e.delta.x / (cols.current.clientWidth / dates.length)),
      ),
    );
    const start = Math.max(
      0,
      Math.min(
        Math.floor((1440 - length) / 15) * 15,
        Math.round((b.start_min + e.delta.y / unit) / 15) * 15,
      ),
    );
    const column = cols.current.children[j].getBoundingClientRect();
    const sourceColumn = cols.current.children[i].getBoundingClientRect();
    const initial = e.active.rect.current.initial;
    drop.current = {
      x: column.left + (initial ? initial.left - sourceColumn.left : 4),
      y: column.top + start * unit,
      scrollTop: scroller.current?.scrollTop ?? 0,
      commit: async () => {
        if (dates[j] === b.date && start === b.start_min) return true;
        return commit(
          (d) => {
            const current = range(d, b.date).find((row) => row.id === b.id);
            if (
              current?.status !== "scheduled" ||
              current.start_min !== b.start_min ||
              current.end_min !== b.end_min
            )
              throw Error("일정이 변경됐어요. 다시 이동해 주세요.");
            moveBlock(d, current, dates[j], start);
          },
          clock(start) + "로 옮겼어요",
        );
      },
    };
    setSettlingId(b.id);
  };
  function place(id: string, date: string, start: number) {
    if (mobile) return;
    if (onPlace) {
      onPlace(id, start);
      return;
    }
    void commit(
      (d) => {
        const t = weeklyProgress(d, date, new Date()).find(
          (t) => t.id === id && t.status === "open",
        );
        if (!t) return;
        const n = placementLength(t);
        if (
          !n ||
          start + n > 1440 ||
          date < today() ||
          (date === today() && start < minute()) ||
          range(d, date).some(
            (b) => b.start_min < start + n && b.end_min > start,
          )
        )
          throw Error("해당 시간에 배치할 수 없어요.");
        const linked = d.weekly_tasks.find((x) => x.id === t.id);
        if (
          linked?.details &&
          !linked.details.repeat &&
          !linked.activity_goal
        ) {
          linked.details.planned = date;
          linked.details.at = start;
        }
        saveBlock(d, {
          ...(linked?.details && !linked.activity_goal
            ? {
                capture: {
                  tag: linked.details.tag,
                  occurrence: date,
                },
              }
            : {}),
          ...makeBlock(t.title, date, start, n, t.color),
          weekly_task_id: t.id,
        });
      },
      clock(start) + "에 배치했어요",
    );
  }
  const preview = useGridTouch({
    mobile,
    scroller,
    columns: cols,
    dates,
    unit,
    place,
    cancelTap: () => {
      gesture.current = null;
    },
  });
  const point = (e: PointerEvent<HTMLDivElement>) =>
    Math.max(
      0,
      Math.min(
        1439,
        Math.floor(
          (e.clientY - e.currentTarget.getBoundingClientRect().top) / unit,
        ),
      ),
    );
  return (
    <div className={"timetable " + (single ? "one" : "many")}>
      <div className="gridhead" hidden={single}>
        <div />
        {dates.map((d) => (
          <div key={d} className={selectedDate === d ? "selected-day" : ""}>
            {label(d, "EEE")}{" "}
            <span className={d === today(now) ? "today-num" : ""}>
              {label(d, "d")}
            </span>
          </div>
        ))}
      </div>
      <div
        className="gridscroll"
        ref={scroller}
        onScroll={
          single
            ? (event) => {
                const state = viewport.current;
                if (
                  state &&
                  Math.abs(event.currentTarget.clientHeight - height) < 1
                )
                  state.following =
                    Math.abs(
                      event.currentTarget.scrollTop - state.anchor * state.unit,
                    ) < 2;
              }
            : undefined
        }
        tabIndex={single ? 0 : undefined}
        role={single ? "region" : undefined}
        aria-label={single ? "시간대별 일정" : undefined}
      >
        <DndContext
          key={mobile ? "mobile" : "desktop"}
          sensors={mobile ? [] : sensors}
          onDragEnd={drag}
          onDragStart={(event) =>
            setDragging(event.active.data.current as Block)
          }
          onDragCancel={(event) => {
            setSettlingId(String(event.active.id));
            setDragging(null);
          }}
          modifiers={[keepVisible]}
          autoScroll={{ canScroll: (element) => element === scroller.current }}
        >
          <div className="gridinner" style={{ height: 1440 * unit }}>
            <div className="axis">
              {Array.from({ length: 24 }, (_, i) => (
                <span key={i} style={{ top: i * 60 * unit }}>
                  {clock(i * 60)}
                </span>
              ))}
            </div>
            <div className="columns" ref={cols}>
              {dates.map((date) => {
                const daily = rows.filter((b) => b.date === date);
                const lanes = single
                  ? dayLanes(daily, points, unit)
                  : undefined;
                return (
                  <div
                    key={date}
                    className="daycol"
                    onDragOver={(e) => {
                      if (mobile) return;
                      if (
                        e.dataTransfer.types.includes(
                          "application/haruflow-task",
                        )
                      )
                        e.preventDefault();
                    }}
                    onDrop={(e) => {
                      if (mobile) return;
                      const id = e.dataTransfer.getData(
                        "application/haruflow-task",
                      );
                      if (!id) return;
                      e.preventDefault();
                      const start = Math.max(
                        0,
                        Math.min(
                          1425,
                          Math.round(
                            (e.clientY -
                              e.currentTarget.getBoundingClientRect().top) /
                              (unit * 15),
                          ) * 15,
                        ),
                      );
                      place(id, date, start);
                    }}
                    aria-label={date + " 시간표"}
                    style={{
                      backgroundSize: "100% " + 60 * unit + "px",
                    }}
                    onPointerDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      gesture.current = {
                        date,
                        min: point(e),
                        x: e.clientX,
                        y: e.clientY,
                      };
                      e.currentTarget.setPointerCapture(e.pointerId);
                    }}
                    onPointerCancel={() => {
                      gesture.current = null;
                    }}
                    onPointerUp={(e) => {
                      const g = gesture.current;
                      gesture.current = null;
                      if (!g || g.date !== date) return;
                      const dx = e.clientX - g.x;
                      const dy = e.clientY - g.y;
                      if (Math.abs(dx) > 45) {
                        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy))
                          swipe?.(dx < 0 ? 1 : -1);
                        return;
                      }
                      const end = point(e);
                      const dragged = Math.abs(dy) > 6;
                      if (mobile && dragged) return;
                      const tapStart = Math.min(
                        1425,
                        Math.round(g.min / 15) * 15,
                      );
                      if (single) {
                        const start = dragged
                          ? Math.min(
                              1425,
                              Math.floor(Math.min(g.min, end) / 15) * 15,
                            )
                          : tapStart;
                        const until = Math.min(
                          1440,
                          Math.ceil(Math.max(g.min, end) / 15) * 15,
                        );
                        const slot = daySlot(
                          start,
                          daily.find((b) => b.start_min > start)?.start_min,
                        );
                        open({
                          kind: "compose",
                          date,
                          start,
                          length: dragged
                            ? Math.max(15, until - start)
                            : slot.length,
                        });
                        return;
                      }
                      open({
                        kind: "compose",
                        date,
                        start: dragged ? Math.min(g.min, end) : tapStart,
                        length: dragged
                          ? Math.max(1, Math.abs(end - g.min))
                          : daySlot(
                              tapStart,
                              daily.find((b) => b.start_min > tapStart)
                                ?.start_min,
                            ).length,
                      });
                    }}
                  >
                    {preview?.date === date && (
                      <div
                        className="hf-drop-preview"
                        style={{
                          top: Math.min(preview.start * unit, 1440 * unit - 24),
                          height: Math.max(24, preview.length * unit),
                        }}
                      >
                        <strong>
                          {clock(preview.start)}
                          {preview.length > 0 &&
                            " – " + clock(preview.start + preview.length)}
                        </strong>
                        {preview.label}
                      </div>
                    )}
                    {daily.map((b, i) => (
                      <Tile
                        mobile={mobile}
                        lane={lanes?.get(b.id)}
                        onStart={onStart}
                        onOpen={onOpen}
                        nextStart={
                          single ? 1440 : (daily[i + 1]?.start_min ?? 1440)
                        }
                        key={b.id}
                        b={b}
                        unit={unit}
                        current={
                          b.date === today(now) &&
                          b.status === "scheduled" &&
                          b.start_min <= nowMin &&
                          nowMin < b.end_min
                        }
                        onResize={resize}
                        settling={settlingId === b.id}
                      />
                    ))}
                    {single &&
                      points.map(({ task, at }) => (
                        <button
                          className={"hf-day-point " + task.color}
                          {...taskDragProps(task, !mobile)}
                          key={task.id}
                          style={{
                            ...laneStyle(lanes?.get(task.id)),
                            top: Math.min(at * unit, 1440 * unit - 29),
                          }}
                          onClick={() => onPoint?.(task)}
                        >
                          <time>{clock(at)}</time>
                          <b>{task.title}</b>
                        </button>
                      ))}
                    {single &&
                      !points.length &&
                      daily.map((b, i) => {
                        const gap = (daily[i + 1]?.start_min ?? 0) - b.end_min;
                        return gap >= 20 &&
                          gap <= 30 &&
                          !daily.some(
                            (other) =>
                              other.start_min <= b.end_min &&
                              other.end_min > b.end_min,
                          ) ? (
                          <span
                            className="buffer"
                            key={b.id}
                            style={{ top: (b.end_min + gap / 2) * unit }}
                          >
                            여유 {gap}분
                          </span>
                        ) : null;
                      })}
                  </div>
                );
              })}
              {dates.includes(today(now)) && (
                <div className="nowline" style={{ top: nowMin * unit }}>
                  {single && (
                    <time
                      style={{
                        top:
                          Math.min(
                            1440 * unit - 12,
                            Math.max(12, nowMin * unit),
                          ) -
                          nowMin * unit,
                      }}
                    >
                      {clock(nowMin)}
                    </time>
                  )}
                </div>
              )}
            </div>
          </div>
          <DragOverlay zIndex={30} dropAnimation={animateDrop}>
            {dragging && (
              <div
                className={`tile drag-preview ${dragging.color}`}
                aria-hidden="true"
              >
                <div className="tile-body">
                  <BlockLabel b={dragging} />
                </div>
              </div>
            )}
          </DragOverlay>
        </DndContext>
      </div>
    </div>
  );
}
