"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { History } from "lucide-react";
import { clock, duration, minute, today } from "@/lib/time";
import type { Block, Data } from "@/lib/model";
import { useScheduleChange } from "./useScheduleChange";

export function ScheduledStart({
  date,
  at,
  now,
  dirty,
  disabled,
  confirmEdit,
  begin,
  close,
}: {
  date: string | null;
  at: number | null;
  now: Date;
  dirty: boolean;
  disabled: boolean;
  confirmEdit?: () => boolean;
  begin: (d: Data, now: Date) => Block;
  close: () => void;
}) {
  const router = useRouter();
  const commit = useScheduleChange();
  const [busy, setBusy] = useState(false);
  if (at === null || date !== today(now) || at >= minute(now)) return null;
  const time = clock(at);
  async function run() {
    if (busy || disabled || (confirmEdit && !confirmEdit())) return;
    setBusy(true);
    let id = "";
    const ok = await commit(
      (d) => {
        const clickTime = new Date();
        if (date !== today(clickTime) || at === null || at >= minute(clickTime))
          throw Error("오늘 일정을 다시 확인해 주세요.");
        const active = begin(d, clickTime);
        if (active.start_min !== at || active.date !== date)
          throw Error("시작 시각이 바뀌었어요. 다시 확인해 주세요.");
        id = active.id;
      },
      time + "부터 기록해요",
      () => router.replace("/today"),
    );
    setBusy(false);
    if (ok) {
      close();
      router.push("/timer/" + id);
    }
  }
  return (
    <button
      className="sf-start-at"
      type="button"
      disabled={disabled || busy}
      onClick={run}
    >
      <History size={17} aria-hidden />
      <span>
        {dirty ? "저장 후 " : ""}
        {time}부터 시작
      </span>
      <small>{duration(minute(now) - at)} 경과</small>
    </button>
  );
}
