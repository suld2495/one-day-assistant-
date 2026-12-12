import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { randomBytes, randomUUID, createECDH } from "node:crypto";
import { it, expect, vi, afterEach } from "vitest";
import {
  generateVAPIDKeys,
  generateRequestDetails,
  sendNotification,
} from "web-push";
import { POST } from "../app/api/push/test/route";
import { admin } from "./supabase/push";

vi.mock("./supabase/push", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./supabase/push")>()),
  admin: vi.fn(),
}));
vi.mock("web-push", async (importOriginal) => ({
  ...(await importOriginal<typeof import("web-push")>()),
  sendNotification: vi.fn(),
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
const deviceId = randomUUID(),
  nonce = randomUUID();
function fixture() {
  const { publicKey, privateKey } = generateVAPIDKeys();
  vi.stubEnv("VAPID_SUBJECT", "mailto:qa@example.com");
  vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", publicKey);
  vi.stubEnv("VAPID_PRIVATE_KEY", privateKey);
  const user = { id: randomUUID() };
  const data = {
    endpoint: "https://fcm.googleapis.com/fake",
    auth: randomBytes(16).toString("base64url"),
    p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
  };
  const table = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data }),
    delete: vi.fn().mockReturnThis(),
  };
  const db = {
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user } }) },
    from: vi.fn().mockReturnValue(table),
  };
  vi.mocked(admin).mockReturnValue(db as unknown as ReturnType<typeof admin>);
  const request = () =>
    new Request("http://localhost/api/push/test", {
      method: "POST",
      headers: { authorization: "Bearer mock-token" },
      body: JSON.stringify({ deviceId, nonce }),
    });
  return { table, request, user };
}
it("등록한 기기에 보낼 푸시 본문을 임시 키로 암호화하고 서비스 워커가 표시 후 수신을 알린다", async () => {
  const { table, request, user } = fixture();
  const response = await POST(request());
  expect(response.status).toBe(202);
  expect(table.eq).toHaveBeenCalledWith("user_id", user.id);
  expect(table.eq).toHaveBeenCalledWith("id", deviceId);
  const [device, payload, options] = vi.mocked(sendNotification).mock.calls[0];
  const details = generateRequestDetails(device, String(payload), options);
  expect(details.headers["Content-Encoding"]).toBe("aes128gcm");
  expect(details.body?.length).toBeGreaterThan(
    Buffer.byteLength(String(payload)),
  );
  const handlers: Record<string, (event: unknown) => void> = {};
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const client = {
    postMessage: vi.fn(),
    navigate: vi.fn().mockReturnThis(),
    focus: vi.fn(),
  };
  const self = {
    registration: { showNotification },
    clients: { matchAll: async () => [client] },
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      handlers[type] = fn;
    },
  };
  runInNewContext(readFileSync("public/sw.js", "utf8"), { self, URL });
  let pending: Promise<void> | undefined;
  const waitUntil = (value: Promise<void>) => {
    pending = value;
  };
  handlers.push({
    data: { json: () => JSON.parse(String(payload)) },
    waitUntil,
  });
  await pending;
  expect(showNotification).toHaveBeenCalledWith(
    "하루비서",
    expect.objectContaining({ tag: "test-" + nonce }),
  );
  expect(client.postMessage).toHaveBeenCalledWith({
    type: "push-test",
    tag: "test-" + nonce,
  });
  for (const url of [
    "/settings",
    "/today?modal=evening",
    "/timer/" + randomUUID(),
  ]) {
    handlers.notificationclick({
      notification: { close: vi.fn(), data: { url } },
      waitUntil,
    });
    await pending;
    expect(client.navigate).toHaveBeenLastCalledWith(url);
  }
});
it("연결되지 않은 기기에는 테스트 푸시를 보내지 않는다", async () => {
  const { request, table } = fixture();
  table.maybeSingle.mockResolvedValue({ data: null });
  expect((await POST(request())).status).toBe(404);
  expect(sendNotification).not.toHaveBeenCalled();
});
it("만료된 구독을 정리하고 기기 연결이 필요하다고 응답한다", async () => {
  const { request, table } = fixture();
  vi.mocked(sendNotification).mockRejectedValue({ statusCode: 410 });
  expect((await POST(request())).status).toBe(410);
  expect(table.delete).toHaveBeenCalledOnce();
});
