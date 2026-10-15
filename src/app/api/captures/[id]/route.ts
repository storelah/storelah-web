import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { confirmCapture, discardCapture, NOT_HELD } from "@/lib/ai/pipeline";
import { limitErrorMessage } from "@/lib/record-limits";
import { currentTenantId } from "@/lib/db/tenant";
import { captureView, retryCapture } from "@/lib/ingest/capture-jobs";
import { currentUsage, withUsageRequest } from "@/lib/usage/context";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET -> { capture, collection?, suggestionFields?, places?, stage, stageDetail, transcript }: one capture as the record button's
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
 * POST { action: "confirm", entries?, collectionId? } | { action: "discard" } | { action: "retry" }.
 * `retry`: a capture that ended because speech-to-text did not answer is run again from its stored audio (202, then
 * followed like a new one); 409 when it cannot be retried.
 * `collectionId`: the table to save into, any of the person's (default: the one the capture was held under).
 * `entries`: the rows as the person edited them; left out, the server uses the rows built for that table or extracts
 * them from the transcript (confirmCapture), so that model call is logged as data ingestion for this user.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/captures/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  const body = (await req.json()) as { action: "confirm" | "discard" | "retry"; entries?: Record<string, unknown>[]; collectionId?: string };
  try {
    if (body.action === "retry") {
      const row = await withUsageRequest({ flow: "ingest", userId, tenantId }, () => retryCapture(tenantId, id, currentUsage()!));
      if (!row) return NextResponse.json({ error: "This entry can no longer be tried again." }, { status: 409 });
      return NextResponse.json({ captureId: row.id, status: row.status }, { status: 202 });
    }
    if (body.action === "discard") {
      await discardCapture(tenantId, id);
      return NextResponse.json({ ok: true });
    }
    const entries = Array.isArray(body.entries) ? body.entries : [];
    const collectionId = typeof body.collectionId === "string" && UUID.test(body.collectionId) ? body.collectionId : undefined;
    const result = await withUsageRequest({ flow: "ingest", userId, tenantId }, () => confirmCapture(tenantId, id, entries, collectionId));
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    // The person's own errors are said as they are (a capture no longer held, a full table); anything else is logged
    // and said plainly, never as the raw error.
    const known = (e as Error).message === NOT_HELD ? NOT_HELD : limitErrorMessage(e);
    if (known) return NextResponse.json({ error: known }, { status: 400 });
    console.error(`[captures] ${body.action} failed for ${id}:`, e);
    return NextResponse.json({ error: "Could not save it. Try again." }, { status: 500 });
  }
}
