"use client";
import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import * as Switch from "@radix-ui/react-switch";
import { useState, type ReactNode } from "react";
import Picker from "react-mobile-picker";
import { DayPicker } from "react-day-picker";
import { ko } from "date-fns/locale";
import { motion } from "motion/react";
import { addMonths, format } from "date-fns";
import {
  X,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CalendarDays,
} from "lucide-react";
import {
  clock,
  duration,
  fromClock,
  asDate,
  dateOf,
  today,
  plus,
  label,
} from "@/lib/time";
import { colors, type Color } from "@/lib/model";
export function ModalBox({
  title,
  close,
  children,
  className = "",
  focusContainerOnOpen = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  className?: string;
  focusContainerOnOpen?: boolean;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(x) => {
        if (!x) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className={"veil " + (className === "nested" ? "nested-veil" : "")}
        />
        <Dialog.Content
          aria-describedby={undefined}
          className={"dialog " + className}
          onOpenAutoFocus={(event) => {
            if (
              focusContainerOnOpen &&
              event.currentTarget instanceof HTMLElement
            ) {
              event.preventDefault();
              event.currentTarget.focus({ preventScroll: true });
            }
          }}
        >
          <motion.div initial={{ y: 4 }} animate={{ y: 0 }}>
            <div className="row between">
              <Dialog.Title asChild>
                <h2>{title}</h2>
              </Dialog.Title>
              <Dialog.Close aria-label="닫기" className="icon">
                <X />
              </Dialog.Close>
            </div>
            {children}
          </motion.div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Actions({
  close,
  save,
  label = "저장",
  disabled = false,
}: {
  close: () => void;
  save: () => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <div className="actions">
      <button onClick={close}>취소</button>
      <button className="primary" disabled={disabled} onClick={save}>
        {label}
      </button>
    </div>
  );
}
export function Toggle({
  value,
  onChange,
  label,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <Switch.Root
      aria-label={label}
      className="switch"
      checked={value}
      onCheckedChange={onChange}
    >
      <Switch.Thumb />
    </Switch.Root>
  );
}
function Pop({
  trigger,
  children,
  open,
  setOpen,
  className = "",
}: {
  trigger: ReactNode;
  children: ReactNode;
  open: boolean;
  setOpen: (v: boolean) => void;
  className?: string;
}) {
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="chip">
        {trigger}
        <ChevronDown size={14} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          side="bottom"
          sideOffset={6}
          collisionPadding={12}
          className={"pop " + className}
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
export function TimeChip({
  value,
  set,
}: {
  value: number;
  set: (n: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [h, m] = clock(value).split(":");
  return (
    <Pop
      open={open}
      setOpen={setOpen}
      trigger={
        <>
          <Clock3 size={15} />
          {clock(value)}
        </>
      }
    >
      <Picker
        value={{ h, m }}
        height={150}
        itemHeight={36}
        wheelMode="normal"
        onChange={(v) => set(fromClock(v.h + ":" + v.m))}
      >
        {(["h", "m"] as const).map((k) => (
          <Picker.Column key={k} name={k}>
            {Array.from({ length: k === "h" ? 24 : 60 }, (_, i) =>
              String(i).padStart(2, "0"),
            ).map((n) => (
              <Picker.Item key={n} value={n}>
                {n}
                {k === "h" ? "시" : "분"}
              </Picker.Item>
            ))}
          </Picker.Column>
        ))}
      </Picker>
      <button className="primary wide" onClick={() => setOpen(false)}>
        선택 완료
      </button>
    </Pop>
  );
}
export function DateChip({
  value,
  set,
  caption,
}: {
  value: string;
  caption?: string;
  set: (s: string) => void;
}) {
  const [open, setOpen] = useState(false),
    [month, setMonth] = useState(() => dateOf(value));
  const pick = (s: string) => {
    set(s);
    setOpen(false);
  };
  return (
    <Pop
      open={open}
      setOpen={(v) => {
        if (v) setMonth(dateOf(value));
        setOpen(v);
      }}
      className="date-pop"
      trigger={
        <>
          {!caption && <CalendarDays size={15} />}
          {caption ?? label(value, "M/d (EEE)")}
        </>
      }
    >
      <div className="date-pop-head">
        <button
          className="icon"
          aria-label="이전 달"
          onClick={() => setMonth(addMonths(month, -1))}
        >
          <ChevronLeft size={16} />
        </button>
        <b aria-live="polite">{format(month, "yyyy년 M월")}</b>
        <button
          className="icon"
          aria-label="다음 달"
          onClick={() => setMonth(addMonths(month, 1))}
        >
          <ChevronRight size={16} />
        </button>
        <span className="date-quick">
          <button onClick={() => pick(today())}>오늘</button>
          <button onClick={() => pick(plus(today(), 1))}>내일</button>
        </span>
      </div>
      <DayPicker
        mode="single"
        hideNavigation
        month={month}
        onMonthChange={setMonth}
        selected={dateOf(value)}
        today={dateOf(today())}
        onSelect={(d) => d && pick(asDate(d))}
        locale={ko}
        weekStartsOn={0}
      />
    </Pop>
  );
}
export function Length({
  n,
  set,
  label = "소요시간",
}: {
  n: number;
  set: (n: number) => void;
  label?: string;
}) {
  const choices = [15, 30, 60, 90, 120];
  const [custom, setCustom] = useState(!choices.includes(n));
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className="lengths">
        {choices.map((v) => (
          <button
            key={v}
            aria-pressed={!custom && v === n}
            className={!custom && v === n ? "primary" : ""}
            onClick={() => {
              set(v);
              setCustom(false);
            }}
          >
            {duration(v)}
          </button>
        ))}
        <button
          aria-pressed={custom}
          className={custom ? "selected" : ""}
          onClick={() => setCustom(true)}
        >
          직접
        </button>
      </div>
      {custom && (
        <label className="row duration-field">
          <input
            aria-label={`직접 입력할 ${label} (분)`}
            type="number"
            inputMode="numeric"
            min={1}
            max={1440}
            value={n || ""}
            onChange={(e) => set(Number(e.target.value))}
          />
          <span aria-hidden="true">분</span>
        </label>
      )}
    </fieldset>
  );
}
const paletteNames = [
  "연민트",
  "연보라",
  "연노랑",
  "연파랑",
  "슬레이트",
  "코랄",
];
export function Palette({
  value,
  set,
}: {
  value: Color;
  set: (v: Color) => void;
}) {
  return (
    <fieldset>
      <legend>색상</legend>
      <div className="row between">
        {colors.map((c, i) => (
          <button
            aria-label={paletteNames[i]}
            aria-pressed={c === value}
            className={"swatch " + c}
            key={c}
            onClick={() => set(c)}
          />
        ))}
      </div>
    </fieldset>
  );
}
export const allDays = [1, 2, 3, 4, 5, 6, 0];
export const weekdays = allDays.slice(0, 5),
  weekend = [6, 0];
export function Days({
  value,
  set,
}: {
  value: number[];
  set: (v: number[]) => void;
}) {
  return (
    <fieldset>
      <div className="row between">
        <b>반복 요일</b>
        <div className="row">
          {[allDays, weekdays, weekend].map((d, i) => (
            <button key={i} onClick={() => set(d)}>
              {["매일", "평일", "주말"][i]}
            </button>
          ))}
        </div>
      </div>
      <div className="row between days">
        {allDays.map((d) => (
          <button
            key={d}
            aria-pressed={value.includes(d)}
            className={value.includes(d) ? "primary" : ""}
            onClick={() =>
              set(
                value.includes(d)
                  ? value.filter((x) => x !== d)
                  : [...value, d],
              )
            }
          >
            {"일월화수목금토"[d]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
