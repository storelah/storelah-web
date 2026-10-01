import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { confirmCapture, discardCapture } from "@/lib/ai/pipeline";
import { currentTenantId } from "@/lib/db/tenant";

/** POST { action: "confirm", entries } | { action: "discard" } */
export async function POST(req: Request, ctx: RouteContext<"/api/captures/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const tenantId = await currentTenantId();
  const body = (await req.json()) as { action: "confirm" | "discard"; entries?: Record<string, unknown>[] };
  try {
    if (body.action === "discard") {
      await discardCapture(tenantId, id);
      return NextResponse.json({ ok: true });
    }
    const result = await confirmCapture(tenantId, id, body.entries ?? []);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
