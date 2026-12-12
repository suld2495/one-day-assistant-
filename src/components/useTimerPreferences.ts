"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { type Block } from "@/lib/model";
import { stamp } from "@/lib/time";
import {
  defaultFocusPreferences,
  focusPreferencesSchema,
  type FocusPreferences,
} from "@/lib/focus";
import {
  readTimerPreferences,
  writeTimerPreferences,
} from "@/lib/timer-preferences";

function readLegacyPreferences(blockId: string, start: string | null) {
  try {
    const stored = localStorage.getItem("haruflow.focus." + blockId);
    if (!stored) return null;
    const parsed = focusPreferencesSchema.safeParse(JSON.parse(stored));
    if (!parsed.success) return null;
    const savedStart = parsed.data.runStart;
    if (
      savedStart === start ||
      (savedStart && start && Date.parse(savedStart) === Date.parse(start))
    )
      return parsed.data;
  } catch {
    // Legacy browser storage is optional.
  }
  return null;
}

export function useTimerPreferences(b?: Block) {
  const blockId = b?.status === "in_progress" ? b.id : undefined;
  const run =
    b && blockId
      ? new Date(b.actual_start_at ?? stamp(b.date, b.start_min)).toISOString()
      : null;
  const start = b?.actual_start_at ?? null;
  const identity = blockId + "/" + run;
  const [state, setState] = useState<{
    identity: string;
    value: FocusPreferences;
  }>();
  const current = useRef(state);
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    if (!blockId || !run) return;
    const id = blockId,
      runStart = run;
    const alertId = "rhythm-load-" + identity;
    let cancelled = false;
    async function load() {
      try {
        let value = await readTimerPreferences(id, runStart);
        if (cancelled) return;
        const legacy = value === null ? readLegacyPreferences(id, start) : null;
        if (legacy) {
          await writeTimerPreferences(id, runStart, legacy, true);
          value = await readTimerPreferences(id, runStart);
        }
        if (cancelled) return;
        current.current = {
          identity,
          value: value ?? { ...defaultFocusPreferences(), runStart: start },
        };
        setState(current.current);
        toast.dismiss(alertId);
      } catch {
        if (!cancelled)
          toast.error("서버에서 리듬 설정을 불러오지 못했어요.", {
            id: alertId,
            action: { label: "다시 시도", onClick: () => void load() },
          });
      }
    }
    void load();
    return () => {
      cancelled = true;
      toast.dismiss(alertId);
    };
  }, [identity, blockId, run, start]);

  async function update(change: (value: FocusPreferences) => FocusPreferences) {
    if (!blockId || !run || current.current?.identity !== identity)
      return false;
    const value = change(current.current.value);
    current.current = { identity, value };
    setState(current.current);
    const save = queue.current.then(() =>
      writeTimerPreferences(blockId, run, value),
    );
    queue.current = save.catch(() => {});
    const alertId = "rhythm-save-" + identity;
    try {
      await save;
      toast.dismiss(alertId);
      return true;
    } catch {
      toast.error("리듬 설정을 서버에 저장하지 못했어요.", {
        id: alertId,
        action: {
          label: "다시 시도",
          onClick: () => void update((latest) => latest),
        },
      });
      return false;
    }
  }
  return {
    preferences:
      state?.identity === identity ? state.value : defaultFocusPreferences(b),
    ready: state?.identity === identity,
    update,
    current,
  };
}
