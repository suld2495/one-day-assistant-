"use client";
import { useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { usePlanner } from "./Provider";
import { startEntry } from "@/lib/capture";
import type { Task } from "@/lib/model";
export function useStartEntry() {
  const { data, change } = usePlanner(),
    router = useRouter(),
    busy = useRef(false);
  return async (t?: Task, favorite?: string, date?: string) => {
    const active = data.schedule_blocks.find((b) => b.status === "in_progress");
    if (active) {
      router.push("/timer/" + active.id);
      toast("진행 중인 타이머를 열었어요.");
      return;
    }
    if (busy.current) return;
    busy.current = true;
    let id = "";
    const ok = await change((d) => {
      id = startEntry(d, new Date(), t, favorite, date).id;
    });
    busy.current = false;
    if (ok) router.push("/timer/" + id);
  };
}
