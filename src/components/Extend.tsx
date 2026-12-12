"use client";
import { useState } from "react";
import { TimerReset } from "lucide-react";
import { toast } from "sonner";
import { type Block } from "@/lib/model";
import { extensionPreview, applyExtension } from "@/lib/day";
import { clock } from "@/lib/time";
import { usePlanner } from "./Provider";
import { useScheduleChange } from "./useScheduleChange";
import { ModalBox, Actions } from "./ui/forms";

export function Extend({ block }: { block: Block }) {
  const { data } = usePlanner(),
    commit = useScheduleChange();
  const [plan, setPlan] = useState<ReturnType<typeof extensionPreview> | null>(
    null,
  );
  const close = () => setPlan(null);
  async function apply(p: ReturnType<typeof extensionPreview>) {
    if (
      await commit(
        (d) => applyExtension(d, p, new Date()),
        clock(p.updated.end_min) + "까지 연장했어요",
      )
    )
      close();
  }
  function extend() {
    try {
      const p = extensionPreview(data, block, new Date());
      if (p.moved.length || p.updated.end_min > data.settings.active_end_min)
        setPlan(p);
      else void apply(p);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <>
      <button className="extend" onClick={extend}>
        <TimerReset size={16} />
        10분 더
      </button>
      {plan && (
        <ModalBox title="10분 더 진행할까요?" close={close}>
          <div className="note">
            {block.title} · {clock(block.end_min)} →{" "}
            {clock(plan.updated.end_min)} 종료
          </div>
          {plan.moved.length > 0 && (
            <div className="shift-list">
              <b>함께 밀리는 일정 {plan.moved.length}개</b>
              {plan.moved.map(({ before, after }) => (
                <div key={before.id}>
                  <span>{before.title}</span>
                  <strong>
                    {clock(before.start_min)} → {clock(after.start_min)}
                  </strong>
                </div>
              ))}
            </div>
          )}
          {(plan.moved.at(-1)?.after.end_min ?? plan.updated.end_min) >
          data.settings.active_end_min ? (
            <small className="warning">
              활동 종료 시각인 {clock(data.settings.active_end_min)}을 넘겨요.
            </small>
          ) : null}
          <Actions close={close} label="연장하기" save={() => apply(plan)} />
        </ModalBox>
      )}
    </>
  );
}
