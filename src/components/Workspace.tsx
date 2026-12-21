"use client";
import { taskDragProps } from "@/lib/grid-gesture";
import Link from "next/link";
import * as Popover from "@radix-ui/react-popover";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, useRef } from "react";
import {
  ArrowUpRight,
  CalendarCheck2,
  CalendarDays,
  Ellipsis,
  CheckCircle2,
  ChevronRight,
  Clock3,
  LocateFixed,
  Hash,
  GripVertical,
  Layers,
  Pin,
  Play,
  Plus,
  Search,
  Settings,
  Square,
  SquareCheck,
  Sun,
  Target,
  Trash2,
  Zap,
  Moon,
} from "lucide-react";
import { useStartEntry } from "./useStartEntry";
import { usePlanner } from "./Provider";
import { useUI } from "@/lib/ui";
import { useScheduleChange } from "./useScheduleChange";
import { useFocus } from "./Focus";
import { type Task, type Block, type Data } from "@/lib/model";
import {
  today,
  minute,
  duration,
  label,
  clock,
  plus,
  monday,
} from "@/lib/time";
import { blank, nextDates, onDay, repeatText } from "@/lib/occurrences";
import { toggleDone, updateEntry } from "@/lib/capture";
import { weeklyProgress } from "@/lib/goals";
import { dayTotals } from "@/lib/day";
import { ModalBox } from "./ui/forms";
import { Composer } from "./Composer";
import { EntryDetail } from "./EntryDetail";
import { Weekly } from "./Weekly";
import { TimetableGrid } from "./Grid";
import {
  type todoLayout,
  groupTodos,
  daySlot,
  tasksForDate,
  byTaskDate,
} from "@/lib/day-layout";

const views = [
  ["/today", "오늘", Sun],
  ["/todos", "할 일", SquareCheck],
  ["/upcoming", "다음 7일", Layers],
  ["/week", "캘린더", CalendarDays],
  ["/goals", "이번 주", Target],
  ["/completed", "완료", CheckCircle2],
  ["/trash", "휴지통", Trash2],
] as const;
const todoTabs = [
  ["/todos", "오늘", "unscheduled"],
  ["/tasks", "날짜 미정", "undated"],
] as const;
const phone = views.filter(([href]) =>
  ["/today", "/todos", "/week", "/goals"].includes(href),
);
function tags(d: Data) {
  return [
    ...new Set(
      d.weekly_tasks
        .filter((t) => !t.details?.trashed)
        .map((t) => t.details?.tag)
        .filter((x): x is string => !!x),
    ),
  ];
}
export function WorkspaceNav({ todoCount }: { todoCount: number }) {
  const { data } = usePlanner(),
    path = usePathname(),
    open = useUI((s) => s.open);
  const activePath = todoTabs.some(([href]) => href === path) ? "/todos" : path;
  return (
    <aside className="nav hf-nav">
      <Link href="/today" className="brand">
        <span>
          <CalendarCheck2 />
        </span>
        하루비서
      </Link>
      <nav className="hf-desknav">
        {views.map(([href, title, Icon]) => (
          <Link
            key={href}
            className={activePath === href ? "active" : ""}
            href={href}
          >
            <Icon />
            {title}
            {href === "/todos" && todoCount > 0 && <small>{todoCount}</small>}
          </Link>
        ))}
        {tags(data).length > 0 && <h4>분류</h4>}
        {tags(data).map((t) => (
          <Link key={t} href={"/tasks?tag=" + encodeURIComponent(t)}>
            <Hash />
            {t}
          </Link>
        ))}
      </nav>
      <nav className="hf-phonenav">
        {phone.map(([href, title, Icon]) => (
          <Link
            key={href}
            className={
              path === href ||
              (href === "/todos" &&
                !["/today", "/week", "/goals"].includes(path))
                ? "active"
                : ""
            }
            href={href}
          >
            <Icon />
            {title}
            {href === "/todos" && todoCount > 0 && (
              <small className="hf-todo-count">{todoCount}</small>
            )}
          </Link>
        ))}
      </nav>
      <div className="hf-foot">
        <button onClick={() => open({ kind: "sudden" })}>
          <Zap size={17} />
          돌발 상황
        </button>
        <Link href="/settings">
          <Settings size={17} />
          설정
        </Link>
      </div>
    </aside>
  );
}

export function ComposeSheet({
  date,
  at,
  minutes,
  close,
  tag,
}: {
  date: string | null;
  at?: number;
  minutes?: number;
  close: () => void;
  tag?: string;
}) {
  return (
    <ModalBox
      className="hf-sheet"
      title={at === undefined ? "할 일 추가" : "일정 추가"}
      close={close}
    >
      <Composer
        date={date}
        initialTime={at}
        initialMinutes={minutes}
        close={close}
        tag={tag}
      />
    </ModalBox>
  );
}
export function Workspace({
  now,
  mobile,
  todayLayout,
}: {
  now: Date;
  mobile: boolean;
  todayLayout: ReturnType<typeof todoLayout>;
}) {
  const { data } = usePlanner(),
    path = usePathname(),
    day = today(now),
    min = minute(now),
    commit = useScheduleChange(),
    open = useUI((s) => s.open),
    focus = useFocus(),
    start = useStartEntry();
  const [query, setQuery] = useState(""),
    params = useSearchParams(),
    tag = path === "/tasks" ? params.get("tag") || "" : "",
    [add, setAdd] = useState(false),
    [selected, select] = useState<{ item: Task; date: string } | null>(null),
    [bulk, setBulk] = useState<string[] | null>(null),
    [search, showSearch] = useState(false);
  const lastFocus = useRef<HTMLElement | null>(null);
  const isToday = path === "/today",
    todoTab = !tag ? todoTabs.find(([href]) => path === href) : undefined,
    forToday = isToday || path === "/todos",
    weekly = path === "/goals",
    trash = path === "/trash",
    done = path === "/completed";
  const close = () => {
    select(null);
    lastFocus.current?.focus({ preventScroll: true });
  };
  const when = forToday ? day : null;
  const title = tag
    ? "# " + tag
    : todoTab
      ? "할 일"
      : (views.find((v) => v[0] === path)?.[1] ?? "오늘");
  const { rows, points, unscheduled } = todayLayout;
  const ongoing = rows.find((b) => b.status === "in_progress");
  const [jump, jumpNow] = useState(0);
  const [placing, setPlacing] = useState(false);
  const showDay = isToday && !query && !bulk;
  const showPlacement = showDay && !mobile && placing;
  const next = rows.find((b) => b.status === "scheduled" && b.end_min > min);
  const past = rows.filter(
    (b) =>
      b.status === "scheduled" && b.end_min <= min && b.block_type !== "rest",
  );

  const gap = Math.max(
    0,
    (next?.start_min ?? data.settings.active_end_min) - min,
  );
  const totals = dayTotals(rows, now);
  const goals = weeklyProgress(data, day, now).filter((t) => t.activity_goal);
  const list = data.weekly_tasks.filter((t) => !t.activity_goal);
  const dates = Array.from({ length: 7 }, (_, i) => plus(day, i));
  const find = (t: Task) =>
    [t.title, t.details?.notes, t.details?.tag]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase());
  const groups =
    path === "/todos" && !query ? groupTodos(unscheduled, day) : null;
  const items = getItems();
  function getItems() {
    if (groups) return [...groups.untimed, ...groups.unfinished];
    if (showDay) return showPlacement ? unscheduled : [];
    if (todoTab) return todayLayout[todoTab[2]].filter(({ t }) => find(t));
    if (when && !query) return tasksForDate(data, when, day);
    return list
      .flatMap((t) => {
        const x = t.details;
        if (!find(t)) return [];
        if (trash) return x?.trashed ? [{ t, date: day }] : [];
        if (x?.trashed) return [];
        if (done) {
          if (x?.repeat)
            return Object.entries(x.exceptions || {})
              .filter(([, v]) => v === "done")
              .map(([date]) => ({ t, date }));
          return t.status === "done" ? [{ t, date: x?.planned || day }] : [];
        }
        if (t.status !== "open") return [];
        const date = x?.repeat ? nextDates(x, day, 1)[0] : x?.planned;
        if (x?.until && x.until <= day) return [];
        if (search && query) return [{ t, date: date || day }];
        if (tag) return x?.tag === tag ? [{ t, date: date || day }] : [];
        if (path === "/upcoming")
          return dates
            .filter((d) => onDay(t, d) || (!x?.planned && t.due_date === d))
            .map((date) => ({ t, date }));
        return [];
      })
      .sort(byTaskDate);
  }
  const placeTask = (id: string, at: number) => {
    const t =
      unscheduled.find((x) => x.t.id === id)?.t ??
      points.find((p) => p.task.id === id)?.task;
    if (!t || (t.details?.at === at && onDay(t, day))) return;
    if (
      t.estimated_min &&
      rows.some((b) => b.start_min < at + t.estimated_min && b.end_min > at) &&
      !confirm("다른 일정과 겹쳐요. 함께 배치할까요?")
    )
      return;
    void commit(
      (d) =>
        updateEntry(
          d,
          t,
          {
            title: t.title,
            minutes: t.estimated_min,
            goal: "",
            priority: t.priority,
            splittable: t.splittable,
            due: t.due_date,
            info: { ...blank(), ...t.details, planned: day, at },
          },
          day,
          t.details?.repeat ? "one" : "all",
        ),
      clock(at) + "에 배치했어요",
    );
  };
  const addSchedule = () => {
    const target = Math.min(1425, Math.ceil(min / 15) * 15);
    open({
      kind: "compose",
      date: day,
      ...daySlot(target, rows.find((b) => b.start_min > target)?.start_min),
    });
  };
  const completed = list.filter(
    (t) =>
      !t.details?.trashed &&
      ((t.status === "done" && t.details?.planned === day) ||
        t.details?.exceptions?.[day] === "done"),
  ).length;
  const toggleSelect = (id: string) =>
    setBulk((v) =>
      v?.includes(id) ? v.filter((i) => i !== id) : [...(v || []), id],
    );
  const edit = (t: Task, date: string) => {
    lastFocus.current = document.activeElement as HTMLElement;
    select({ item: t, date });
  };
  async function check(t: Task, date: string) {
    const children = list.filter(
      (c) =>
        c.details?.parent === t.id && !c.details.trashed && c.status === "open",
    );
    if (
      children.length &&
      !done &&
      !confirm("남은 하위 할 일도 함께 완료할까요?")
    )
      return;
    return commit(
      (d) => {
        toggleDone(d, t, date, !done);
        if (!done) for (const c of children) toggleDone(d, c, date, true);
      },
      done ? "완료를 취소했어요" : "완료했어요",
    );
  }
  const lastSelected = useRef<string | null>(null);
  const row = ({ t, date }: { t: Task; date: string }) => {
    const x = t.details,
      children = list.filter(
        (c) => c.details?.parent === t.id && !c.details.trashed,
      );
    const sub = [
      x?.planned && !when && label(date, "M/d (EEE)"),
      x?.planned && forToday && date < day && label(date, "M/d") + " 미완료",
      x?.at != null && clock(x.at),
      x?.tag && "#" + x.tag,
      x?.repeat && repeatText(x.repeat),
      children.length > 0 &&
        children.filter((c) => c.status === "done").length +
          "/" +
          children.length,
      t.due_date && label(t.due_date, "M/d") + " 마감",
    ]
      .filter(Boolean)
      .join("  ·  ");
    return (
      <div
        className={"hf-line" + (selected?.item.id === t.id ? " current" : "")}
        key={t.id + date}
      >
        {trash ? (
          <button
            className="text-btn"
            onClick={() =>
              commit((d) => {
                d.weekly_tasks.find((a) => a.id === t.id)!.details!.trashed =
                  false;
              }, "복원했어요")
            }
          >
            복원
          </button>
        ) : (
          <button
            className="hf-check"
            aria-label={
              t.title + (bulk ? " 선택" : done ? " 완료 취소" : " 완료")
            }
            onClick={() => (bulk ? toggleSelect(t.id) : check(t, date))}
          >
            {done || bulk?.includes(t.id) ? <SquareCheck /> : <Square />}
          </button>
        )}
        <button
          className="hf-text"
          {...taskDragProps(t, showDay && !mobile)}
          onClick={(e) => {
            if (e.shiftKey && lastSelected.current) {
              const i = items.findIndex((v) => v.t.id === lastSelected.current),
                j = items.findIndex((v) => v.t.id === t.id);
              if (i >= 0) {
                setBulk([
                  ...new Set(
                    items
                      .slice(Math.min(i, j), Math.max(i, j) + 1)
                      .map((v) => v.t.id),
                  ),
                ]);
                return;
              }
            }
            lastSelected.current = t.id;
            if (e.metaKey || e.ctrlKey || bulk) {
              select(null);
              toggleSelect(t.id);
            } else edit(t, date);
          }}
          disabled={trash}
        >
          {showDay && !mobile && (
            <span className="hf-grip" aria-hidden="true">
              <GripVertical size={17} />
            </span>
          )}
          <span>
            {x?.pin && <Pin size={13} />} {t.title}
          </span>
          {sub && <small>{sub}</small>}
        </button>
        {t.estimated_min > 0 && <small>{duration(t.estimated_min)}</small>}
        {!done && !trash && !bulk && (
          <button
            className="hf-play"
            aria-label={t.title + " 시작"}
            onClick={() => start(t, undefined, date)}
          >
            <Play size={16} />
          </button>
        )}
      </div>
    );
  };
  const block = (b: Block) => (
    <div key={b.id} className="hf-line hf-scheduled">
      <time>{clock(b.start_min)}</time>
      <button
        className="hf-text"
        onClick={() => open({ kind: "detail", block: b })}
      >
        {b.title}
        <small>
          {clock(b.end_min)} 종료{b.recurring_rule_id ? " · 반복" : ""}
        </small>
      </button>
      {b.block_type === "task" && (
        <button
          className="hf-play"
          aria-label={b.title + " 시작"}
          onClick={() => focus.start(b)}
        >
          <Play size={16} />
        </button>
      )}
    </div>
  );
  const panel = selected && (
    <EntryDetail
      now={now}
      key={selected.item.id + selected.date}
      item={selected.item}
      onComplete={
        showDay && selected.item.details?.at != null
          ? async () => {
              if (await check(selected.item, selected.date)) close();
            }
          : undefined
      }
      date={selected.date}
      navigate={(item) => select({ item, date: item.details?.planned ?? day })}
      close={close}
      start={(t) => start(t, undefined, selected.date)}
    />
  );
  const inputDate = tag ? null : when;
  return (
    <div className="hf-work">
      <section className={showDay ? "hf-list hf-day" : "hf-list"}>
        <header className="hf-heading">
          <div>
            <h1>{title}</h1>
            {when && <span>{label(when)}</span>}
          </div>
          <div>
            {!weekly && (
              <button
                className="icon"
                aria-label="검색"
                onClick={() => {
                  showSearch(!search);
                  setQuery("");
                }}
              >
                <Search />
              </button>
            )}
            {!weekly && !trash && !done && !showDay && (
              <button
                className="hf-select"
                onClick={() => setBulk(bulk ? null : [])}
              >
                {bulk ? "취소" : "선택"}
              </button>
            )}
            {isToday && (
              <button
                className="icon"
                aria-label="하루 정리"
                onClick={() => open({ kind: "evening" })}
              >
                <Moon />
              </button>
            )}
            <Link className="hf-settings" href="/settings" aria-label="설정">
              <Settings size={20} />
            </Link>
          </div>
        </header>
        {(todoTab || (mobile && !isToday && !weekly)) && (
          <nav className="hf-todo-tabs" aria-label="할 일 날짜">
            {todoTabs.map(([href, name, key]) => (
              <Link
                key={href}
                href={href}
                aria-current={todoTab?.[0] === href ? "page" : undefined}
              >
                {name}
                <span>{todayLayout[key].length}</span>
              </Link>
            ))}
            {mobile && (
              <Popover.Root>
                <Popover.Trigger className="icon" aria-label="할 일 더보기">
                  <Ellipsis size={20} />
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    className="hf-todo-more"
                    aria-label="다른 목록"
                    align="end"
                    sideOffset={6}
                    collisionPadding={12}
                  >
                    {views
                      .filter(([p]) =>
                        ["/upcoming", "/completed", "/trash"].includes(p),
                      )
                      .map(([p, name, Icon]) => (
                        <Popover.Close asChild key={p}>
                          <Link
                            href={p}
                            aria-current={path === p ? "page" : undefined}
                          >
                            <Icon size={17} />
                            {name}
                          </Link>
                        </Popover.Close>
                      ))}
                    {tags(data).map((t) => (
                      <Popover.Close asChild key={t}>
                        <Link
                          href={"/tasks?tag=" + encodeURIComponent(t)}
                          aria-current={tag === t ? "page" : undefined}
                        >
                          <Hash size={17} />
                          {t}
                        </Link>
                      </Popover.Close>
                    ))}
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
            )}
          </nav>
        )}
        {search && (
          <input
            autoFocus
            type="search"
            className="hf-search"
            placeholder="제목, 메모, 분류 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        {showDay && (
          <section className="hf-agenda" aria-label="오늘 시간표">
            <div className="hf-day-tools">
              <h2>
                시간표 <span>{rows.length + points.length}</span>
              </h2>
              <button
                type="button"
                onClick={() => jumpNow((n) => n + 1)}
                aria-label="현재 시각으로 이동"
              >
                <LocateFixed size={16} />
                지금
              </button>
              <button className="primary" onClick={addSchedule}>
                <Plus size={16} />
                일정 추가
              </button>
            </div>
            <TimetableGrid
              mobile={mobile}
              key={day}
              single
              dates={[day]}
              now={now}
              jumpToNow={jump}
              points={points}
              onPoint={(t) => edit(t, day)}
              onPlace={placeTask}
              onStart={(b) => focus.start(b)}
              onOpen={(b) => {
                const t = list.find((t) => t.id === b.weekly_task_id);
                if (
                  t?.details &&
                  b.status === "scheduled" &&
                  b.capture?.occurrence === day &&
                  t.details.at === b.start_min &&
                  t.estimated_min === b.end_min - b.start_min
                )
                  edit(t, day);
                else open({ kind: "detail", block: b });
              }}
            />
            {ongoing ? (
              <Link href={"/timer/" + ongoing.id} className="hf-now">
                <Clock3 size={19} />
                <b>{ongoing.title}</b>
                <span>{ongoing.paused_at ? "휴식 중" : "집중 중"}</span>
                <ChevronRight />
              </Link>
            ) : (
              next && (
                <div className="hf-now">
                  <Clock3 size={19} />
                  <b>{gap ? "다음 일정까지 " + duration(gap) : "지금"}</b>
                  <button
                    onClick={() => {
                      const t = list.find((t) => t.id === next.weekly_task_id);
                      if (t) edit(t, day);
                      else open({ kind: "detail", block: next });
                    }}
                  >
                    {clock(next.start_min)}　{next.title}
                    <ChevronRight size={15} />
                  </button>
                </div>
              )
            )}
          </section>
        )}
        <div className={showDay ? "hf-day-side" : "hf-content"}>
          {showDay && !mobile && (
            <div className="hf-place-tools">
              <button
                type="button"
                aria-expanded={showPlacement}
                onClick={() => setPlacing(!placing)}
              >
                <ChevronRight size={16} />할 일 배치{" "}
                <em>{unscheduled.length}</em>
              </button>
              <button
                type="button"
                onClick={() => setAdd(true)}
                aria-label="할 일 추가"
                title="할 일 추가"
              >
                <Plus size={18} />
              </button>
            </div>
          )}
          {!showDay && !mobile && !trash && !done && (
            <Composer key={inputDate + tag} date={inputDate} tag={tag} />
          )}
          {weekly ? (
            <Weekly now={now} />
          ) : (
            <>
              {bulk && (
                <div className="hf-bulk">
                  <b>{bulk.length}개 선택</b>
                  {[
                    "오늘",
                    "내일",
                    ...(todoTab && when ? ["날짜 미정"] : []),
                    "분류 변경",
                  ].map((v) => (
                    <button
                      key={v}
                      disabled={!bulk.length}
                      onClick={async () => {
                        const tag =
                          v === "분류 변경" ? prompt("분류 이름") : null;
                        if (v === "분류 변경" && tag === null) return;
                        if (
                          await commit((d) => {
                            for (const t of d.weekly_tasks.filter((t) =>
                              bulk.includes(t.id),
                            )) {
                              const x = (t.details ??= blank());
                              if (tag !== null) {
                                x.tag = tag.trim();
                                for (const b of d.schedule_blocks)
                                  if (
                                    b.weekly_task_id === t.id &&
                                    b.status === "scheduled"
                                  )
                                    b.capture = { ...b.capture, tag: x.tag };
                              } else {
                                if (x.repeat)
                                  throw Error(
                                    "반복 항목은 상세에서 날짜를 수정해 주세요.",
                                  );
                                if (v === "날짜 미정") {
                                  if (x.at != null)
                                    throw Error(
                                      "상세에서 시작 시각을 먼저 지워 주세요.",
                                    );
                                  x.planned = null;
                                  x.pin = false;
                                  continue;
                                }
                                d.schedule_blocks = d.schedule_blocks.filter(
                                  (b) =>
                                    !(
                                      b.status === "scheduled" &&
                                      b.capture?.occurrence &&
                                      b.weekly_task_id === t.id
                                    ),
                                );
                                x.planned = v === "오늘" ? day : plus(day, 1);
                                if (v === "내일") x.pin = false;
                                t.week_start = monday(x.planned);
                              }
                            }
                          }, "선택한 항목을 변경했어요")
                        )
                          setBulk(null);
                      }}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              )}
              {groups ? (
                <>
                  {groups.untimed.map(row)}
                  {groups.unfinished.length > 0 && (
                    <h3>
                      미완료 <em>{groups.unfinished.length}</em>
                    </h3>
                  )}
                  {groups.unfinished.map(row)}
                </>
              ) : (
                <>
                  {!showDay && (!todoTab || query) && (
                    <h3>
                      {query ? "검색 결과" : isToday ? "오늘 할 일" : title}{" "}
                      <em>{items.length}</em>
                    </h3>
                  )}
                  {items.map(row)}
                </>
              )}
              {showPlacement && !items.length && (
                <p className="hf-day-clear">배치할 할 일이 없어요.</p>
              )}
              {!showDay && !items.length && (
                <div className="hf-empty">
                  <CheckCircle2 size={28} />
                  <b>
                    {query
                      ? "검색 결과가 없어요"
                      : done || trash
                        ? "아직 항목이 없어요"
                        : forToday
                          ? completed
                            ? "시간 미정인 할 일이 없어요"
                            : "오늘 할 일을 적어 보세요"
                          : todoTab
                            ? "날짜 미정인 할 일이 없어요"
                            : "목록이 비어 있어요"}
                  </b>
                  {!mobile && !trash && !done && !query && (
                    <button
                      className="text-btn"
                      onClick={() =>
                        document
                          .querySelector<HTMLInputElement>(
                            '[aria-label="할 일 입력"]',
                          )
                          ?.focus()
                      }
                    >
                      <Plus size={16} />할 일 추가
                    </button>
                  )}
                </div>
              )}
              {showDay && (
                <>
                  {past.length > 0 && (
                    <details className="hf-past">
                      <summary>
                        <ChevronRight size={16} aria-hidden="true" />
                        지난 일정
                        <span>{past.length}건</span>
                      </summary>
                      {past.map(block)}
                    </details>
                  )}
                  <div className="hf-summary">
                    <button onClick={() => open({ kind: "evening" })}>
                      <Moon size={16} />{" "}
                      {past.length
                        ? "기록 확인 " + past.length + "건"
                        : "하루 정리"}
                      <ChevronRight size={14} />
                    </button>
                    <Link href="/completed">
                      할 일 완료 {completed}건 · 집중 {duration(totals.actual)}
                    </Link>
                  </div>
                  {goals.length > 0 && (
                    <div className="hf-mini-goals">
                      <Link href="/goals">
                        <h3>이번 주 목표</h3>
                        <ArrowUpRight size={16} />
                      </Link>
                      {goals.slice(0, 3).map((g) => (
                        <Link key={g.id} href="/goals">
                          <b>{g.title}</b>
                          <progress
                            value={g.completed_min}
                            max={g.estimated_min}
                          />
                          <span>
                            {g.remaining
                              ? duration(g.remaining) + " 남음"
                              : "달성"}
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </section>
      {panel}
      {mobile && !showDay && !trash && !done && (
        <button
          className="hf-plus"
          aria-label="빠른 추가"
          onClick={() => setAdd(true)}
        >
          <Plus />
        </button>
      )}
      {add && (
        <ComposeSheet date={inputDate} tag={tag} close={() => setAdd(false)} />
      )}
    </div>
  );
}
