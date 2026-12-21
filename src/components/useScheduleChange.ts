"use client";
import { toast } from "sonner";
import { schema } from "@/lib/model";
import { undoChanged } from "@/lib/undo";
import { refreshAutomatic } from "@/lib/capture";
import { usePlanner, type Change } from "./Provider";

/** Only restore records that still match the result of this edit. */
export function useScheduleChange() {
  const { change } = usePlanner();
  return async (
    edit: Change,
    message: string | (() => string),
    afterUndo?: () => void,
  ) => {
    let undo: Change | undefined;
    const saved = await change((d) => {
      const before = structuredClone(d);
      edit(d);
      refreshAutomatic(d, new Date());
      undo = undoChanged(before, schema.parse(d));
    }, true);
    if (saved && undo) {
      const restore = undo;
      toast(typeof message === "string" ? message : message(), {
        duration: 5500,
        ...(location.pathname.startsWith("/timer/") || afterUndo
          ? { position: "top-center" as const }
          : {}),
        action: {
          label: "되돌리기",
          onClick: async () => {
            if (await change(restore, true)) afterUndo?.();
          },
        },
      });
    }
    return saved;
  };
}
