"use client";
import { useRef, useState } from "react";
import { Plus, Sparkles } from "lucide-react";
import { clock, today, minute } from "@/lib/time";
import { parseSchedule, scheduleOutput } from "@/lib/ai/rules";
import { useUI } from "@/lib/ui";
export function Quick({ onClose }: { onClose?: () => void }) {
  const form = useRef<HTMLFormElement>(null);
  const [text, setText] = useState(""),
    [busy, setBusy] = useState(false),
    open = useUI((s) => s.open),
    input = { text, day: today(), defaultStart: Math.min(1380, minute()) },
    preview = parseSchedule(input).items[0];
  async function submit() {
    if (!text.trim()) {
      open({
        kind: "add",
        weekly: false,
        suggestTime: true,
        date: today(),
        start: input.defaultStart,
      });
      return;
    }
    setBusy(true);
    let b: ReturnType<typeof scheduleOutput.parse>["items"][number] = preview;
    try {
      const response = await fetch("/api/ai/parse-schedule", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Gemini-Api-Key": localStorage.getItem("haruflow.gemini") || "",
        },
        body: JSON.stringify(input),
      });
      if (response.ok) b = scheduleOutput.parse(await response.json()).items[0];
    } catch {
      /* Offline preview uses local rules. */
    } finally {
      setBusy(false);
    }
    if (!form.current) return;
    open({
      kind: "add",
      weekly: b.date !== today(),
      date: b.date,
      start: b.startMin,
      title: b.title,
      length: b.durationMin,
    });
    setText("");
    onClose?.();
  }
  return (
    <form
      ref={form}
      className="quick"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) onClose?.();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void submit();
      }}
    >
      <Sparkles />
      <input
        aria-label="자연어 일정"
        autoFocus={!!onClose}
        placeholder="예) 내일 오후 3시 치과 40분"
        enterKeyHint="go"
        readOnly={busy}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={600}
      />
      <button
        aria-label={text.trim() ? "자연어 일정 추가" : "일정 추가"}
        className={text.trim() ? "primary" : "primary desktop-only"}
        disabled={busy}
      >
        <Plus size={18} />{" "}
        {busy ? "확인 중" : text.trim() ? "추가" : "일정 추가"}
      </button>
      {text.trim() && (
        <div className="quick-preview" role="status">
          {preview.date} · {clock(preview.startMin)} · {preview.title} ·{" "}
          {preview.durationMin}분
        </div>
      )}
    </form>
  );
}
