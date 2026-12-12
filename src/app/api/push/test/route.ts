import * as webpush from "web-push";
import { z } from "zod";
import { admin, subscription } from "../../../../lib/supabase/push";

export const runtime = "nodejs";
const testInput = z.object({ deviceId: z.uuid(), nonce: z.uuid() });

export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return new Response(null, { status: 401 });
  const parsed = testInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  try {
    const db = admin();
    const {
      data: { user },
      error,
    } = await db.auth.getUser(token);
    if (!user || error) return new Response(null, { status: 401 });
    const { deviceId, nonce } = parsed.data;
    const row = await db
      .from("push_subscriptions")
      .select("endpoint,auth,p256dh")
      .eq("user_id", user.id)
      .eq("id", deviceId)
      .maybeSingle();
    if (row.error) throw row.error;
    if (!row.data)
      return Response.json(
        { error: "이 기기 알림을 다시 연결해 주세요." },
        { status: 404 },
      );
    const { endpoint, auth, p256dh } = row.data;
    const device = subscription.parse({ endpoint, keys: { auth, p256dh } });
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT!,
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
      process.env.VAPID_PRIVATE_KEY!,
    );
    try {
      await webpush.sendNotification(
        device,
        JSON.stringify({
          title: "하루비서",
          body: "이 기기에 테스트 알림이 도착했어요.",
          tag: "test-" + nonce,
          url: "/settings",
        }),
        { TTL: 60, timeout: 5000 },
      );
      return Response.json({ accepted: true }, { status: 202 });
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await db
          .from("push_subscriptions")
          .delete()
          .eq("user_id", user.id)
          .eq("id", deviceId);
        return Response.json(
          { error: "기기 구독이 만료됐어요. 알림을 다시 연결해 주세요." },
          { status: 410 },
        );
      }
      throw e;
    }
  } catch {
    return Response.json(
      {
        error:
          "테스트 푸시를 보내지 못했어요. 서버 연결과 푸시 설정을 확인해 주세요.",
      },
      { status: 503 },
    );
  }
}
