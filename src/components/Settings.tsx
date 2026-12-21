"use client";
import { ProgressSettings } from "./ProgressCheck";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  useSensors,
  useSensor,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Star,
  Repeat2,
  Clock3,
  Bell,
  CircleCheck,
  Moon,
  ChevronRight,
  ArrowLeft,
  Plus,
  GripVertical,
} from "lucide-react";
import { type Favorite } from "@/lib/model";
import { useUI } from "@/lib/ui";
import { clock, duration, fromClock } from "@/lib/time";
import { usePlanner } from "./Provider";
import { Actions, ModalBox, Toggle, TimeChip } from "./ui/forms";
export function Row({ children }: { children: ReactNode }) {
  return <div className="setting-row">{children}</div>;
}
function FavoriteRow({ f }: { f: Favorite }) {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
  } = useSortable({ id: f.id });
  const open = useUI((s) => s.open);
  return (
    <div
      className="favorite-row"
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <button
        ref={setActivatorNodeRef}
        className="grip"
        aria-label={f.title + " 순서 변경"}
        {...attributes}
        {...listeners}
      >
        <GripVertical size={18} />
      </button>
      <button onClick={() => open({ kind: "favorite", item: f })}>
        <i className={"dot " + f.color} />
        <b>{f.title}</b>
        <small>{duration(f.duration_min)}</small>
        <ChevronRight size={15} />
      </button>
    </div>
  );
}
export function Manage({ recurring }: { recurring: boolean }) {
  const { data, change } = usePlanner(),
    open = useUI((s) => s.open);
  const list = [...data.favorites].sort((a, b) => a.sort_order - b.sort_order);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  return (
    <section className="manage">
      <header className="row between">
        <Link href="/settings">
          <ArrowLeft /> 설정
        </Link>
        <h2>{recurring ? "반복 일정" : "즐겨찾기"} 관리</h2>
        <button
          className="primary"
          onClick={() => open({ kind: recurring ? "rule" : "favorite" })}
        >
          <Plus /> 추가
        </button>
      </header>
      <p>
        {recurring
          ? "매주 시간표에 자동으로 채워지는 기본 일정이에요"
          : "순서를 바꾸거나 항목을 눌러 수정할 수 있어요"}
      </p>
      {recurring ? (
        <div className="rule-list">
          {data.recurring_rules.map((r) => (
            <div className="card rule-row" key={r.id}>
              <button
                className="row"
                onClick={() => open({ kind: "rule", item: r })}
              >
                <i className={"dot " + r.color} />
                <span>
                  <b>{r.title}</b>
                  <small>
                    {r.days_of_week.length === 7
                      ? "매일"
                      : r.days_of_week
                          .map((x) => "일월화수목금토"[x])
                          .join("·")}{" "}
                    · {clock(r.start_min)}–{clock(r.start_min + r.duration_min)}
                  </small>
                </span>
              </button>
              <Toggle
                label={r.title}
                value={r.is_active}
                onChange={(v) =>
                  void change((d) => {
                    d.recurring_rules.find((x) => x.id === r.id)!.is_active = v;
                  })
                }
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="card favorites">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={({ active, over }) => {
              if (over && over.id !== active.id)
                void change((d) => {
                  d.favorites = arrayMove(
                    list,
                    list.findIndex((f) => f.id === active.id),
                    list.findIndex((f) => f.id === over.id),
                  ).map((f, i) => ({ ...f, sort_order: i }));
                });
            }}
          >
            <SortableContext
              items={list.map((f) => f.id)}
              strategy={verticalListSortingStrategy}
            >
              {list.map((f) => (
                <FavoriteRow key={f.id} f={f} />
              ))}
            </SortableContext>
          </DndContext>
        </div>
      )}
      <div className="note row">
        {recurring ? <Repeat2 /> : <Star />}
        {recurring
          ? "스위치를 끄면 반복 일정을 잠시 중단할 수 있어요"
          : "일정 등록 모달의 ‘즐겨찾기’ 탭에 위 순서대로 표시돼요"}
      </div>
    </section>
  );
}
export function Settings({
  extras,
  notify,
}: {
  extras?: ReactNode;
  notify?: ReactNode;
}) {
  const { data, change } = usePlanner(),
    s = data.settings,
    router = useRouter(),
    open = useUI((u) => u.open);
  return (
    <section className="settings">
      <h1>설정</h1>
      <h4>자주 쓰는 일정</h4>
      <div className="card">
        {[
          ["즐겨찾기 관리", "favorites", data.favorites.length, Star],
          ["반복 일정 관리", "recurring", data.recurring_rules.length, Repeat2],
        ].map(([t, p, n, I]) => {
          const Icon = I as typeof Star;
          return (
            <button
              className="setting-row"
              key={String(t)}
              onClick={() => router.push("/settings/" + p)}
            >
              <Icon />
              {String(t)}
              <small>{String(n)}개</small>
              <ChevronRight />
            </button>
          );
        })}
      </div>
      <h4>시간 설정</h4>
      <div className="card">
        <button className="setting-row" onClick={() => open({ kind: "hours" })}>
          <Clock3 />
          하루 활동 시간
          <small>
            {clock(s.active_start_min)} – {clock(s.active_end_min)}
          </small>
          <ChevronRight />
        </button>
      </div>
      <h4>알림</h4>
      <div className="card">
        {notify}
        <ProgressSettings />
        <Row>
          <Bell />
          일정 시작 전 알림
          <select
            aria-label="일정 시작 전 알림"
            value={s.notify_before_min}
            onChange={(e) =>
              void change((d) => {
                d.settings.notify_before_min = Number(e.target.value) as
                  | 0
                  | 5
                  | 10;
              })
            }
          >
            {[0, 5, 10].map((n) => (
              <option key={n} value={n}>
                {n ? n + "분 전" : "끄기"}
              </option>
            ))}
          </select>
        </Row>
        <Row>
          <CircleCheck />
          예정 종료 체크인
          <Toggle
            label="예정 종료 체크인"
            value={s.notify_end_checkin}
            onChange={(v) =>
              void change((d) => {
                d.settings.notify_end_checkin = v;
              })
            }
          />
        </Row>
        <Row>
          <Moon />
          이브닝 마감 알림
          <div className="evening-time">
            <TimeChip
              value={s.notify_evening_min}
              set={(v) =>
                void change((d) => {
                  d.settings.notify_evening_min = v;
                })
              }
            />
          </div>
          <Toggle
            label="이브닝 마감 알림"
            value={s.notify_evening_enabled}
            onChange={(v) =>
              void change((d) => {
                d.settings.notify_evening_enabled = v;
              })
            }
          />
        </Row>
      </div>
      {extras}
    </section>
  );
}
export function Hours() {
  const { data, change } = usePlanner(),
    close = () => useUI.getState().open(null),
    [startMin, setStartMin] = useState(data.settings.active_start_min),
    [endMin, setEndMin] = useState(data.settings.active_end_min);
  return (
    <ModalBox title="하루 활동 시간" close={close}>
      <label>
        시작
        <input
          type="time"
          value={clock(startMin)}
          onChange={(x) => setStartMin(fromClock(x.target.value))}
        />
      </label>
      <label>
        종료
        <input
          type="time"
          value={clock(endMin % 1440)}
          onChange={(x) => setEndMin(fromClock(x.target.value) || 1440)}
        />
      </label>
      <Actions
        close={close}
        disabled={!(endMin > startMin)}
        save={async () => {
          if (
            await change((d) => {
              d.settings.active_start_min = startMin;
              d.settings.active_end_min = endMin;
            })
          )
            close();
        }}
      />
    </ModalBox>
  );
}
