"use client";
import { useEffect, useRef, useState } from "react";
import { Download, Upload, Sparkles, ChevronRight, LogOut } from "lucide-react";
import { toast } from "sonner";
import { cloud, tables } from "@/lib/repository";
import { schema, type Data } from "@/lib/model";
import { today } from "@/lib/time";
import { useUI } from "@/lib/ui";
import { usePlanner } from "./Provider";
import { Actions, ModalBox } from "./ui/forms";
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator)
      void navigator.serviceWorker
        .register("/sw.js")
        .catch(() => toast("오프라인 준비가 지연되고 있어요."));
  }, []);
  return null;
}
export function KeyEditor() {
  const [key, setKey] = useState(
      () => localStorage.getItem("haruflow.gemini") || "",
    ),
    close = () => useUI.getState().open(null);
  return (
    <ModalBox title="Gemini API 키" close={close}>
      <label>
        이 기기에 저장할 API 키
        <input
          type="password"
          value={key}
          autoComplete="off"
          onChange={(e) => setKey(e.target.value)}
          placeholder="Gemini API 키"
        />
      </label>
      <small>
        자연어 명령을 보낼 때 일정과 함께 Gemini에 전달해요. 키를 비워 저장하면
        연결을 해제해요.
      </small>
      <Actions
        close={close}
        save={() => {
          if (key.trim()) localStorage.setItem("haruflow.gemini", key.trim());
          else localStorage.removeItem("haruflow.gemini");
          close();
        }}
      />
    </ModalBox>
  );
}
function backupData(input: unknown) {
  const d = schema.parse(input),
    rules = new Set(d.recurring_rules.map((r) => r.id)),
    tasks = new Set(d.weekly_tasks.map((t) => t.id));
  for (const k of tables)
    if (new Set(d[k].map((x) => x.id)).size !== d[k].length)
      throw Error("중복 항목");
  if (
    d.schedule_blocks.some(
      (b) =>
        (b.recurring_rule_id && !rules.has(b.recurring_rule_id)) ||
        (b.weekly_task_id && !tasks.has(b.weekly_task_id)),
    )
  )
    throw Error("연결된 일정이 없어요");
  if (d.schedule_blocks.filter((b) => b.status === "in_progress").length > 1)
    throw Error("진행 중인 일정 중복");
  return d;
}
export function ServiceSettings() {
  const { data, change } = usePlanner(),
    open = useUI((s) => s.open),
    ref = useRef<HTMLInputElement>(null),
    [pending, setPending] = useState<Data | null>(null);
  function download() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "하루비서-" + today() + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <>
      <h4>AI 비서 (선택)</h4>
      <div className="card">
        <button className="setting-row" onClick={() => open({ kind: "key" })}>
          <Sparkles />
          Gemini API 키
          <small>
            {localStorage.getItem("haruflow.gemini") ? "키 저장됨" : "미연결"}
          </small>
          <ChevronRight />
        </button>
      </div>
      <h4>데이터 관리</h4>
      <div className="card">
        <button className="setting-row" onClick={download}>
          <Download />
          백업 내보내기 (JSON)<small>›</small>
        </button>
        <button className="setting-row" onClick={() => ref.current?.click()}>
          <Upload />
          백업 불러오기<small>›</small>
        </button>
        <input
          hidden
          ref={ref}
          type="file"
          accept=".json,application/json"
          aria-label="백업 파일"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            try {
              if (file.size > 10000000) throw Error();
              setPending(backupData(JSON.parse(await file.text())));
            } catch {
              toast.error("하루비서 JSON 백업 형식을 확인해 주세요.");
            }
          }}
        />
        {cloud && (
          <button className="setting-row" onClick={() => cloud!.auth.signOut()}>
            <LogOut />
            로그아웃
          </button>
        )}
      </div>
      {pending && (
        <ModalBox title="백업 불러오기" close={() => setPending(null)}>
          <p>
            현재 일정을 백업의 일정 {pending.schedule_blocks.length}개, 할 일{" "}
            {pending.weekly_tasks.length}개와 설정으로 교체해요.
          </p>
          <Actions
            close={() => setPending(null)}
            label="복원하기"
            save={async () => {
              if (await change((d) => Object.assign(d, pending))) {
                setPending(null);
                toast.success("백업을 복원했어요");
              }
            }}
          />
        </ModalBox>
      )}
    </>
  );
}
