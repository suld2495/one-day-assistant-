import { it, expect, vi, afterEach } from "vitest";
import { allowLocalRequest } from "./local-request";
afterEach(() => vi.unstubAllEnvs());
it("private device access is opt-in and restricted to the exact Serve identity and origin", () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  const host = "planner.test.ts.net",
    owner = "owner@example.test";
  const request = (login = owner, h = host, origin = "https://" + host) =>
    new Request("https://" + h + "/api/planner", {
      method: "PUT",
      headers: { host: h, "Tailscale-User-Login": login, origin },
    });
  expect(allowLocalRequest(request())).toBe(false);
  vi.stubEnv("HARUFLOW_SERVE_HOST", host);
  vi.stubEnv("HARUFLOW_SERVE_LOGIN", owner);
  vi.stubEnv("HOSTNAME", "127.0.0.1");
  expect(allowLocalRequest(request())).toBe(true);
  expect(allowLocalRequest(request("other"))).toBe(false);
  expect(allowLocalRequest(request(owner, "other.ts.net"))).toBe(false);
  expect(allowLocalRequest(request(owner, host, "https://other.ts.net"))).toBe(
    false,
  );
  expect(
    allowLocalRequest(new Request("http://127.0.0.1:3001/api/planner")),
  ).toBe(true);
  expect(
    allowLocalRequest(new Request("http://192.168.1.5:3001/api/planner")),
  ).toBe(false);
  vi.stubEnv("HOSTNAME", "0.0.0.0");
  expect(allowLocalRequest(request())).toBe(false);
});
