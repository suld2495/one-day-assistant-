"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing } from "lucide-react";
import { toast } from "sonner";
import { cloud } from "@/lib/repository";
import { range } from "@/lib/calendar";
import { type Data } from "@/lib/model";
import { dueReminders, type Reminder } from "@/lib/reminders";
import { today, minute, plus } from "@/lib/time";
import { useUI } from "@/lib/ui";
import { usePlanner } from "./Provider";

const vapid = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
type Device =
  | {
      state:
        "checking" | "local" | "unsupported" | "denied" | "available" | "error";
    }
  | { state: "connected"; id: string };

function showReminder(
  r: Reminder,
  action?: { label: string; onClick: () => void },
) {
  toast(r.title, {
    id: r.key,
    description: r.body,
    position: "top-center",
    duration: 12000,
    action,
  });
}

async function deviceState(): Promise<Device> {
  if (!cloud || !vapid) return { state: "local" };
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  )
    return { state: "unsupported" };
  if (Notification.permission === "denied") return { state: "denied" };
  if (Notification.permission !== "granted") return { state: "available" };
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return { state: "available" };
  const { data, error } = await cloud
    .from("push_subscriptions")
    .select("id")
    .eq("endpoint", subscription.endpoint)
    .maybeSingle();
  if (error) throw error;
  return data ? { state: "connected", id: data.id } : { state: "available" };
}

export function usePushDevice() {
  const [device, setDevice] = useState<Device>({
    state: cloud && vapid ? "checking" : "local",
  });
  const revision = useRef(0);
  const check = useCallback(async () => {
    const sequence = ++revision.current;
    const value = await deviceState().catch(
      () => ({ state: "error" }) as const,
    );
    if (sequence === revision.current) setDevice(value);
    return value;
  }, []);
  useEffect(() => {
    if (!cloud || !vapid) return;
    void check();
    window.addEventListener("focus", check);
    return () => {
      revision.current++;
      window.removeEventListener("focus", check);
    };
  }, [check]);
  return { device, check };
}

export function ScheduleReminders({
  now,
  device,
  timerId,
}: {
  timerId?: string;
  now: Date;
  device: Device;
}) {
  const { data } = usePlanner();
  const modal = useUI((s) => s.modal);
  const latest = useRef<Data>(data);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    latest.current = data;
    if (
      modal ||
      device.state === "checking" ||
      device.state === "connected" ||
      document.hidden
    )
      return;
    const day = today(now);
    const rows = range(data, minute(now) === 0 ? plus(day, -1) : day, day);
    for (const reminder of dueReminders(rows, data.settings, now)) {
      const key = day + "/" + reminder.key;
      if (seen.current.has(key)) continue;
      seen.current.add(key);
      try {
        const stored = "haruflow.reminder." + key;
        if (sessionStorage.getItem(stored)) continue;
        sessionStorage.setItem(stored, "1");
      } catch {
        /* Deduplication also works in memory. */
      }
      if (reminder.kind === "start" && timerId === reminder.block?.id) continue;
      showReminder(reminder, {
        label: reminder.kind === "evening" ? "하루 정리" : "일정 보기",
        onClick: () => {
          const open = useUI.getState().open;
          if (!reminder.block) {
            open({ kind: "evening" });
            return;
          }
          const current = range(latest.current, reminder.block.date).find(
            (row) => row.id === reminder.block?.id,
          );
          if (current) open({ kind: "detail", block: current });
          else toast("이 일정이 변경됐어요.");
        },
      });
    }
  }, [data, now, device, modal, timerId]);
  return null;
}

async function pushRequest(path: "subscribe" | "test", payload: unknown) {
  const token = (await cloud?.auth.getSession())?.data.session?.access_token;
  if (!token) throw Error("다시 로그인해 주세요.");
  const response = await fetch("/api/push/" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw Error(body?.error || "기기 알림 연결을 확인해 주세요.");
  }
}
const statusText = {
  checking: "기기 연결 상태를 확인하고 있어요.",
  local: "앱을 보고 있을 때 화면에 표시돼요. 기기 푸시는 연결되지 않았어요.",
  unsupported:
    "이 브라우저는 기기 푸시를 지원하지 않아요. 앱을 열어둔 동안 알림을 받아요.",
  denied: "기기 알림이 차단됐어요. 브라우저 설정에서 허용할 수 있어요.",
  available: "기기 알림을 연결하면 앱을 닫아도 알림을 받을 수 있어요.",
  error: "기기 연결을 확인하지 못했어요. 앱을 열어둔 동안 알림을 받아요.",
  connected: "이 브라우저의 구독이 저장돼 있어요.",
};
export function PushSettings({
  device,
  check,
}: ReturnType<typeof usePushDevice>) {
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState("");
  const pending = useRef("");
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (
        pending.current &&
        event.data?.type === "push-test" &&
        event.data.tag === pending.current
      ) {
        pending.current = "";
        setTest("이 기기에서 테스트 푸시 수신을 확인했어요.");
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () =>
      navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);
  useEffect(() => {
    if (!pending.current) return;
    const id = setTimeout(() => {
      if (pending.current)
        setTest(
          "수신을 확인하지 못했어요. 알림 권한과 네트워크를 확인해 주세요.",
        );
    }, 65000);
    return () => clearTimeout(id);
  }, [test]);
  async function enable() {
    if (busy || !cloud || !vapid) return;
    setBusy(true);
    try {
      if ((await Notification.requestPermission()) !== "granted")
        throw Error("브라우저 설정에서 알림을 허용해 주세요.");
      await navigator.serviceWorker.register("/sw.js");
      const reg = await navigator.serviceWorker.ready;
      const base64 = (vapid + "=".repeat((4 - (vapid.length % 4)) % 4))
        .replaceAll("-", "+")
        .replaceAll("_", "/");
      const key = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const sub =
        (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        }));
      await pushRequest("subscribe", sub);
      if ((await check()).state === "connected")
        toast.success("이 기기에 알림을 연결했어요.");
    } catch (e) {
      await check();
      toast.error(e instanceof Error ? e.message : "알림을 연결할 수 없어요.");
    } finally {
      setBusy(false);
    }
  }
  async function testDevice() {
    if (device.state !== "connected" || busy) return;
    setBusy(true);
    const nonce = crypto.randomUUID();
    pending.current = "test-" + nonce;
    setTest("테스트 푸시를 보내고 있어요.");
    try {
      await pushRequest("test", { deviceId: device.id, nonce });
      if (pending.current)
        setTest("발송 요청을 보냈어요. 기기 수신을 기다리고 있어요.");
    } catch (e) {
      pending.current = "";
      setTest(
        e instanceof Error ? e.message : "테스트 알림을 보내지 못했어요.",
      );
      void check();
    } finally {
      setBusy(false);
    }
  }
  const connected = device.state === "connected";
  return (
    <div className="notification-panel">
      <div className="row between">
        <b className="row">
          <BellRing size={18} />
          {connected ? "기기 알림 연결됨" : "앱 내 알림"}
        </b>
        <button
          className="text-btn"
          disabled={busy || device.state === "checking"}
          onClick={
            connected
              ? testDevice
              : () =>
                  showReminder({
                    kind: "start",
                    key: "demo",
                    title: "앱 내 알림 테스트",
                    body: "일정 시작 전과 종료 시각에 이렇게 알려드려요.",
                  })
          }
        >
          {connected ? "푸시 테스트" : "앱 알림 테스트"}
        </button>
      </div>
      <small>{statusText[device.state]}</small>
      {test && <small role="status">{test}</small>}
      {ios &&
        cloud &&
        vapid &&
        !matchMedia("(display-mode: standalone)").matches && (
          <small>
            Safari 공유 메뉴에서 홈 화면에 추가한 뒤 알림을 허용해 주세요.
          </small>
        )}
      {device.state === "available" && (
        <button className="wide" disabled={busy} onClick={enable}>
          이 기기 알림 연결
        </button>
      )}
      {device.state === "error" && (
        <button className="text-btn" onClick={() => void check()}>
          다시 확인
        </button>
      )}
    </div>
  );
}
