import { it, expect, vi, afterEach } from "vitest";
import { emptyPlanner } from "./model";
import { parseLine, addEntry } from "./capture";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("로컬 저장 시 JSON과 버전 헤더를 함께 전송한다", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  const { write } = await import("./repository");
  const data = emptyPlanner();
  const next = structuredClone(data);
  addEntry(next, parseLine("택배 반품", "2026-12-21"), "2026-12-21");
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    expect(headers.get("X-Haru-Format")).toBe("2");
    expect(headers.get("content-type")).toBe("application/json");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(String(init.body)).revision).toBe(8);
    return Response.json({ data: next, revision: 9 });
  });
  vi.stubGlobal("fetch", fetcher);
  expect((await write({ revision: 8, data }, next)).revision).toBe(9);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
