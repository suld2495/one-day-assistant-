"use client";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  gridPanTop,
  touchTarget,
  selectedRange,
  type GridHit,
} from "@/lib/grid-gesture";
import { useUI } from "@/lib/ui";

type Options = {
  mobile: boolean;
  dates: string[];
  unit: number;
  scroller: RefObject<HTMLDivElement | null>;
  columns: RefObject<HTMLDivElement | null>;
  place: (id: string, date: string, at: number) => void;
  cancelTap: () => void;
};
type Finger = {
  id: number;
  x: number;
  y: number;
  source: HTMLElement;
  taskId?: string;
  from?: GridHit;
  active: boolean;
  moved: boolean;
  direct: boolean;
};
type Preview = { date: string; start: number; length: number; label: string };

// Touch uses native scrolling, including inertia. In a narrow desktop window
// the browser doesn't pan on mouse drag, so scroll the same viewport directly.
function mobilePan(view: HTMLElement, cancelTap: () => void) {
  let start: { id: number; x: number; y: number; top: number } | null = null;
  let panning = false;
  function down(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    panning = false;
    start = null;
    if (
      e.pointerType !== "mouse" ||
      !(e.target instanceof Element) ||
      e.target === view
    )
      return;
    start = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      top: view.scrollTop,
    };
    e.target.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!start || start.id !== e.pointerId) return;
    const top = gridPanTop(start, e.clientX, e.clientY, panning);
    if (top === null) return;
    if (!panning) cancelTap();
    panning = true;
    view.scrollTop = top;
  }
  function up(e: PointerEvent) {
    move(e);
    if (start?.id === e.pointerId) start = null;
  }
  function cancel(e: PointerEvent) {
    if (start?.id === e.pointerId) start = null;
  }
  function click(e: MouseEvent) {
    if (!panning || !e.detail) return;
    panning = false;
    e.preventDefault();
    e.stopPropagation();
  }
  view.addEventListener("pointerdown", down, true);
  view.addEventListener("pointermove", move, true);
  view.addEventListener("pointerup", up, true);
  view.addEventListener("pointercancel", cancel, true);
  view.addEventListener("lostpointercapture", cancel, true);
  view.addEventListener("click", click, true);
  return () => {
    view.removeEventListener("pointerdown", down, true);
    view.removeEventListener("pointermove", move, true);
    view.removeEventListener("pointerup", up, true);
    view.removeEventListener("pointercancel", cancel, true);
    view.removeEventListener("lostpointercapture", cancel, true);
    view.removeEventListener("click", click, true);
  };
}

// A task can start outside the grid. Keep one touch session on the shared
// parent, and let Safari scroll normally until a hold or grip drag begins.
export function useGridTouch(options: Options) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const key = options.dates.join(",");
  const { mobile } = options;
  useLayoutEffect(() => {
    const { scroller, columns } = latest.current;
    const view = scroller.current,
      area = columns.current;
    if (!view || !area) return;
    if (mobile) return mobilePan(view, () => latest.current.cancelTap());
    const root = view.closest<HTMLElement>(".hf-day, .week-body");
    if (!root) return;
    let finger: Finger | null = null,
      timer = 0,
      frame = 0,
      x = 0,
      y = 0;
    function clear() {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      finger?.source.classList.remove("hf-drag-active");
      finger = null;
      setPreview(null);
    }
    function hit() {
      return touchTarget(
        x,
        y,
        area!.getBoundingClientRect(),
        view!.getBoundingClientRect(),
        latest.current.dates.length,
        latest.current.unit,
      );
    }
    function target(f: Finger): Preview | null {
      const h = hit();
      if (!h) return null;
      if (f.from) {
        const r = selectedRange(f.from.at, h.at);
        return { date: latest.current.dates[f.from.column], ...r, label: "" };
      }
      return {
        date: latest.current.dates[h.column],
        start: h.at,
        length: 0,
        label: f.source.dataset.taskTitle || "",
      };
    }
    function paint() {
      if (!finger?.active) return;
      const v = view!.getBoundingClientRect();
      const top = Math.max(0, v.top),
        bottom = Math.min(window.innerHeight, v.bottom);
      const speed = y < top + 30 ? -4 : y > bottom - 30 ? 4 : 0;
      if (finger.moved && speed && x >= v.left && x < v.right) {
        if (y >= top - 12 && y <= bottom + 12) view!.scrollTop += speed;
        else if (y < 45 || y > window.innerHeight - 55)
          window.scrollBy(0, speed);
      }
      const next = target(finger);
      setPreview((prev) =>
        prev?.start === next?.start &&
        prev?.date === next?.date &&
        prev?.length === next?.length
          ? prev
          : next,
      );
      frame = requestAnimationFrame(paint);
    }
    function activate() {
      if (!finger || finger.active) return;
      finger.active = true;
      latest.current.cancelTap();
      finger.source.classList.add("hf-drag-active");
      paint();
    }
    function begin(e: TouchEvent) {
      clear();
      if (e.touches.length !== 1 || !(e.target instanceof Element)) return;
      const source = e.target.closest<HTMLElement>("[data-schedule-task]");
      const empty =
        e.target instanceof HTMLElement && e.target.classList.contains("daycol")
          ? e.target
          : null;
      if (!source && !empty) return;
      const touch = e.touches[0];
      x = touch.clientX;
      y = touch.clientY;
      const from = empty ? hit() : undefined;
      if (empty && !from) return;
      finger = {
        id: touch.identifier,
        x,
        y,
        source: source ?? empty!,
        taskId: source?.dataset.scheduleTask,
        from: from ?? undefined,
        active: false,
        moved: false,
        direct: !!e.target.closest(".hf-grip, .hf-day-point"),
      };
      timer = window.setTimeout(activate, 300);
    }
    function move(e: TouchEvent) {
      if (!finger) return;
      const t = e.touches[0];
      if (e.touches.length !== 1 || t.identifier !== finger.id) {
        clear();
        return;
      }
      x = t.clientX;
      y = t.clientY;
      if (Math.hypot(x - finger.x, y - finger.y) > 6) {
        finger.moved = true;
        if (finger.direct) activate();
        if (!finger.active) {
          clear();
          return;
        }
      }
      if (finger.active && e.cancelable) e.preventDefault();
    }
    function end(e: TouchEvent) {
      const f = finger;
      if (!f?.active) {
        clear();
        return;
      }
      if (e.cancelable) e.preventDefault();
      const t = e.changedTouches[0];
      if (!t || t.identifier !== f.id) {
        clear();
        return;
      }
      x = t.clientX;
      y = t.clientY;
      const dest = target(f);
      clear();
      if (!dest || !f.moved) return;
      if (f.taskId) latest.current.place(f.taskId, dest.date, dest.start);
      else
        useUI.getState().open({
          kind: "compose",
          date: dest.date,
          start: dest.start,
          length: dest.length,
        });
    }
    root.addEventListener("touchstart", begin, { passive: true });
    root.addEventListener("touchmove", move, { passive: false });
    root.addEventListener("touchend", end, { passive: false });
    root.addEventListener("touchcancel", clear);
    window.addEventListener("blur", clear);
    return () => {
      root.removeEventListener("touchstart", begin);
      root.removeEventListener("touchmove", move);
      root.removeEventListener("touchend", end);
      root.removeEventListener("touchcancel", clear);
      window.removeEventListener("blur", clear);
      clear();
    };
  }, [key, mobile]);
  return preview;
}
