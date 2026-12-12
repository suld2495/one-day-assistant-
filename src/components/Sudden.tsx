"use client";
import { useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { interruptionPlan, applyInterruption } from "@/lib/day";
import { commandOutput, parseCommand } from "@/lib/ai/rules";
import { Drawer } from "vaul";
import { toast } from "sonner";
import {
  Zap,
  ChevronDown,
  ArrowUp,
  Sparkles,
  CalendarClock,
  CalendarDays,
  Inbox,
} from "lucide-react";
import {
  type Block,
  type Data,
  schema,
  makeTask,
  makeBlock,
  uid,
} from "@/lib/model";
import { today, clock, minute, plus, duration } from "@/lib/time";
import { range, freeSlot, saveBlock } from "@/lib/calendar";
import {
  applySuddenEventChanges,
  extensionEnd,
  type Move,
} from "@/lib/scheduler";
import { usePlanner, type Change } from "./Provider";
import { undoChanged } from "@/lib/undo";
import { useUI } from "@/lib/ui";
import { Actions, ModalBox, DateChip, TimeChip } from "./ui/forms";
export function applyChoices(
  d: Data,
  rows: Block[],
  event: Block | null,
  keep: string[],
  moves: Record<string, Move>,
) {
  const result = applySuddenEventChanges(rows, event, keep, moves);
  const excluded = new Set<string>();
  for (const b of result.blocks) {
    if (b.status === "excluded") excluded.add(b.id);
    saveBlock(
      d,
      excluded.has(b.id) && b.status !== "excluded" ? { ...b, id: uid() } : b,
    );
  }
  for (const b of result.backlog) {
    const linked = d.weekly_tasks.find((t) => t.id === b.weekly_task_id);
    if (linked?.activity_goal) continue;
    if (linked) {
      linked.status = "open";
      linked.rollover_count++;
    } else
      d.weekly_tasks.push({
        ...makeTask(b.title, b.end_min - b.start_min, "should", b.date),
        color: b.color,
        rollover_count: 1,
      });
  }
}
function Option({
  b,
  data,
  initial,
  close,
  save,
}: {
  b: Block;
  data: Data;
  initial?: Move;
  close: () => void;
  save: (m: Move) => void;
}) {
  const tomorrow = plus(today(), 1),
    n = b.end_min - b.start_min,
    slot = freeSlot(
      range(data, tomorrow),
      data.settings.active_start_min,
      data.settings.active_end_min,
      n,
    ),
    [mode, setMode] = useState(
      initial?.action === "backlog"
        ? 2
        : initial?.action === "move"
          ? 1
          : slot === null
            ? 1
            : 0,
    ),
    [selectedDate, setSelectedDate] = useState(
      initial?.action === "move" ? initial.date : tomorrow,
    ),
    [startMin, setStartMin] = useState(
      initial?.action === "move" ? initial.start : (slot ?? 600),
    );
  return (
    <ModalBox className="nested" title={b.title} close={close}>
      <p>{n}분 · 오늘 일정에서 제외됨</p>
      <b>이 일정을 어떻게 할까요?</b>
      <div className="option-list">
        {[CalendarClock, CalendarDays, Inbox].map((Icon, i) => (
          <button
            className={mode === i ? "selected" : ""}
            disabled={i === 0 && slot === null}
            key={i}
            onClick={() => setMode(i)}
          >
            <Icon />
            <span>
              <b>
                {
                  [
                    "내일 빈 시간으로 이동",
                    "다른 날짜 · 시간 선택",
                    "이번 주 목록에 보류",
                  ][i]
                }
              </b>
              <small>
                {
                  [
                    slot === null
                      ? "내일 빈 시간이 없어요"
                      : "추천 · " + clock(slot),
                    selectedDate + " · " + clock(startMin),
                    "날짜 없이 이번 주 할 일로 유지",
                  ][i]
                }
              </small>
            </span>
          </button>
        ))}
      </div>
      {mode === 1 && (
        <div className="row">
          <DateChip value={selectedDate} set={setSelectedDate} />
          <TimeChip value={startMin} set={setStartMin} />
        </div>
      )}
      <Actions
        close={close}
        label="선택 완료"
        disabled={mode === 1 && (startMin + n > 1440 || selectedDate < today())}
        save={() =>
          save(
            mode === 2
              ? { action: "backlog" }
              : {
                  action: "move",
                  date: mode === 0 ? tomorrow : selectedDate,
                  start: mode === 0 ? slot! : startMin,
                },
          )
        }
      />
    </ModalBox>
  );
}
export function Sudden({ mobile }: { mobile: boolean }) {
  const { data, change } = usePlanner(),
    router = useRouter(),
    path = usePathname(),
    close = () => useUI.getState().open(null),
    [day] = useState(() => today()),
    [at] = useState(() => minute()),
    remainingRows = range(data, day).filter(
      (b) =>
        b.status !== "done" && (b.end_min > at || b.status === "in_progress"),
    ),
    [remainderId] = useState(uid),
    [keep, setKeep] = useState([
      ...remainingRows.map((b) => b.id),
      remainderId,
    ]),
    [moves, setMoves] = useState<Record<string, Move>>({}),
    [optionBlock, setOptionBlock] = useState<Block | null>(null),
    [editing, setEditing] = useState(false),
    [type, setType] = useState("갑자기 일정 생김"),
    [start, setStart] = useState(at),
    [length, setLength] = useState(Math.min(60, 1440 - at)),
    [command, setCommand] = useState(""),
    [busy, setBusy] = useState(false);
  const current =
    remainingRows.find((b) => b.status === "in_progress") ??
    remainingRows.find((b) => b.start_min <= at && at < b.end_min);
  const extension = type === "지금 작업 길어짐" ? current : undefined;
  const plan =
    !extension && current?.status === "in_progress"
      ? interruptionPlan(current, at, start, remainderId)
      : null;
  const rows = remainingRows.flatMap((b) => {
    if (b.id === extension?.id) return [];
    if (b.id === plan?.running.id)
      return plan.remainder ? [plan.remainder] : [];
    return b.end_min <= start && !extension ? [] : [b];
  });
  const eventStart = plan?.stopNow ? plan.until : start;
  const end = extension
      ? extensionEnd(Math.max(at, extension.end_min), length)
      : eventStart + length,
    available = Math.max(0, data.settings.active_end_min - end),
    total = rows
      .filter((b) => keep.includes(b.id))
      .reduce((n, b) => n + b.end_min - b.start_min, 0);
  function keepOnly(ids: string[]) {
    setKeep(ids);
    setMoves(
      Object.fromEntries(
        Object.entries(moves).filter(([id]) => !ids.includes(id)),
      ),
    );
  }
  async function apply() {
    let undo: Change | undefined;
    if (
      await change((d) => {
        const before = structuredClone(d),
          event = extension
            ? { ...extension, end_min: end }
            : makeBlock(type, day, eventStart, length, "coral");
        if (type === "휴식 · 일정 줄이기") event.block_type = "rest";
        if (plan) applyInterruption(d, plan, new Date());
        applyChoices(d, rows, event, keep, moves);
        undo = undoChanged(before, schema.parse(d));
      })
    ) {
      close();
      if (plan?.stopNow && path.startsWith("/timer/")) router.replace("/today");
      toast("오늘 일정을 정리했어요", {
        duration: 5000,
        action: {
          label: "되돌리기",
          onClick: () => {
            if (undo) void change(undo);
          },
        },
      });
    }
  }
  async function send() {
    if (!command.trim() || busy) return;
    setBusy(true);
    try {
      const input = {
        text: command,
        day,
        items: rows.map(({ id, title }) => ({ id, title })),
      };
      let result = parseCommand(input);
      try {
        const response = await fetch("/api/ai/sudden-command", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Gemini-Api-Key": localStorage.getItem("haruflow.gemini") || "",
          },
          body: JSON.stringify(input),
        });
        if (response.ok) result = commandOutput.parse(await response.json());
      } catch {
        /* Keep the local preview when offline. */
      }
      if (
        !result.moves.length &&
        !result.keepIds.length &&
        !result.uncheckIds.length
      ) {
        toast("일정 이름과 원하는 동작을 입력해 주세요.");
        return;
      }
      const ids = new Set<string>(keep);
      for (const id of result.keepIds) ids.add(id);
      for (const id of result.uncheckIds) ids.delete(id);
      const updated = { ...moves };
      for (const id of ids) delete updated[id];
      for (const m of result.moves) {
        ids.delete(m.id);
        updated[m.id] =
          m.action === "defer_week"
            ? { action: "backlog" }
            : { action: "move", date: m.date, start: m.startMin };
      }
      setKeep([...ids]);
      setMoves(updated);
      toast("체크와 이동 옵션을 확인해 주세요.");
    } catch {
      toast.error("명령을 해석할 수 없어요. 체크와 옵션으로 정리해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  let cursor = end;
  const body = (
    <>
      <div className="sudden-banner row between">
        <span>
          {extension
            ? type + " · +" + length + "분"
            : type + " · " + duration(length)}
        </span>
        <button onClick={() => setEditing(!editing)}>수정</button>
      </div>
      {editing && (
        <div className="sudden-edit">
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {["갑자기 일정 생김", "지금 작업 길어짐", "휴식 · 일정 줄이기"].map(
              (t) => (
                <option key={t} disabled={t === "지금 작업 길어짐" && !current}>
                  {t}
                </option>
              ),
            )}
          </select>
          {extension ? (
            <small>
              {clock(extension.end_min)} 종료 예정 → {clock(end)}까지 연장
            </small>
          ) : (
            <TimeChip value={start} set={setStart} />
          )}
          <label className="row">
            {extension ? "추가 연장 (분)" : "소요시간 (분)"}
            <input
              type="number"
              min={1}
              max={
                extension
                  ? Math.max(1, 1440 - extension.end_min)
                  : 1440 - eventStart
              }
              value={length || ""}
              onChange={(e) => setLength(Number(e.target.value))}
            />
          </label>
        </div>
      )}
      {plan && (plan.stopNow || plan.remainder) && (
        <small>
          {plan.running.title} · {clock(plan.until)}까지{" "}
          {plan.stopNow ? "진행한 시간을 기록해요." : "타이머를 유지해요."}
          {eventStart > start &&
            " 새 일정은 " + clock(eventStart) + "에 시작해요."}
          {plan.remainder &&
            " 남은 " +
              duration(plan.remainder.end_min - plan.remainder.start_min) +
              "은 아래에서 정리할 수 있어요."}
        </small>
      )}
      {plan && start < at && (
        <small className="warning">
          진행 중인 일정이 있어요. {clock(at)} 이후로 선택해 주세요.
        </small>
      )}
      <div className="presets">
        {["필수만 남기기", "저녁 비우기", "전부 비우기"].map((t, i) => (
          <button
            key={t}
            onClick={() =>
              keepOnly(
                rows
                  .filter((b) =>
                    i === 0
                      ? data.weekly_tasks.some(
                          (x) =>
                            x.id === b.weekly_task_id && x.priority === "must",
                        )
                      : i === 1
                        ? b.start_min < 1080
                        : false,
                  )
                  .map((b) => b.id),
              )
            }
          >
            {t}
          </button>
        ))}
      </div>
      <div>
        <h3>오늘 남길 일정만 체크하세요</h3>
        <small>체크하지 않은 일정은 오늘에서 제외돼요</small>
      </div>
      <div className="sudden-list">
        {rows.map((b) => {
          const on = keep.includes(b.id),
            move = moves[b.id],
            s = Math.max(cursor, b.start_min);
          if (on) cursor = s + b.end_min - b.start_min;
          return (
            <div key={b.id} className={on ? "on" : ""}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() =>
                    keepOnly(
                      on ? keep.filter((id) => id !== b.id) : [...keep, b.id],
                    )
                  }
                />
                <b>{b.title}</b>
              </label>
              <small>{b.end_min - b.start_min}분</small>
              {on ? (
                <span>{clock(s)}</span>
              ) : (
                <button onClick={() => setOptionBlock(b)}>
                  {move?.action === "backlog"
                    ? "주간 보류"
                    : move?.action === "move"
                      ? move.date.slice(5) + " " + clock(move.start)
                      : "옵션"}
                  <ChevronDown size={13} />
                </button>
              )}
            </div>
          );
        })}
        {!rows.length && <p>오늘 남은 일정이 없어요.</p>}
      </div>
      {total > available && (
        <small className="warning">
          {duration(total - available)} 초과예요. 남길 일정을 조정할 수 있어요.
        </small>
      )}
      <form
        className="command"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <Sparkles size={16} />
        <input
          aria-label="돌발 상황 명령"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder={'예) "운동만 남기고 영어는 내일 2시로"'}
        />
        <button
          className="primary"
          aria-label="명령 전송"
          disabled={busy || !command.trim()}
        >
          <ArrowUp size={16} />
        </button>
      </form>
      <button
        className="primary wide"
        onClick={apply}
        disabled={
          (!!plan && start < at) ||
          length < 1 ||
          end > 1440 ||
          cursor > 1440 ||
          (!!extension && Math.max(at, extension.end_min) + length > 1440)
        }
      >
        이대로 적용하기
      </button>
      <small className="center">적용 후 5초 동안 되돌릴 수 있어요</small>
    </>
  );
  return (
    <>
      {mobile ? (
        <Drawer.Root
          open
          dismissible={!optionBlock}
          onOpenChange={(v) => {
            if (!v && !optionBlock) close();
          }}
        >
          <Drawer.Portal>
            <Drawer.Overlay className="veil" />
            <Drawer.Content aria-describedby={undefined} className="sheet">
              <div className="handle" />
              <div className="row between">
                <Drawer.Title asChild>
                  <h2>
                    <Zap /> 돌발 상황 정리
                  </h2>
                </Drawer.Title>
                <span className="pill">남은 가용 {duration(available)}</span>
              </div>
              {body}
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      ) : (
        <ModalBox title="돌발 상황 정리" close={close}>
          <small>남은 가용 {duration(available)}</small>
          {body}
        </ModalBox>
      )}
      {optionBlock && (
        <Option
          b={optionBlock}
          data={data}
          initial={moves[optionBlock.id]}
          close={() => setOptionBlock(null)}
          save={(m) => {
            setKeep(keep.filter((id) => id !== optionBlock.id));
            setMoves({ ...moves, [optionBlock.id]: m });
            setOptionBlock(null);
          }}
        />
      )}
    </>
  );
}
