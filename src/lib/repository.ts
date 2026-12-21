"use client";
import { createClient } from "@supabase/supabase-js";
import { schema, emptyPlanner, type Data } from "./model";
import { focusPreferencesSchema } from "./focus";
import {
  snapshotSchema,
  tables,
  type LegacyPlanner,
  type Snapshot,
} from "./planner-data";
export { tables, type Snapshot } from "./planner-data";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
  key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const cloud = url && key ? createClient(url, key) : null;
const localKey = "haruflow.local.v1";
let legacyChecked = false;

function browserBackup(): LegacyPlanner | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(localKey);
  } catch {
    return null;
  }
  if (!raw) return null;
  const snapshot = snapshotSchema.parse(JSON.parse(raw));
  const rhythms: LegacyPlanner["rhythms"] = {};
  for (const { id } of snapshot.data.schedule_blocks) {
    const stored = localStorage.getItem("haruflow.focus." + id);
    if (!stored) continue;
    try {
      const parsed = focusPreferencesSchema.safeParse(JSON.parse(stored));
      if (parsed.success) rhythms[id] = parsed.data;
    } catch {
      // Keep the original browser record available for recovery.
    }
  }
  return { origin: location.origin, snapshot, rhythms };
}

async function localRequest(method: string, data?: LegacyPlanner | Snapshot) {
  const response = await fetch("/api/planner", {
    method,
    cache: "no-store",
    headers: {
      "X-Haru-Format": "2",
      ...(data ? { "Content-Type": "application/json" } : {}),
    },
    ...(data && {
      body: JSON.stringify(data),
    }),
  });
  if (response.status === 426)
    throw Error("하루비서를 새로고침하고 다시 저장해 주세요.");
  if (response.status === 409)
    throw Error("다른 창에서 수정했어요. 다시 시도해 주세요.");
  if (!response.ok) throw Error("일정 데이터베이스에 연결하지 못했어요.");
  return snapshotSchema.parse(await response.json());
}

export async function read(): Promise<Snapshot> {
  if (!cloud) {
    if (!legacyChecked) {
      const backup = browserBackup();
      if (backup) {
        const imported = await localRequest("POST", backup);
        legacyChecked = true;
        return imported;
      }
      legacyChecked = true;
    }
    return localRequest("GET");
  }
  const {
    data: { session },
  } = await cloud.auth.getSession();
  if (!session) throw Error("로그인이 필요해요");
  const result = await cloud.rpc("read_planner");
  if (result.error) throw result.error;
  if (!result.data) {
    const data = emptyPlanner();
    try {
      return await write(
        {
          data: {
            ...data,
            favorites: [],
            recurring_rules: [],
            weekly_tasks: [],
            schedule_blocks: [],
          },
          revision: 0,
        },
        data,
      );
    } catch (e) {
      const retry = await cloud.rpc("read_planner");
      if (retry.data)
        return {
          revision: retry.data.revision,
          data: schema.parse(retry.data.data),
        };
      throw e;
    }
  }
  return {
    revision: result.data.revision,
    data: schema.parse(result.data.data),
  };
}
export async function write(prev: Snapshot, updated: Data): Promise<Snapshot> {
  const data = schema.parse(updated);
  if (!cloud) return localRequest("PUT", { data, revision: prev.revision });
  const put: Record<string, unknown> = {},
    remove: Record<string, unknown> = {};
  for (const k of tables) {
    const before = new Map(prev.data[k].map((r) => [r.id, JSON.stringify(r)]));
    const ids = new Set(data[k].map((r) => r.id));
    put[k] = data[k].filter((r) => before.get(r.id) !== JSON.stringify(r));
    remove[k] = [...before.keys()].filter((id) => !ids.has(id));
  }
  const changes = {
    format: 2,
    put,
    remove,
    ...(prev.revision === 0 ||
    JSON.stringify(data.settings) !== JSON.stringify(prev.data.settings)
      ? { settings: data.settings }
      : {}),
  };
  const r = await cloud.rpc("write_planner", {
    expected: prev.revision,
    changes,
  });
  if (r.error?.code === "40001")
    throw Error(
      "다른 기기에서 수정했어요. 새 내용을 확인한 뒤 다시 저장해 주세요.",
    );
  if (r.error) throw r.error;
  return { data, revision: r.data };
}
