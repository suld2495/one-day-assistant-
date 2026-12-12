"use client";
import { useState } from "react";
import { toast } from "sonner";
import { type Block } from "@/lib/model";
import {
  recordedDuration,
  correctRecord,
  previewRecord,
  recordFields,
} from "@/lib/focus";
import { label } from "@/lib/time";
import { usePlanner } from "./Provider";
import { ModalBox, Actions } from "./ui/forms";

export function RecordEditor({
  block,
  close,
  saved,
}: {
  block: Block;
  close: () => void;
  saved?: (b: Block) => void;
}) {
  const { change } = usePlanner();
  const [fields, setFields] = useState(() => recordFields(block));
  const [busy, setBusy] = useState(false);
  const before = recordFields(block);
  const dirty = Object.keys(fields).some(
    (key) =>
      fields[key as keyof typeof fields] !== before[key as keyof typeof fields],
  );
  let preview: Block | undefined;
  let warning = "";
  try {
    preview = previewRecord(block, fields, new Date());
  } catch (e) {
    warning = (e as Error).message;
  }
  async function save() {
    if (!preview || busy || !dirty) return;
    setBusy(true);
    let updated: Block | undefined;
    if (
      (await change((d) => {
        updated = correctRecord(d, block, fields, new Date());
      })) &&
      updated
    ) {
      if (saved) saved(updated);
      else {
        close();
        toast.success(
          block.title + " · " + recordedDuration(updated) + " 기록했어요",
        );
      }
    } else setBusy(false);
  }
  return (
    <ModalBox
      title="기록 수정"
      close={close}
      className="record-edit"
      focusContainerOnOpen
    >
      <div className="row between">
        <b>{block.title}</b>
        <small>{label(block.date)}</small>
      </div>
      {(["start", "end"] as const).map((key) => (
        <label className="row between" key={key}>
          {key === "start" ? "실제 시작" : "실제 종료"}
          <input
            type="time"
            step="1"
            value={fields[key]}
            onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
          />
        </label>
      ))}
      {(fields.end === "00:00" || fields.end === "00:00:00") && (
        <small>종료 시각 00시 00분은 이날 자정까지로 계산해요.</small>
      )}
      <div className="row between">
        <span>휴식</span>
        <div className="row">
          {(["rest", "restSeconds"] as const).map((key) => (
            <label className="row" key={key}>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={key === "rest" ? 1440 : 59}
                aria-label={key === "rest" ? "휴식 분" : "휴식 초"}
                value={Number.isNaN(fields[key]) ? "" : fields[key]}
                onChange={(e) =>
                  setFields({ ...fields, [key]: e.target.valueAsNumber })
                }
                onBlur={() => {
                  if (Number.isNaN(fields[key]))
                    setFields({ ...fields, [key]: 0 });
                }}
              />
              {key === "rest" ? "분" : "초"}
            </label>
          ))}
        </div>
      </div>
      <div className="note" aria-live="polite">
        {preview ? (
          <>
            <b>실제 집중 {recordedDuration(preview)}</b>
            <small>다른 일정의 시각은 그대로예요.</small>
          </>
        ) : (
          <span role="alert">{warning}</span>
        )}
      </div>
      <Actions
        close={close}
        save={save}
        label="기록 저장"
        disabled={busy || !preview || !dirty}
      />
    </ModalBox>
  );
}
