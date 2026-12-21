import { plannerStore } from "@/lib/planner-store";
import {
  allowLocalRequest,
  localResponseHeaders as headers,
} from "@/lib/local-request";
import { legacyPlannerSchema, snapshotSchema } from "@/lib/planner-data";

export const runtime = "nodejs";

export async function GET(request: Request) {
  if (!allowLocalRequest(request))
    return new Response(null, { status: 403, headers });
  return Response.json(await plannerStore().readPlanner(), { headers });
}

export async function PUT(request: Request) {
  if (!allowLocalRequest(request))
    return new Response(null, { status: 403, headers });
  if (request.headers.get("X-Haru-Format") !== "2")
    return new Response("앱을 새로고침해 주세요.", { status: 426, headers });
  const input = snapshotSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!input.success) return new Response(null, { status: 400, headers });

  const saved = await plannerStore().writePlanner(
    input.data.revision,
    input.data.data,
  );
  return saved
    ? Response.json(saved, { headers })
    : new Response(null, { status: 409, headers });
}

export async function POST(request: Request) {
  if (!allowLocalRequest(request))
    return new Response(null, { status: 403, headers });
  const input = legacyPlannerSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!input.success) return new Response(null, { status: 400, headers });
  return Response.json(await plannerStore().importPlanner(input.data), {
    headers,
  });
}
