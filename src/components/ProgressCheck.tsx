"use client";
import { useEffect, useRef, useState } from "react";
import {
  BellRing,
  Check,
  Coffee,
  CornerUpLeft,
  MessageCircleQuestion,
} from "lucide-react";
import { toast } from "sonner";
import type { Block, CheckIn, Data } from "@/lib/model";
import {
  progressState,
  recordCheck,
  replyLabels,
  retryAfter,
  type Reply,
} from "@/lib/check-ins";
import { recordTime, timing } from "@/lib/focus";
import { useUI } from "@/lib/ui";
import { cloud } from "@/lib/repository";
import { usePlanner } from "./Provider";
import { ModalBox } from "./ui/forms";

export function ProgressSettings() {
  const { data, change } = usePlanner();
  const interval = data.settings.progress_interval ?? "once";
  const [permission, setPermission] = useState<NotificationPermission | null>(
    null,
  );
  useEffect(() => {
    if (typeof Notification === "undefined") return;
    const refresh = () => setPermission(Notification.permission);
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  async function allow() {
    try {
      setPermission(await Notification.requestPermission());
    } catch {
      toast.error("브라우저 알림 설정을 확인해 주세요.");
    }
  }
  return (
    <div className="notification-panel">
      <div className="setting-row">
        <MessageCircleQuestion /> 작업 중간 확인
        <select
          aria-label="작업 중간 확인"
          value={interval}
          onChange={(event) => {
            const value = event.target
              .value as Data["settings"]["progress_interval"];
            void change((d) => {
              d.settings.progress_interval = value;
            });
          }}
        >
          <option value="once">중간에 한 번</option>
          <option value="random">불시 · 10~30분</option>
          <option value="5">5분마다</option>
          <option value="10">10분마다</option>
          <option value="20">20분마다</option>
          <option value="off">끄기</option>
        </select>
      </div>
      {interval !== "off" && (
        <>
          <small>
            {interval === "once"
              ? "10분 이상 작업은 중간에 한 번, 스톱워치는 20분 뒤에 물어요. 답하지 않아도 다시 묻지 않아요."
              : "답이 없으면 3분 뒤 다시 물어요."}
            {interval === "random" && " 짧은 일정은 중간에 한 번 물어요."}
          </small>
          {permission === "default" && (
            <button className="text-btn" onClick={allow}>
              <BellRing /> 다른 창에서도 알림 받기
            </button>
          )}
          {permission === "denied" && (
            <small>다른 창에서도 받으려면 브라우저 알림을 허용해 주세요.</small>
          )}
          {permission === "granted" && (
            <small>이 브라우저에서 다른 창으로 이동해도 알려드려요.</small>
          )}
        </>
      )}
    </div>
  );
}

export function CheckHistory({ block }: { block: Block }) {
  const log = block.check_ins;
  if (!log?.length) return null;
  const missing = log.filter(
    (entry) => !entry.answer || entry.answer === "skipped",
  ).length;
  return (
    <details className="check-history">
      <summary>
        중간 확인 {log.length}회 · 응답 {log.length - missing}회 · 미응답{" "}
        {missing}회
      </summary>
      {log.map((entry) => (
        <div key={entry.askedAt}>
          <small>{recordTime(entry.askedAt)}</small>
          <b>{replyLabels[entry.answer ?? "skipped"]}</b>
          {entry.note && <span>{entry.note}</span>}
        </div>
      ))}
    </details>
  );
}

export function ProgressCheck({ block, now }: { block: Block; now: Date }) {
  const { data, change } = usePlanner();
  const modal = useUI((s) => s.modal);
  const state = progressState(block, data.settings.progress_interval, now);
  const nextAttempt = useRef(0);
  useEffect(() => {
    if (
      (cloud && document.visibilityState !== "visible") ||
      modal ||
      !state ||
      state.question ||
      now.getTime() < nextAttempt.current ||
      document.querySelector('[role="dialog"]')
    )
      return;
    nextAttempt.current = Infinity;
    void change((d) => recordCheck(d, block, new Date())).then((ok) => {
      nextAttempt.current = ok ? 0 : Date.now() + 30000;
    });
  }, [block, modal, state, change, now]);
  if (
    modal ||
    !state?.question ||
    (cloud && document.visibilityState !== "visible")
  )
    return null;
  return (
    <Question
      key={state.question.askedAt}
      block={block}
      now={now}
      entry={state.question}
      followUp={!!state.followUp}
    />
  );
}

function Question({
  block,
  now,
  entry,
  followUp,
}: {
  block: Block;
  now: Date;
  entry: CheckIn;
  followUp: boolean;
}) {
  const { data, change } = usePlanner();
  const once = (data.settings.progress_interval ?? "once") === "once";
  const [note, setNote] = useState("");
  const saving = useRef(false);
  const timer = timing(block, now);
  const minutes = Math.floor(timer.elapsed / 60000);
  const question = followUp
    ? "아직 답이 없어요. 지금은 하고 있나요?"
    : "지금도 이 일 하고 있나요?";
  useEffect(() => {
    if (
      cloud ||
      document.hasFocus() ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    )
      return;
    try {
      const notice = new Notification(block.title, {
        body: question,
        tag: "progress-" + block.id,
      });
      notice.onclick = () => {
        window.focus();
        notice.close();
      };
      return () => notice.close();
    } catch {
      // The in-app question stays visible even without desktop notifications.
    }
  }, [block.id, block.title, question]);

  async function answer(value: Reply) {
    if (saving.current) return;
    saving.current = true;
    const ok = await change((d) =>
      recordCheck(d, block, new Date(), {
        askedAt: entry.askedAt,
        answer: value,
        note: value === "skipped" ? "" : note,
      }),
    );
    saving.current = false;
    if (!ok) return;
    if (value === "distracted")
      toast(
        "지금 하던 딴짓은 여기까지. 다시 ‘" + block.title + "’부터 시작해요.",
      );
    if (value === "stuck")
      toast("막힌 부분을 풀기 위해 지금 해 볼 행동 하나를 정해 보세요.");
    if (value === "break")
      toast("타이머를 멈췄어요. 준비되면 다시 시작하세요.");
  }
  return (
    <ModalBox
      title="작업 중간 확인"
      close={() => void answer("skipped")}
      focusContainerOnOpen
    >
      <div className="check-question">
        <small>
          {block.title} · {minutes ? minutes + "분 경과" : "시작한 지 1분 미만"}
        </small>
        <strong>{question}</strong>
      </div>
      {!once && (
        <input
          aria-label="진행 메모"
          placeholder="어디까지 했나요? (선택)"
          maxLength={200}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      )}
      <div className="check-options">
        <button className="primary" onClick={() => answer("focused")}>
          <Check />
          진행 중
        </button>
        {!once && (
          <>
            <button onClick={() => answer("distracted")}>
              <CornerUpLeft />
              딴짓했어요
            </button>
            <button onClick={() => answer("stuck")}>
              <MessageCircleQuestion />
              막혔어요
            </button>
          </>
        )}
        <button onClick={() => answer("break")}>
          <Coffee />
          잠시 쉬기
        </button>
      </div>
      <button className="text-btn" onClick={() => answer("skipped")}>
        {!once && timer.remaining > retryAfter ? "3분 뒤 다시 묻기" : "닫기"}
      </button>
    </ModalBox>
  );
}
