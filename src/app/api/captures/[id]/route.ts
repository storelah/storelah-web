import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { confirmCapture, discardCapture, heldCaptureState, NOT_HELD } from "@/lib/ai/pipeline";
import { rateLimit } from "@/lib/rate-limit";
import { limitErrorMessage } from "@/lib/record-limits";
import { isBlankRecord } from "@/lib/registry/validate";
import { currentTenantId } from "@/lib/db/tenant";
import { captureAction, captureEntries, devicePosition, jsonObject } from "@/lib/route-checks";
import { locateCapture } from "@/lib/ingest/locate";
import { captureView } from "@/lib/ingest/capture-jobs";
import { withUsageRequest } from "@/lib/usage/context";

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
 * POST { action: "confirm", entries?, collectionId? } | { action: "discard" } | { action: "locate", location }.
 * `collectionId`: the table to save into, any of the person's (default: the one the capture was held under).
 * `entries`: the rows as the person edited them; left out, the server uses the rows built for that table or extracts
 * them from the transcript (confirmCapture), so that model call is logged as data ingestion for this user.
 * "locate": the device's position `{ lat, lng, accuracy?, label? }`, sent once the capture was filed into a table with a
 * location field; its entries' empty places are filled (src/lib/ingest/locate.ts) -> { ok: true, located }.
 * 404 when this workspace has no such capture; 400 NOT_HELD when a confirm or discard finds it no longer held (a locate
 * is for a capture already saved, so it is not refused). Neither counts against the quota.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/captures/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  const body = (await jsonObject(req)) ?? {};
  const action = captureAction(body);
  if (!action) return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  // A confirm's rows must each be an object; checked before the capture is looked up or anything is counted (as
  // /api/records checks its row). A discard sends none.
  // Rows sent with no value at all are refused here too, before the quota (confirmCapture's own check, editedRows, also
  // drops keys the table does not have; it needs the table, so it runs after the count).
  const entries = action === "confirm" ? captureEntries(body) : [];
  if (!entries || (entries.length > 0 && entries.every(isBlankRecord))) return NextResponse.json({ ok: false, errors: ["Fill in at least one field."] }, { status: 400 });
  // Looked up before anything is counted: a capture this workspace does not have is not found (as GET says), and one
  // no longer held is refused, without using up the person's weekly Ingest quota on a request that saves nothing.
  // A locate is sent after the capture was saved, so only a confirm or discard needs it still held.
  const held = await heldCaptureState(tenantId, id);
  if (!held) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (held === "settled" && action !== "locate") return NextResponse.json({ error: NOT_HELD }, { status: 400 });
  // Confirming can run the extraction model, so it counts with the captures (src/lib/rate-limit.ts); discarding is free.
  if (action === "confirm") {
    const limited = await rateLimit("capture", userId);
    if (limited) return limited;
  }
  try {
    if (action === "locate") {
      const pos = devicePosition(body);
      if (!pos) return NextResponse.json({ error: "Location missing." }, { status: 400 });
      // Best effort: a failure leaves the entry without a place. Only the error's name and code are logged, never the
      // error itself (its query parameters would carry the position).
      const located = await locateCapture(tenantId, id, pos).catch((e: unknown) => {
        logFailure("locate", id, e);
        return 0;
      });
      return NextResponse.json({ ok: true, located });
    }
    if (action === "discard") {
      await discardCapture(tenantId, id);
      return NextResponse.json({ ok: true });
    }
    const collectionId = typeof body.collectionId === "string" && UUID.test(body.collectionId) ? body.collectionId : undefined;
    const result = await withUsageRequest({ flow: "ingest", userId, tenantId }, () => confirmCapture(tenantId, id, entries, collectionId));
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    // The person's own errors are said as they are (a capture no longer held, a full table); anything else is logged
    // and said plainly, never as the raw error.
    const known = (e as Error).message === NOT_HELD ? NOT_HELD : limitErrorMessage(e);
    if (known) return NextResponse.json({ error: known }, { status: 400 });
    logFailure(action, id, e);
    return NextResponse.json({ error: "Could not save it. Try again." }, { status: 500 });
  }
}

/**
 * A failed action, logged by the error's name and code only: never the error itself, whose query parameters can carry
 * an entry's values (a place's coordinates included).
 */
function logFailure(action: string, id: string, e: unknown) {
  const name = (e as Error | null)?.name ?? "Error";
  const code = ((e as { cause?: { code?: string } } | null)?.cause ?? (e as { code?: string } | null))?.code;
  console.error(`[captures] ${action} failed for ${id}: ${name}${code ? ` (${code})` : ""}`);
}
