import { admin, subscription } from "@/lib/supabase/push";
export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return new Response(null, { status: 401 });
  try {
    const db = admin();
    const {
      data: { user },
      error,
    } = await db.auth.getUser(token);
    if (error || !user) return new Response(null, { status: 401 });
    const parsed = subscription.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return new Response(null, { status: 400 });
    const { endpoint, keys } = parsed.data;
    const saved = await db
      .from("push_subscriptions")
      .upsert(
        {
          user_id: user.id,
          endpoint,
          ...keys,
          user_agent: req.headers.get("user-agent")?.slice(0, 250),
        },
        { onConflict: "endpoint" },
      );
    if (saved.error) throw saved.error;
    return Response.json({ ok: true });
  } catch {
    return Response.json(
      { error: "구독을 저장할 수 없어요." },
      { status: 503 },
    );
  }
}
