import { createHash, timingSafeEqual } from "node:crypto";
import * as webpush from "web-push";
import { admin, pushEndpoint } from "@/lib/supabase/push";
export const runtime = "nodejs";
export const maxDuration = 60;
type Job = {
  id: string;
  user_id: string;
  lease_token: string;
  job_type: string;
  title: string;
  body: string;
  target_url: string;
  delivered: string[];
};
const digest = (s: string) => createHash("sha256").update(s).digest();
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (
    !secret ||
    !timingSafeEqual(
      digest(req.headers.get("authorization") || ""),
      digest("Bearer " + secret),
    )
  )
    return new Response(null, { status: 401 });
  try {
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT!,
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
      process.env.VAPID_PRIVATE_KEY!,
    );
    const db = admin();
    const batch = await db.rpc("claim_notifications", { batch_size: 12 });
    if (batch.error) throw batch.error;
    const results = await Promise.all(
      (batch.data as Job[]).map(async (j) => {
        const subs = await db
          .from("push_subscriptions")
          .select("id,endpoint,auth,p256dh")
          .eq("user_id", j.user_id)
          .order("created_at", { ascending: false });
        if (subs.error) throw subs.error;
        const delivered = new Set(j.delivered);
        let retry = false;
        for (const s of j.job_type === "progress_once"
          ? subs.data.slice(0, 1)
          : subs.data) {
          if (delivered.has(s.id) || !pushEndpoint(s.endpoint)) continue;
          const live = await db
            .from("notification_jobs")
            .select("id")
            .eq("id", j.id)
            .eq("lease_token", j.lease_token)
            .eq("status", "pending")
            .maybeSingle();
          if (live.error) throw live.error;
          if (!live.data) return false;
          try {
            await webpush.sendNotification(
              {
                endpoint: s.endpoint,
                keys: { auth: s.auth, p256dh: s.p256dh },
              },
              JSON.stringify({
                title: j.title,
                body: j.body,
                url: j.target_url,
                tag: j.id,
              }),
              { TTL: 120, timeout: 5000 },
            );
            delivered.add(s.id);
            const record = await db
              .from("notification_jobs")
              .update({ delivered: [...delivered] })
              .eq("id", j.id)
              .eq("lease_token", j.lease_token);
            if (record.error) throw record.error;
          } catch (e) {
            const code = (e as { statusCode?: number }).statusCode;
            if (code === 410 || code === 404)
              await db.from("push_subscriptions").delete().eq("id", s.id);
            else retry = true;
          }
        }
        const update = await db
          .from("notification_jobs")
          .update({
            status: retry ? "pending" : "sent",
            leased_until: retry
              ? new Date(Date.now() + 60000).toISOString()
              : null,
            lease_token: null,
          })
          .eq("id", j.id)
          .eq("lease_token", j.lease_token);
        if (update.error) throw update.error;
        return !retry;
      }),
    );
    return Response.json({
      sent: results.filter(Boolean).length,
      retry: results.filter((x) => !x).length,
    });
  } catch {
    return Response.json(
      { error: "발송 설정 또는 큐를 확인해 주세요." },
      { status: 503 },
    );
  }
}
