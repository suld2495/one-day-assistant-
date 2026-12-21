"use client";
import { useState, useRef, useEffect } from "react";
import {
  Plus,
  CalendarDays,
  Repeat2,
  Hash,
  ArrowUp,
  ChevronDown,
  X,
  Clock3,
} from "lucide-react";
import { toast } from "sonner";
import { usePlanner } from "./Provider";
import { useScheduleChange } from "./useScheduleChange";
import { parseLine, addEntry, checkDraft, type Draft } from "@/lib/capture";
import { type Details, uid } from "@/lib/model";
import { repeatText, nextDates, firstOccurrence } from "@/lib/occurrences";
import {
  today,
  label,
  minute,
  plus,
  clock,
  duration,
  fromClock,
} from "@/lib/time";
import { range } from "@/lib/calendar";
import { ScheduleForm, RepeatPicker, TagField } from "./ScheduleForm";
import { scheduleTime } from "@/lib/schedule-time";
import { useUI } from "@/lib/ui";

export function Composer({
  date,
  close,
  initialTime,
  initialMinutes,
  tag = "",
}: {
  date: string | null;
  close?: () => void;
  initialTime?: number;
  initialMinutes?: number;
  tag?: string;
}) {
  const { data, draftKey } = usePlanner(),
    commit = useScheduleChange(),
    open = useUI((s) => s.open);
  const key =
    draftKey +
    ".compose." +
    (date === today() ? "today" : date || "inbox") +
    "." +
    tag +
    (initialTime === undefined ? "" : ".slot." + initialTime);
  const [text, write] = useState(""),
    [ignore, setIgnore] = useState<string[]>([]),
    [more, setMore] = useState(""),
    [keep, setKeep] = useState(false),
    [custom, setCustom] = useState<Partial<Details>>({}),
    [mins, setMins] = useState<number | undefined>(),
    [notes, setNotes] = useState(""),
    [batch, setBatch] = useState<string[]>([]),
    [failed, setFailed] = useState<
      { draft: Draft; id: string; raw?: string }[][]
    >([]);
  const ref = useRef<HTMLInputElement>(null),
    composed = useRef(false);
  const day = today();
  useEffect(() => {
    try {
      write(localStorage.getItem(key) || "");
      setFailed(readQueue());
      const options = JSON.parse(
        localStorage.getItem(key + ".options") || "{}",
      );
      setCustom(options.custom ?? {});
      setNotes(options.notes ?? "");
      setMins(options.mins);
      setIgnore(options.ignore ?? []);
      setBatch(options.batch ?? []);
    } catch {}
    loaded(key);
    if (close) {
      toast.dismiss();
      ref.current?.focus();
    }
    function hot(e: KeyboardEvent) {
      if (
        e.code === "KeyN" &&
        !e.isComposing &&
        !e.metaKey &&
        !e.altKey &&
        !e.ctrlKey &&
        !document.querySelector('[role="dialog"]') &&
        !(e.target as HTMLElement)?.closest(
          "input,textarea,select,[contenteditable]",
        )
      ) {
        e.preventDefault();
        ref.current?.focus();
      }
    }
    document.addEventListener("keydown", hot);
    return () => document.removeEventListener("keydown", hot);
  }, [key]);
  const [loadedKey, loaded] = useState("");
  useEffect(() => {
    if (loadedKey !== key) return;
    try {
      localStorage.setItem(
        key + ".options",
        JSON.stringify({ custom, notes, mins, ignore, batch }),
      );
    } catch {}
  }, [custom, notes, mins, ignore, batch, key, loadedKey]);
  function readQueue(): typeof failed {
    try {
      const parsed = JSON.parse(localStorage.getItem(key + ".failed") || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return failed;
    }
  }
  function edit(v: string) {
    write(v);
    try {
      if (v) localStorage.setItem(key, v);
      else localStorage.removeItem(key);
    } catch {}
  }
  const base = parseLine(text, day, date, ignore);
  const info = {
    ...base.info,
    at: base.info.at ?? initialTime ?? null,
    tag: base.info.tag || tag,
    notes,
    ...custom,
  };
  if (base.goal) info.at = null;
  if (info.repeat || info.at !== null) info.planned ??= day;
  info.planned = firstOccurrence(info);
  const draft: Draft = {
    ...base,
    info,
    minutes: base.goal
      ? base.minutes
      : (mins ?? (base.minutes || initialMinutes || 0)),
  };
  const patch = (v: Partial<Details>) => setCustom((c) => ({ ...c, ...v }));
  const at = info.at;
  const conflict =
    !draft.goal &&
    info.planned &&
    at !== null &&
    draft.minutes > 0 &&
    range(data, info.planned).find(
      (b) => b.start_min < at + draft.minutes && b.end_min > at,
    );
  function remember(list: typeof failed) {
    setFailed(list);
    try {
      localStorage.setItem(key + ".failed", JSON.stringify(list));
    } catch {}
  }
  async function send(items: (typeof failed)[number], replace = false) {
    const x = items[0].draft;
    const msg =
      items.length > 1
        ? items.length + "개 추가했어요"
        : x.goal
          ? "주간 목표를 만들었어요"
          : x.info.planned
            ? (x.info.planned === day
                ? "오늘"
                : label(x.info.planned, "M월 d일")) + "에 추가했어요"
            : "날짜 미정으로 추가했어요";
    let queue = readQueue();
    if (!queue.some((group) => group[0].id === items[0].id))
      remember([...queue, items]);
    if (
      await commit((d) => {
        for (const item of items)
          addEntry(d, item.draft, day, item.id, replace);
      }, msg)
    ) {
      queue = readQueue();
      remember(queue.filter((group) => group[0].id !== items[0].id));
    }
  }
  function submit() {
    if (!text.trim() && !batch.length) return;
    if (
      close &&
      !batch.length &&
      !draft.goal &&
      ((initialTime !== undefined && at === null) ||
        scheduleTime(at, draft.minutes).error)
    )
      return;
    const xs = batch.length
      ? batch.map((line) => parseLine(line, day, date))
      : [draft];
    try {
      xs.forEach(checkDraft);
    } catch (e) {
      toast.error((e as Error).message);
      return;
    }
    const exists = xs.some(
      (x) =>
        x.goal &&
        data.weekly_tasks.some(
          (t) =>
            t.activity_goal &&
            t.title === x.title &&
            (!t.activity_goal.archivedFrom ||
              t.activity_goal.archivedFrom > day),
        ),
    );
    if (
      exists &&
      !confirm("같은 분류의 주간 목표가 있어요. 입력한 시간으로 변경할까요?")
    )
      return;
    if (
      !batch.length &&
      conflict &&
      !confirm("‘" + conflict.title + "’와 겹쳐요. 함께 등록할까요?")
    )
      return;
    void send(
      xs.map((draft, i) => ({ draft, id: uid(), raw: batch[i] ?? text })),
      exists,
    );
    try {
      localStorage.removeItem(key + ".options");
    } catch {}
    edit("");
    setCustom({});
    setIgnore([]);
    setMins(undefined);
    setNotes("");
    setMore("");
    setBatch([]);
    if (close && !keep) close();
    else ref.current?.focus();
  }

  useEffect(() => {
    function resume() {
      for (const list of readQueue()) void send(list);
    }
    window.addEventListener("online", resume);
    return () => window.removeEventListener("online", resume);
  }, [key]);
  const toggle = (v: string) => setMore((m) => (m === v ? "" : v));
  const titleInput = (
    <input
      ref={ref}
      autoFocus={!!close}
      aria-label={initialTime === undefined ? "할 일 입력" : "일정 제목"}
      value={text}
      maxLength={500}
      placeholder={initialTime === undefined ? "할 일 추가" : "일정 제목"}
      enterKeyHint="done"
      onChange={(e) => {
        if (!e.target.value) setIgnore([]);
        edit(e.target.value);
        if (!e.target.value && !close) {
          setIgnore([]);
          setMins(undefined);
          setCustom({});
        }
      }}
      onCompositionStart={() => (composed.current = true)}
      onCompositionEnd={() => (composed.current = false)}
      onPaste={(e) => {
        const lines = e.clipboardData
          .getData("text")
          .split(/\r?\n/)
          .map((v) => v.trim())
          .filter(Boolean);
        if (lines.length > 1) {
          e.preventDefault();
          setBatch(lines);
        }
      }}
      onKeyDown={(e) => {
        if (composed.current || e.nativeEvent.isComposing || e.keyCode === 229)
          return;
        if (e.key === "Enter") {
          e.preventDefault();
          if (e.shiftKey) setMore("notes");
          else submit();
        }
        if (e.key === "Escape") {
          if (more) {
            e.stopPropagation();
            setMore("");
          } else if (close) close();
          else ref.current?.blur();
        }
      }}
    />
  );
  const batchFields = batch.length > 0 && (
    <div className="hf-batch">
      <b>{batch.length}개로 나눠 등록</b>
      {batch.map((v, i) => (
        <input
          key={i}
          aria-label={i + 1 + "번째 할 일"}
          value={v}
          onChange={(e) =>
            setBatch(batch.map((w, j) => (i === j ? e.target.value : w)))
          }
        />
      ))}
      <button
        onClick={() => {
          edit(batch[0]);
          setNotes(batch.slice(1).join("\n"));
          setMore("notes");
          setBatch([]);
        }}
      >
        하나의 메모로
      </button>
      <button onClick={() => setBatch([])}>취소</button>
    </div>
  );
  const queueFields = failed.map((group) => (
    <div className="hf-options" key={group[0].id}>
      <small>{group[0].draft.title} · 저장 대기</small>
      <button onClick={() => send(group)}>다시 저장</button>
      <button
        onClick={() => {
          if (text) return toast.error("작성 중인 내용을 먼저 저장해 주세요.");
          if (group.length === 1) {
            const x = group[0].draft;
            edit(group[0].raw ?? x.title);
            patch(x.info);
            setNotes(x.info.notes);
            setMins(x.minutes);
          } else setBatch(group.map((g) => g.raw ?? g.draft.title));
          remember(failed.filter((g) => g !== group));
        }}
      >
        대기 해제
      </button>
    </div>
  ));
  if (close)
    return (
      <ScheduleForm
        input={titleInput}
        text={text}
        draft={draft}
        schedule={initialTime !== undefined}
        patch={patch}
        more={more}
        toggle={toggle}
        setMinutes={setMins}
        setNotes={setNotes}
        setTitle={edit}
        keep={keep}
        setKeep={setKeep}
        conflict={conflict ? conflict.title : undefined}
        asTitle={() =>
          setIgnore(["repeat", "tag", "planned", "minutes", "at", "goal"])
        }
        submit={submit}
        batch={batchFields}
        count={batch.length}
        queue={queueFields}
      />
    );
  const chips: [string, string][] = [];
  if (draft.goal)
    chips.push(["goal", draft.goal === "week" ? "이번 주 목표" : "매주 목표"]);
  if (info.planned && !draft.goal)
    chips.push([
      "planned",
      info.planned === day ? "오늘" : label(info.planned, "M/d (EEE)"),
    ]);
  if (draft.due) chips.push(["planned", label(draft.due, "M/d") + " 마감"]);
  if (at !== null) chips.push(["at", clock(at)]);
  if (draft.minutes) chips.push(["minutes", duration(draft.minutes)]);
  if (info.repeat) chips.push(["repeat", repeatText(info.repeat)]);
  if (info.tag) chips.push(["tag", "#" + info.tag]);
  return (
    <div className="hf-composer">
      <div className="hf-input">
        <Plus size={19} />
        {titleInput}
        {!text && !batch.length && <kbd>N</kbd>}
        {(text || batch.length > 0) && (
          <button
            aria-label="추가"
            className="primary hf-send"
            disabled={!text.trim() && !batch.length}
            onClick={submit}
          >
            <ArrowUp size={18} />
          </button>
        )}
      </div>
      {batchFields}
      {text && (
        <div className="hf-chips">
          {chips.map(([k, v], i) => (
            <button
              key={i}
              onClick={() => {
                setIgnore([...ignore, k]);
                if (k === "minutes") setMins(0);
                else if (k === "planned") patch({ planned: null });
                else if (k === "tag" || k === "repeat") patch({ [k]: "" });
                else if (k === "at") patch({ at: null });
              }}
            >
              {v}
              <X size={12} />
            </button>
          ))}
          {at !== null &&
            at < 720 &&
            !/오전|오후|아침|저녁/.test(text) &&
            /\d시/.test(text) && (
              <button onClick={() => patch({ at: at + 720 })}>
                오후로 변경
              </button>
            )}
          {conflict && <small>{conflict.title}와 겹침</small>}
        </div>
      )}
      <div className={"hf-tools" + (text || more ? " visible" : "")}>
        <button onClick={() => toggle("date")}>
          <CalendarDays />
          날짜
        </button>
        <button onClick={() => toggle("minutes")}>
          <Clock3 />
          시간
        </button>
        <button onClick={() => toggle("repeat")}>
          <Repeat2 />
          반복
        </button>
        <button onClick={() => toggle("tag")}>
          <Hash />
          분류
        </button>
        <button onClick={() => toggle("notes")}>
          <ChevronDown />
          메모
        </button>
        {!close && (
          <button
            onClick={() =>
              open({
                kind: "add",
                weekly: false,
                suggestTime: true,
                date: date ?? day,
                start: minute(),
                title: text || undefined,
              })
            }
          >
            즐겨찾기
          </button>
        )}
      </div>
      {info.repeat && more !== "repeat" && (
        <small className="hf-rec-preview">
          다음 일정　
          {nextDates(info, day)
            .map((d) => label(d, "M/d"))
            .join(" · ")}
        </small>
      )}
      {more === "date" && (
        <div className="hf-choices">
          <button onClick={() => patch({ planned: day })}>오늘</button>
          <button onClick={() => patch({ planned: plus(day, 1) })}>내일</button>
          {info.at === null && !info.repeat && (
            <button onClick={() => patch({ planned: null })}>날짜 미정</button>
          )}
          <input
            type="date"
            aria-label="계획 날짜"
            value={info.planned || ""}
            onChange={(e) => patch({ planned: e.target.value || null })}
          />
        </div>
      )}
      {more === "minutes" && (
        <div className="hf-choices">
          시작
          <input
            type="time"
            aria-label="시작 시간"
            value={at === null ? "" : clock(at)}
            onChange={(e) =>
              patch({ at: e.target.value ? fromClock(e.target.value) : null })
            }
          />
          <input
            type="number"
            placeholder="소요"
            min={0}
            aria-label="예상 시간"
            value={draft.minutes || ""}
            onChange={(e) => setMins(+e.target.value)}
          />
          분
        </div>
      )}
      {more === "repeat" && <RepeatPicker info={info} set={patch} />}
      {more === "tag" && (
        <TagField value={info.tag} set={(tag) => patch({ tag })} />
      )}
      {more === "notes" && (
        <textarea
          autoFocus
          placeholder="메모"
          maxLength={6000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      )}
      {queueFields}
    </div>
  );
}
