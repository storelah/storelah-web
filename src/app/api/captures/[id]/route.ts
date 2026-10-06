import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { confirmCapture, discardCapture } from "@/lib/ai/pipeline";
import { currentTenantId } from "@/lib/db/tenant";
import { captureView, forceIngestCapture } from "@/lib/ingest/capture-jobs";
import { withUsageRequest } from "@/lib/usage/context";

/** { action: "ingest" } runs the pipeline in the request (fast path on a known transcript; the LLM when it is needed). */
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET -> { capture, collection?, suggestionFields?, intent, stage, stageDetail, transcript }: one capture as the record button's card shows it. Polled while a capture is
 * "processing" (the transcript appears on it as soon as speech-to-text returns), and read again for captures that
 * finished while the person was away. `intent` (decision.intent) appears as soon as Jev has answered, before the entry is
 * filed; `intent.handoff` true means the voice agent replies to this capture (status "handed_off", or saved /
 * needs_confirmation for an entry plus a question). `stage` is the step a processing capture is on now, written as each
 * starts (src/lib/ingest/stages.ts): transcribing, understanding, filing, extracting (only when the LLM runs), saving,
 * or handing_off; null before the first and once final. `stageDetail` names the table and app from filing on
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
 * POST { action: "confirm", entries, collectionId? } | { action: "discard" } | { action: "ingest" }.
 * `collectionId`: another of the capture's suggested tables. "ingest": save a handed-off capture as an entry after all
 * (the pipeline runs again on its transcript with the intent ignored, into the same row); idempotent, answers with the
 * capture view (as GET) whatever the row's state.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/captures/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const tenantId = await currentTenantId();
  const body = (await req.json()) as { action: "confirm" | "discard" | "ingest"; entries?: Record<string, unknown>[]; collectionId?: string };
  try {
    if (body.action === "ingest") {
      if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
      const { userId } = await requireAccess();
      // Model calls of the re-run are billed to this user as data ingestion, like the original capture.
      const outcome = await withUsageRequest({ flow: "ingest", userId, tenantId }, () => forceIngestCapture(tenantId, id));
      if (outcome === "not_found") return NextResponse.json({ error: "Not found." }, { status: 404 });
      const view = await captureView(tenantId, id);
      if (!view) return NextResponse.json({ error: "Not found." }, { status: 404 });
      return NextResponse.json(view, { headers: { "cache-control": "no-store" } });
    }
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
