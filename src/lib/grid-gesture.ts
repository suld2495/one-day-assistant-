import type { DragEvent } from "react";

// Both native drag and the long-press handler use these attributes.
export function taskDragProps(
  task: { id: string; title: string },
  enabled: boolean,
) {
  if (!enabled) return { draggable: false };
  return {
    draggable: true,
    "data-schedule-task": task.id,
    "data-task-title": task.title,
    onDragStart(event: DragEvent<HTMLButtonElement>) {
      event.dataTransfer.setData("application/haruflow-task", task.id);
      event.dataTransfer.effectAllowed = "move";
    },
  };
}
export type GridHit = { column: number; at: number };
type Bounds = { left: number; right: number; top: number; bottom: number };
export function touchTarget(
  x: number,
  y: number,
  area: Bounds,
  view: Bounds,
  count: number,
  unit: number,
): GridHit | null {
  if (
    count < 1 ||
    unit <= 0 ||
    x < area.left ||
    x >= area.right ||
    y < Math.max(area.top, view.top) ||
    y >= Math.min(area.bottom, view.bottom)
  )
    return null;
  const offset = (x - area.left) / (area.right - area.left);
  return {
    column: Math.floor(offset * count),
    at: Math.min(1425, Math.round((y - area.top) / (15 * unit)) * 15),
  };
}
export function selectedRange(first: number, last: number) {
  const start = Math.min(first, last);
  return {
    start,
    length: Math.min(1440 - start, Math.max(15, Math.abs(first - last))),
  };
}

// A tap may drift slightly. Once a vertical pan begins it owns the gesture
// even if the pointer moves back to its starting position.
export function gridPanTop(
  start: { x: number; y: number; top: number },
  x: number,
  y: number,
  active: boolean,
) {
  const dy = y - start.y;
  if (!active && (Math.abs(dy) <= 6 || Math.abs(dy) <= Math.abs(x - start.x)))
    return null;
  return start.top - dy;
}
