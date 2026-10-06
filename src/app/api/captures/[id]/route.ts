import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { confirmCapture, discardCapture } from "@/lib/ai/pipeline";
import { currentTenantId } from "@/lib/db/tenant";
import { captureView } from "@/lib/ingest/capture-jobs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET -> { capture, collection?, suggestionFields?, stage, stageDetail, transcript }: one capture as the record button's
 * card shows it. Polled while a capture is "processing" (the transcript appears on it as soon as speech-to-text returns),
 * and read again for captures that finished while the person was away. `stage` is the step a processing capture is on
 * now, written as each starts (src/lib/ingest/stages.ts): transcribing, understanding, filing, extracting (only when the
 * LLM runs) or saving; null before the first and once final. `stageDetail` names the table and app from filing on
 * ({ table: "Expenses", app: "Money" }); `transcript` is what was heard, as soon as speech-to-text returned it.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/captures/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const view = await captureView(await currentTenantId(), id);
  if (!view) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json(view, { headers: { "cache-control": "no-store" } });
}

/**
 * POST { action: "confirm", entries, collectionId? } | { action: "discard" }.
 * `collectionId`: another of the capture's suggested tables.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/captures/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const tenantId = await currentTenantId();
  const body = (await req.json()) as { action: "confirm" | "discard"; entries?: Record<string, unknown>[]; collectionId?: string };
  try {
    if (body.action === "discard") {
      await discardCapture(tenantId, id);
      return NextResponse.json({ ok: true });
    }
    const result = await confirmCapture(tenantId, id, body.entries ?? [], typeof body.collectionId === "string" ? body.collectionId : undefined);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
