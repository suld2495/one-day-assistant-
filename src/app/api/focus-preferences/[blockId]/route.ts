import { z } from "zod";
import { focusPreferencesSchema } from "@/lib/focus";
import { plannerStore } from "@/lib/planner-store";
import {
  allowLocalRequest,
  localResponseHeaders as headers,
} from "@/lib/local-request";

export const runtime = "nodejs";
type Context = { params: Promise<{ blockId: string }> };

async function identity(request: Request, context: Context) {
  const id = z.uuid().safeParse((await context.params).blockId);
  const run = z.iso
    .datetime()
    .safeParse(new URL(request.url).searchParams.get("run"));
  if (!id.success || !run.success) return null;
  const time = Date.parse(run.data);
  return Number.isFinite(time) ? { id: id.data, time } : null;
}

export async function GET(request: Request, context: Context) {
  if (!allowLocalRequest(request))
    return new Response(null, { status: 403, headers });
  const target = await identity(request, context);
  if (!target) return new Response(null, { status: 400, headers });
  return Response.json(await plannerStore().readRhythm(target.id, target.time), { headers });
}

export async function PUT(request: Request, context: Context) {
  if (!allowLocalRequest(request))
    return new Response(null, { status: 403, headers });
  const target = await identity(request, context);
  const value = focusPreferencesSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (
    !target ||
    !value.success ||
    (value.data.runStart !== null &&
      Date.parse(value.data.runStart) !== target.time)
  )
    return new Response(null, { status: 400, headers });

  const saved = await plannerStore().writeRhythm(
    target.id,
    target.time,
    value.data,
    request.headers.get("If-None-Match") === "*",
  );
  return new Response(null, { status: saved ? 204 : 412, headers });
}
