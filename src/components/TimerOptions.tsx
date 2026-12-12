"use client";
import { useState } from "react";
import { focusMinutesSchema, type FocusPreferences } from "@/lib/focus";
import { ModalBox } from "./ui/forms";

function MinuteInput({
  label,
  value,
  set,
}: {
  label: string;
  value: number;
  set: (value: number) => void;
}) {
  return (
    <label className="row duration-field">
      <input
        aria-label={label + " 직접 입력 (분)"}
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        required
        value={value || ""}
        onChange={(event) => set(Number(event.target.value))}
        autoFocus
      />
      <span aria-hidden="true">분</span>
    </label>
  );
}

function MinuteChoices({
  label,
  choices,
  value,
  set,
}: {
  label: string;
  choices: number[];
  value: number;
  set: (value: number) => void;
}) {
  const [custom, setCustom] = useState(!choices.includes(value));
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className="minute-choices">
        {choices.map((minutes) => (
          <button
            type="button"
            key={minutes}
            aria-pressed={!custom && value === minutes}
            className={!custom && value === minutes ? "selected" : ""}
            onClick={() => {
              set(minutes);
              setCustom(false);
            }}
          >
            {minutes}분
          </button>
        ))}
        <button
          type="button"
          aria-pressed={custom}
          className={custom ? "selected" : ""}
          onClick={() => setCustom(true)}
        >
          직접
        </button>
      </div>
      {custom && <MinuteInput label={label} value={value} set={set} />}
    </fieldset>
  );
}

export function BreakPicker({
  close,
  start,
  busy,
}: {
  close: () => void;
  start: (minutes: number | null) => void;
  busy: boolean;
}) {
  const [custom, setCustom] = useState(false);
  const [minutes, setMinutes] = useState(10);
  const valid = focusMinutesSchema.safeParse(minutes).success;
  return (
    <ModalBox title="잠시 쉬기" close={close}>
      <form
        className="timer-settings"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !busy) start(minutes);
        }}
      >
        <div className="timer-options">
          {[5, 10, 15].map((value) => (
            <button
              type="button"
              key={value}
              disabled={busy}
              onClick={() => start(value)}
            >
              {value}분
            </button>
          ))}
          <button
            type="button"
            disabled={busy}
            aria-pressed={custom}
            className={custom ? "selected" : ""}
            onClick={() => setCustom(true)}
          >
            직접
          </button>
          <button
            type="button"
            className="free-break"
            disabled={busy}
            onClick={() => start(null)}
          >
            자유 휴식
          </button>
        </div>
        {custom && (
          <>
            <MinuteInput label="휴식 시간" value={minutes} set={setMinutes} />
            <div className="actions">
              <button type="button" onClick={close}>
                취소
              </button>
              <button
                type="submit"
                className="primary"
                disabled={busy || !valid}
              >
                휴식 시작
              </button>
            </div>
          </>
        )}
      </form>
    </ModalBox>
  );
}

export function RhythmPicker({
  preferences,
  close,
  apply,
  busy,
}: {
  preferences: FocusPreferences;
  close: () => void;
  apply: (focusMinutes: number, breakMinutes: number) => void;
  busy: boolean;
}) {
  const [focusMinutes, setFocusMinutes] = useState(preferences.rhythm || 50);
  const [breakMinutes, setBreakMinutes] = useState(
    preferences.rhythmBreakMinutes,
  );
  const valid =
    focusMinutesSchema.safeParse(focusMinutes).success &&
    focusMinutesSchema.safeParse(breakMinutes).success;
  return (
    <ModalBox title="집중 리듬" close={close}>
      <form
        className="timer-settings"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !busy) apply(focusMinutes, breakMinutes);
        }}
      >
        <MinuteChoices
          label="작업 시간"
          choices={[25, 50, 60, 90]}
          value={focusMinutes}
          set={setFocusMinutes}
        />
        <MinuteChoices
          label="휴식 시간"
          choices={[5, 10, 15, 20]}
          value={breakMinutes}
          set={setBreakMinutes}
        />
        {preferences.rhythm > 0 && (
          <button
            type="button"
            className="text-btn"
            disabled={busy}
            onClick={() => apply(0, preferences.rhythmBreakMinutes)}
          >
            리듬 끄기
          </button>
        )}
        <div className="actions">
          <button type="button" onClick={close}>
            취소
          </button>
          <button type="submit" className="primary" disabled={!valid || busy}>
            적용
          </button>
        </div>
      </form>
    </ModalBox>
  );
}
