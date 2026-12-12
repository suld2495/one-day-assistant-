"use client";
import { useId, useState } from "react";
import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { type Modal, useUI } from "@/lib/ui";
import { usePlanner } from "./Provider";
import { type Color, isRestTemplate, uid, makeBlock } from "@/lib/model";
import { duration, minute, today, clock } from "@/lib/time";
import {
  freeSlot,
  range,
  saveBlock,
  occurrence,
  deleteRule,
  linkedGoal,
  activeGoals,
} from "@/lib/calendar";
import { linkTemplate } from "@/lib/goals";
import { GoalSelect } from "./Goals";
import { markBlockDone } from "@/lib/focus";
import {
  ModalBox,
  TimeChip,
  DateChip,
  Length,
  Palette,
  Days,
  Actions,
  allDays,
  weekdays,
  weekend,
} from "./ui/forms";
type Template = Extract<Modal, { kind: "favorite" | "rule" }>;
export function TemplateEditor({ m }: { m: Template }) {
  const { change, data } = usePlanner(),
    close = () => useUI.getState().open(null),
    r = m.kind === "rule" ? m.item : undefined;
  const [title, setTitle] = useState(m.item?.title || ""),
    [length, setLength] = useState(m.item?.duration_min || 60),
    [color, setColor] = useState<Color>(m.item?.color || "mint"),
    [days, setDays] = useState(r?.days_of_week || allDays),
    [start, setStart] = useState(r?.start_min ?? 540),
    [rest, setRest] = useState(m.item ? isRestTemplate(m.item) : false),
    type = m.kind === "rule" ? "ruleIds" : "favoriteIds",
    [goal, setGoal] = useState(
      linkedGoal(data, today(), type, m.item?.id ?? "")?.id ?? "",
    );
  const save = async () => {
    if (
      await change((d) => {
        const common = {
          id: m.item?.id || uid(),
          title: title.trim(),
          color,
          duration_min: length,
        };
        if (m.kind === "favorite") {
          d.favorites = d.favorites.filter((x) => x.id !== common.id);
          d.favorites.push({
            ...common,
            block_type: rest ? "rest" : "task",
            sort_order: m.item?.sort_order ?? d.favorites.length,
          });
        } else {
          d.recurring_rules = d.recurring_rules.filter(
            (x) => x.id !== common.id,
          );
          d.recurring_rules.push({
            ...common,
            days_of_week: days,
            start_min: start,
            is_active: r?.is_active ?? true,
            starts_on: r?.starts_on ?? null,
            block_type: rest ? "rest" : "task",
          });
        }
        linkTemplate(d, today(), type, common.id, rest ? "" : goal);
      })
    )
      close();
  };
  return (
    <ModalBox
      title={
        (m.kind === "rule" ? "반복 일정" : "즐겨찾기") +
        (m.item ? " 수정" : " 추가")
      }
      close={close}
    >
      <input
        aria-label="제목"
        placeholder="일정 제목"
        maxLength={180}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      {m.kind === "rule" && (
        <>
          <Days value={days} set={setDays} />
          <div className="row between">
            <b>시작 시간</b>
            <TimeChip value={start} set={setStart} />
          </div>
        </>
      )}
      <Length
        n={length}
        set={setLength}
        label={m.kind === "rule" ? "소요시간" : "기본 소요시간"}
      />
      <label className="check">
        <input
          type="checkbox"
          checked={rest}
          onChange={(e) => setRest(e.target.checked)}
        />
        수면 · 휴식으로 분류
      </label>
      {!rest && <GoalSelect date={today()} value={goal} set={setGoal} />}
      <Palette value={color} set={setColor} />
      {m.item && m.kind === "favorite" && (
        <button
          className="text-btn"
          onClick={async () => {
            if (
              await change((d) => {
                d.favorites = d.favorites.filter((f) => f.id !== m.item!.id);
              })
            )
              close();
          }}
        >
          즐겨찾기 삭제
        </button>
      )}
      {m.item && m.kind === "rule" && (
        <button
          className="text-btn"
          onClick={async () => {
            if (
              await change((d) => {
                deleteRule(d, m.item!.id);
              })
            ) {
              close();
              toast("반복 일정을 삭제했어요");
            }
          }}
        >
          반복 일정 삭제
        </button>
      )}
      <Actions
        close={close}
        save={save}
        disabled={
          !title.trim() ||
          length < 1 ||
          length > 1440 ||
          (m.kind === "rule" && (!days.length || start + length > 1440))
        }
      />
    </ModalBox>
  );
}
export function AddSchedule({
  m,
  now,
}: {
  m: Extract<Modal, { kind: "add" }>;
  now: Date;
}) {
  const repeatId = useId();
  const { data, change } = usePlanner(),
    router = useRouter(),
    close = () => useUI.getState().open(null);
  const [direct, setDirect] = useState(!!m.title || !data.favorites.length),
    [goal, setGoal] = useState<string | undefined>(),
    [rest, setRest] = useState(false),
    [date, setDate] = useState(m.date),
    [manualStart, setStart] = useState<number | undefined>(
      m.suggestTime ? undefined : m.start,
    ),
    [customLength, setCustomLength] = useState<number | undefined>(),
    [title, setTitle] = useState(m.title || ""),
    [length, setLength] = useState(m.length || 60),
    [favoriteId, setFavoriteId] = useState(""),
    [repeat, setRepeat] = useState("반복 안 함"),
    [days, setDays] = useState(allDays),
    [saveFavorite, setSaveFavorite] = useState(false),
    [registerCompleted, setRegisterCompleted] = useState(true);
  const favorites = [...data.favorites].sort(
      (a, b) => a.sort_order - b.sort_order,
    ),
    chosen = favorites.find((f) => f.id === favoriteId),
    n = direct
      ? length
      : (customLength ?? m.length ?? chosen?.duration_min ?? 60),
    rows = range(data, date),
    earliest =
      date === today(now) ? minute(now) : data.settings.active_start_min,
    suggested =
      freeSlot(rows, earliest, data.settings.active_end_min, n) ??
      freeSlot(rows, earliest, 1440, n),
    start = manualStart ?? suggested ?? earliest,
    overlap = rows.find((b) => b.start_min < start + n && b.end_min > start),
    t = direct ? title : chosen?.title || "",
    linked =
      goal ??
      (direct
        ? ""
        : (linkedGoal(data, date, "favoriteIds", favoriteId)?.id ?? "")),
    goalId =
      !rest && activeGoals(data, date).some((t) => t.id === linked)
        ? linked
        : "";
  const isPastSlot = (at: Date) => {
    const day = today(at);
    return date < day || (date === day && start + n <= minute(at));
  };
  const showCompleted = isPastSlot(now);
  async function save() {
    if (start + n > 1440) {
      toast.error("종료 시각이 자정을 넘어요.");
      return;
    }
    if (
      await change((d) => {
        const b = makeBlock(
          t.trim(),
          date,
          start,
          n,
          direct ? "gold" : chosen?.color,
        );
        b.block_type = rest ? "rest" : "task";
        let entry = b;
        if (direct && repeat !== "반복 안 함") {
          const r = {
            id: uid(),
            title: b.title,
            color: b.color,
            start_min: start,
            duration_min: n,
            is_active: true,
            starts_on: date,
            block_type: b.block_type,
            days_of_week:
              repeat === "매일"
                ? allDays
                : repeat === "평일"
                  ? weekdays
                  : repeat === "주말"
                    ? weekend
                    : days,
          };
          d.recurring_rules.push(r);
          if (goalId) linkTemplate(d, date, "ruleIds", r.id, goalId);
          if (r.days_of_week.includes(new Date(date + "T12:00:00").getDay()))
            entry = occurrence(r, date);
        }
        entry.weekly_task_id = goalId || null;
        if (registerCompleted && showCompleted && isPastSlot(new Date()))
          markBlockDone(d, entry);
        else saveBlock(d, entry);
        if (direct && saveFavorite) {
          const id = uid();
          if (goalId) linkTemplate(d, date, "favoriteIds", id, goalId);
          d.favorites.push({
            id,
            title: b.title,
            duration_min: n,
            color: b.color,
            block_type: b.block_type,
            sort_order: d.favorites.length,
          });
        }
      })
    ) {
      close();
      toast.success("일정을 등록했어요");
    }
  }
  return (
    <ModalBox title="일정 등록" close={close}>
      <div className="row date-chips">
        {m.weekly ? (
          <DateChip value={date} set={setDate} />
        ) : (
          <span>{date === today() ? "오늘" : date}</span>
        )}
        <TimeChip value={start} set={setStart} />
        {(direct || chosen) && (
          <small>
            {start + n <= 1440 ? "→ " + clock(start + n) : "자정을 넘어요"}
          </small>
        )}
      </div>
      <div className="segments">
        {["즐겨찾기", "직접 등록"].map((s, i) => (
          <button
            key={s}
            className={direct === !!i ? "primary" : ""}
            aria-pressed={direct === !!i}
            onClick={() => {
              if (direct !== !!i) {
                setDirect(!!i);
                setGoal(undefined);
                setRest(false);
              }
            }}
          >
            {s}
          </button>
        ))}
      </div>
      {direct ? (
        <>
          <input
            aria-label="일정 제목"
            placeholder="일정 제목"
            maxLength={180}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Length n={length} set={setLength} />
          <div className="row between">
            <label htmlFor={repeatId}>반복</label>
            <Select.Root value={repeat} onValueChange={setRepeat}>
              <Select.Trigger id={repeatId} className="repeat-trigger">
                <Select.Value />
                <Select.Icon asChild>
                  <ChevronDown size={16} />
                </Select.Icon>
              </Select.Trigger>
              <Select.Portal>
                <Select.Content
                  className="repeat-menu"
                  position="popper"
                  align="end"
                  sideOffset={4}
                  collisionPadding={8}
                >
                  <Select.Viewport>
                    {["반복 안 함", "매일", "평일", "주말", "요일 선택"].map(
                      (option) => (
                        <Select.Item
                          key={option}
                          value={option}
                          className="repeat-option"
                        >
                          <Select.ItemText>{option}</Select.ItemText>
                          <Select.ItemIndicator>
                            <Check size={16} />
                          </Select.ItemIndicator>
                        </Select.Item>
                      ),
                    )}
                  </Select.Viewport>
                </Select.Content>
              </Select.Portal>
            </Select.Root>
          </div>
          {repeat === "요일 선택" && <Days value={days} set={setDays} />}
          <label className="check">
            <input
              type="checkbox"
              checked={saveFavorite}
              onChange={(e) => setSaveFavorite(e.target.checked)}
            />
            이 일정 즐겨찾기에도 저장
          </label>
        </>
      ) : (
        <>
          <div className="row between small">
            <b>자주 하는 일정 ({favorites.length})</b>
            <button
              className="text-btn"
              onClick={() => {
                close();
                router.push("/settings/favorites");
              }}
            >
              편집
            </button>
          </div>
          <div className="fav-list">
            {favorites.map((f) => (
              <button
                className={"row " + (favoriteId === f.id ? "selected" : "")}
                key={f.id}
                aria-pressed={favoriteId === f.id}
                onClick={() => {
                  setFavoriteId(f.id);
                  setCustomLength(undefined);
                  setGoal(undefined);
                  setRest(isRestTemplate(f));
                }}
              >
                <i className={"dot " + f.color} />
                <b>{f.title}</b>
                <small>{duration(f.duration_min)}</small>
              </button>
            ))}
            {!favorites.length && <p>편집에서 즐겨찾기를 추가해 주세요.</p>}
          </div>
        </>
      )}
      {!direct &&
        chosen &&
        (customLength !== undefined || start + n > 1440 ? (
          <Length n={n} set={setCustomLength} />
        ) : (
          <button className="text-btn" onClick={() => setCustomLength(n)}>
            {duration(n)} · 소요시간 변경
          </button>
        ))}
      {(direct || chosen) && overlap && (
        <div className="row between conflict">
          <small>{overlap.title} 일정과 겹쳐요.</small>
          {suggested !== null && (
            <button onClick={() => setStart(suggested)}>
              {clock(suggested)}로 변경
            </button>
          )}
        </div>
      )}
      {(direct || chosen) &&
        !overlap &&
        start + n <= 1440 &&
        start + n > data.settings.active_end_min && (
          <small>
            활동 종료 시각인 {clock(data.settings.active_end_min)}을 넘겨요.
          </small>
        )}
      {(direct || chosen) && (
        <label className="check">
          <input
            type="checkbox"
            checked={rest}
            onChange={(e) => setRest(e.target.checked)}
          />
          수면 · 휴식으로 분류
        </label>
      )}
      {!rest && (direct || chosen) && (
        <GoalSelect date={date} value={goalId} set={setGoal} />
      )}
      {showCompleted && (
        <label className="check">
          <input
            type="checkbox"
            checked={registerCompleted}
            onChange={(event) => setRegisterCompleted(event.target.checked)}
          />
          완료된 일정으로 바로 등록
        </label>
      )}
      <Actions
        close={close}
        save={save}
        label={overlap && t ? "겹쳐서 등록" : "일정 등록"}
        disabled={
          !t.trim() ||
          !Number.isInteger(n) ||
          n < 1 ||
          start + n > 1440 ||
          (direct && repeat === "요일 선택" && !days.length)
        }
      />
    </ModalBox>
  );
}
