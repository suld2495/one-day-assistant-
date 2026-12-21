"use client";
import { useId, useState, type ReactNode } from "react";
import {
  ArrowRight,
  CalendarDays,
  ChevronRight,
  Clock3,
  Hash,
  Repeat2,
  StickyNote,
  Star,
  AlertCircle,
  type LucideIcon,
} from "lucide-react";
import { usePlanner } from "./Provider";
import { DateChip } from "./ui/forms";
import { clock, fromClock, duration, plus, label, today } from "@/lib/time";
import { repeatText, nextDates, weekdays } from "@/lib/occurrences";
import type { Details } from "@/lib/model";
import type { Draft } from "@/lib/capture";
import { lengthUntil, scheduleTime } from "@/lib/schedule-time";
export function RepeatPicker({
  info,
  set,
}: {
  info: Details;
  set: (v: Partial<Details>) => void;
}) {
  const r = info.repeat;
  const apply = (repeat: string) =>
    set({ repeat, planned: info.planned || today() });
  return (
    <div className="hf-repeat">
      <select
        aria-label="반복 주기"
        value={r}
        onChange={(e) => apply(e.target.value)}
      >
        {[
          "",
          "0123456",
          "12345",
          "06",
          "month",
          "last",
          ...(!["", "0123456", "12345", "06", "month", "last"].includes(r)
            ? [r]
            : []),
        ].map((v) => (
          <option key={v} value={v}>
            {repeatText(v)}
          </option>
        ))}
      </select>
      <div>
        {[...weekdays].map((day, i) => (
          <button
            type="button"
            key={i}
            aria-pressed={r.includes(String(i))}
            onClick={() =>
              apply(
                r.includes(String(i))
                  ? r.replace(String(i), "")
                  : [...r.replace(/\D/g, ""), String(i)].sort().join(""),
              )
            }
          >
            {day}
          </button>
        ))}
      </div>
      {r && (
        <small>
          다음 일정　
          {nextDates(info, today())
            .map((d) => label(d, "M/d"))
            .join(" · ")}
        </small>
      )}
    </div>
  );
}
export function TagField({
  value,
  set,
}: {
  value: string;
  set: (s: string) => void;
}) {
  const { data } = usePlanner();
  const id = useId();
  const tags = Array.from(
    new Set(
      data.weekly_tasks
        .map((t) => (t.activity_goal ? t.title : t.details?.tag))
        .filter(Boolean),
    ),
  );
  return (
    <>
      <input
        list={id}
        aria-label="분류 이름"
        value={value}
        maxLength={60}
        onChange={(e) => set(e.target.value)}
        placeholder="분류 이름"
      />
      <datalist id={id}>
        {tags.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
    </>
  );
}

type Props = {
  input: ReactNode;
  batch: ReactNode;
  queue: ReactNode;
  count: number;
  text: string;
  draft: Draft;
  schedule: boolean;
  keep: boolean;
  more: string;
  conflict?: string;
  patch: (x: Partial<Details>) => void;
  setTitle: (s: string) => void;
  setMinutes: (n: number) => void;
  setNotes: (s: string) => void;
  toggle: (s: string) => void;
  setKeep: (v: boolean) => void;
  submit: () => void;
  asTitle: () => void;
};
export function ScheduleForm({
  input,
  text,
  draft,
  schedule,
  more,
  toggle,
  setTitle,
  setMinutes,
  setNotes,
  patch,
  keep,
  setKeep,
  submit,
  conflict,
  asTitle,
  batch,
  count,
  queue,
}: Props) {
  const { data } = usePlanner();
  const { info, minutes, goal } = draft;
  const invalid =
    !count &&
    !goal &&
    (scheduleTime(info.at, minutes).error || (schedule && info.at === null));
  const saveLabel = count
    ? count + "개 추가"
    : goal
      ? "목표 저장"
      : schedule
        ? "일정 저장"
        : "할 일 저장";
  return (
    <div className="schedule-form">
      <div className="sf-content">
        {count ? (
          batch
        ) : (
          <>
            <div className="sf-title">
              {input}
              {data.favorites.length > 0 && !text && (
                <button
                  type="button"
                  className="sf-favorites"
                  aria-expanded={more === "favorites"}
                  onClick={() => toggle("favorites")}
                >
                  <Star size={15} />
                  즐겨찾기
                </button>
              )}
            </div>
            {more === "favorites" && !text && (
              <div className="sf-templates">
                {data.favorites.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => {
                      setTitle(f.title);
                      setMinutes(f.duration_min);
                      toggle("favorites");
                    }}
                  >
                    {f.title}
                    <small>{duration(f.duration_min)}</small>
                  </button>
                ))}
              </div>
            )}
            {text.trim() && draft.title !== text.trim() && (
              <div className="sf-parsed">
                <span>
                  {draft.title
                    ? "저장할 제목 · " + draft.title
                    : "제목을 입력해 주세요."}
                </span>
                <button onClick={asTitle}>원문을 제목으로</button>
              </div>
            )}
            {goal ? (
              <div className="sf-goal">
                <b>{goal === "week" ? "이번 주 목표" : "매주 목표"}</b>{" "}
                {duration(minutes)}
              </div>
            ) : (
              <>
                <ScheduleFields
                  info={info}
                  minutes={minutes}
                  due={draft.due}
                  schedule={schedule}
                  more={more}
                  toggle={toggle}
                  conflict={conflict}
                  patch={(fields) => {
                    if (fields.notes !== undefined) setNotes(fields.notes);
                    else patch(fields);
                  }}
                  setMinutes={setMinutes}
                />
              </>
            )}
          </>
        )}
        {queue}
      </div>
      <footer className="sf-footer">
        <label className="check">
          <input
            type="checkbox"
            checked={keep}
            onChange={(e) => setKeep(e.target.checked)}
          />
          저장 후 계속 입력
        </label>
        <button
          type="button"
          className="primary"
          disabled={!!invalid || (!count && !draft.title.trim())}
          onClick={submit}
        >
          {saveLabel}
        </button>
      </footer>
    </div>
  );
}

type FieldProps = Pick<
  Props,
  "schedule" | "more" | "toggle" | "conflict" | "patch" | "setMinutes"
> & {
  info: Details;
  minutes: number;
  due?: string | null;
  series?: {
    scope: "one" | "future";
    date: string;
    set: (v: "one" | "future") => void;
  };
  block?: { repeat?: ReactNode; template?: boolean };
};
export function ScheduleFields({
  info,
  minutes,
  due,
  schedule,
  more,
  toggle,
  conflict,
  patch,
  setMinutes,
  series,
  block,
}: FieldProps) {
  const { data } = usePlanner();
  const { planned, at, tag, notes, repeat } = info;
  const day = today();
  const dateValue = planned ?? day;
  const relative =
    dateValue === day ? "오늘" : dateValue === plus(day, 1) ? "내일" : "";
  const caption =
    (relative ? relative + " · " : "") +
    label(
      dateValue,
      dateValue.slice(0, 4) === day.slice(0, 4)
        ? "M월 d일 (EEE)"
        : "yyyy년 M월 d일",
    );
  // Retain an invalid clock value so either time can be corrected in place.
  const [invalidEnd, setInvalidEnd] = useState("");
  const { error, midnight, endText } = scheduleTime(at, minutes);

  const invalid =
    error ||
    (schedule && at === null && "시작 시각을 지정해 주세요.") ||
    (block && !minutes && "종료 시각을 지정해 주세요.");
  const tags = Array.from(
    new Set(
      data.weekly_tasks
        .filter((t) => !t.details?.trashed)
        .map((t) => (t.activity_goal ? t.title : t.details?.tag))
        .filter((v): v is string => !!v),
    ),
  ).slice(0, 8);
  const row = (
    name: string,
    Icon: LucideIcon,
    title: string,
    summary: string,
    body: ReactNode,
    selected = false,
  ) => (
    <div className="sf-option">
      <button
        className="sf-line"
        type="button"
        aria-expanded={more === name}
        onClick={() => toggle(name)}
      >
        <Icon size={17} />
        <b>{title}</b>
        <span className={selected ? "has-value" : ""}>{summary}</span>
        <ChevronRight size={16} />
      </button>
      {more === name && <div className="sf-panel">{body}</div>}
    </div>
  );
  const showTime = schedule || more === "minutes";
  return (
    <>
      <div className="sf-date">
        <CalendarDays size={17} />
        <b>{block?.template ? "시작일" : "날짜"}</b>
        <DateChip
          value={dateValue}
          caption={
            planned ? caption : block?.template ? "제한 없음" : "날짜 선택"
          }
          set={(planned) => patch({ planned })}
        />
        {planned &&
          (block?.template || (!schedule && !repeat && at === null)) && (
            <button
              className="sf-clear"
              onClick={() => patch({ planned: null })}
            >
              지우기
            </button>
          )}
      </div>
      {due && <small className="sf-preview">마감일 · {label(due)}</small>}
      {!schedule && (
        <button
          className="sf-line"
          aria-expanded={more === "minutes"}
          onClick={() => toggle("minutes")}
        >
          <Clock3 size={17} />
          <b>시간</b>
          <span>
            {at === null
              ? minutes > 0
                ? "예상 " + duration(minutes)
                : "시간 미정"
              : clock(at) + (minutes > 0 ? " · " + duration(minutes) : "")}
          </span>
          <ChevronRight size={16} />
        </button>
      )}
      {showTime && (
        <div className="sf-when">
          <div className="sf-times">
            <label>
              <span>시작</span>
              <input
                aria-label="시작 시간"
                type="time"
                value={at === null ? "" : clock(at)}
                aria-invalid={schedule && at === null}
                onChange={(e) => {
                  const start = e.target.value
                    ? fromClock(e.target.value)
                    : null;
                  if (minutes < 0 && start !== null)
                    setMinutes(lengthUntil(start, invalidEnd));
                  patch({ at: start });
                }}
              />
            </label>
            <ArrowRight size={19} aria-hidden />
            <label>
              <span>종료{midnight && " · 자정"}</span>
              <input
                aria-label="종료 시간"
                type="time"
                disabled={at === null}
                aria-invalid={minutes < 0}
                value={minutes < 0 ? invalidEnd : endText}
                onChange={(e) => {
                  if (at === null) return;
                  const length = lengthUntil(at, e.target.value);
                  setInvalidEnd(length < 0 ? e.target.value : "");
                  setMinutes(length);
                }}
              />
            </label>
          </div>
          <div className="sf-length">
            <label>
              <span>소요 시간</span>
              <input
                type="number"
                inputMode="numeric"
                aria-label="소요 시간(분)"
                min="0"
                max="1440"
                placeholder={minutes < 0 ? "–" : "미정"}
                value={minutes > 0 ? minutes : ""}
                onChange={(e) =>
                  setMinutes(Math.max(0, Number(e.target.value)))
                }
              />
              분
            </label>
            <div>
              {(block ? [30, 60, 90] : [30, 60, 0]).map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={minutes === n}
                  onClick={() => setMinutes(n)}
                >
                  {n ? duration(n) : "미정"}
                </button>
              ))}
            </div>
          </div>
          {!block && at !== null && minutes === 0 && (
            <small className="sf-preview">시작 시각만 시간표에 표시해요.</small>
          )}
          {!schedule && at !== null && (
            <button
              className="sf-clear"
              onClick={() => {
                patch({ at: null });
                if (minutes < 0) setMinutes(0);
                if (more === "minutes") toggle("minutes");
              }}
            >
              시작 시각 지우기
            </button>
          )}
        </div>
      )}
      {invalid ? (
        <div className="sf-warning" role="alert">
          <AlertCircle size={16} />
          {invalid}
        </div>
      ) : conflict ? (
        <div className="sf-warning sf-conflict" role="status">
          <AlertCircle size={16} />
          <span>
            <span>‘{conflict}’</span> 일정과 시간이 겹쳐요.
          </span>
        </div>
      ) : null}
      <div className="sf-options">
        {block ? (
          block.repeat
        ) : (
          <>
            {row(
              "repeat",
              Repeat2,
              "반복",
              (repeat ? repeatText(repeat) : "안 함") +
                (series
                  ? series.scope === "one"
                    ? " · 이번만"
                    : " · 이날부터 이후"
                  : ""),
              <>
                {series && (
                  <label className="sf-scope">
                    수정 범위
                    <select
                      aria-label="수정 범위"
                      value={series.scope}
                      onChange={(e) =>
                        series.set(e.target.value === "one" ? "one" : "future")
                      }
                    >
                      <option value="one">
                        {label(series.date, "M/d")} 이번만
                      </option>
                      <option value="future">이날부터 이후</option>
                    </select>
                  </label>
                )}
                {series?.scope === "one" ? (
                  <small className="sf-preview">
                    반복 주기를 바꾸려면 ‘이날부터 이후’를 선택하세요.
                  </small>
                ) : (
                  <RepeatPicker info={info} set={patch} />
                )}
              </>,
              !!repeat,
            )}
            {repeat && more !== "repeat" && series?.scope !== "one" && (
              <small className="sf-preview">
                다음 일정 ·{" "}
                {nextDates(info, day)
                  .map((d) => label(d, "M/d"))
                  .join(" · ")}
              </small>
            )}
          </>
        )}
        {!block?.template && (
          <>
            {row(
              "tag",
              Hash,
              "분류",
              tag || "선택 안 함",
              <>
                <TagField value={tag} set={(tag) => patch({ tag })} />
                {tags.length > 0 && (
                  <div className="sf-tags">
                    {tags.map((v) => (
                      <button
                        key={v}
                        aria-pressed={v === tag}
                        onClick={() => {
                          patch({ tag: v === tag ? "" : v });
                          toggle("tag");
                        }}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                )}
              </>,
              !!tag,
            )}
            {row(
              "notes",
              StickyNote,
              "메모",
              notes || "메모 추가",
              <textarea
                aria-label="메모"
                autoFocus
                placeholder="기억할 내용을 적어 두세요"
                value={notes}
                maxLength={6000}
                onChange={(e) => patch({ notes: e.target.value })}
              />,
              !!notes,
            )}
          </>
        )}
      </div>
    </>
  );
}
