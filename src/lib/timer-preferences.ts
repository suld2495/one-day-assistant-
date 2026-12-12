"use client";
import { cloud } from "./repository";
import { focusPreferencesSchema, type FocusPreferences } from "./focus";

function endpoint(blockId: string, run: string) {
  return (
    "/api/focus-preferences/" +
    encodeURIComponent(blockId) +
    "?run=" +
    encodeURIComponent(run)
  );
}

export async function readTimerPreferences(blockId: string, run: string) {
  if (cloud) {
    const { data, error } = await cloud
      .from("focus_preferences")
      .select("preferences")
      .eq("block_id", blockId)
      .eq("run_started_at", run)
      .maybeSingle();
    if (error) throw error;
    return data ? focusPreferencesSchema.parse(data.preferences) : null;
  }
  const response = await fetch(endpoint(blockId, run), { cache: "no-store" });
  if (!response.ok) throw Error("리듬 설정을 불러오지 못했어요.");
  return focusPreferencesSchema.nullable().parse(await response.json());
}

export async function writeTimerPreferences(
  blockId: string,
  run: string,
  value: FocusPreferences,
  onlyIfMissing = false,
) {
  if (cloud) {
    const { error } = await cloud
      .from("focus_preferences")
      .upsert(
        { block_id: blockId, run_started_at: run, preferences: value },
        {
          onConflict: "block_id,run_started_at",
          ignoreDuplicates: onlyIfMissing,
        },
      );
    if (error) throw error;
    return;
  }
  const response = await fetch(endpoint(blockId, run), {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...(onlyIfMissing ? { "If-None-Match": "*" } : {}),
    },
    body: JSON.stringify(value),
  });
  if (!response.ok && !(onlyIfMissing && response.status === 412))
    throw Error("리듬 설정을 저장하지 못했어요.");
}
