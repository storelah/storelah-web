import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { runCapture, type CaptureInput } from "@/lib/ai/pipeline";
import { currentTenantId } from "@/lib/db/tenant";
import { captureKey, putObject } from "@/lib/storage/s3";
import { withUsageRequest } from "@/lib/usage/context";

export const maxDuration = 60;

/**
 * POST multipart/form-data: audio=<wav blob> [appId]
 * POST application/json: { text, appId? }
 * -> NDJSON lines: { type: "transcript", text } as soon as it is known, then { type: "result", capture, collection } (or { type: "error" })
 */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  // Every model call of this capture (speech-to-text, decide, extract) is logged as data ingestion for this user,
  // including the ones still running in the response stream after this handler has returned.
  return withUsageRequest({ flow: "ingest", userId, tenantId }, () => capture(req, tenantId));
}

async function capture(req: Request, tenantId: string): Promise<Response> {
  try {
    const contentType = req.headers.get("content-type") ?? "";
    let input: Omit<CaptureInput, "onTranscript">;
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("audio");
      const appId = (form.get("appId") as string | null) || undefined;
      if (!(file instanceof Blob)) return NextResponse.json({ error: "audio file missing" }, { status: 400 });
      const buffer = Buffer.from(await file.arrayBuffer());
      const isMp3 = file.type === "audio/mpeg";
      const mediaKey = captureKey(tenantId, isMp3 ? "mp3" : "wav");
      // Store the raw audio first so a failed transcription can be retried and the entry audited.
      await putObject(mediaKey, buffer, isMp3 ? "audio/mpeg" : "audio/wav");
      input = { tenantId, kind: "voice", appId, audio: { buffer, mimeType: isMp3 ? "audio/mpeg" : "audio/wav", mediaKey } };
    } else {
      const { text, appId } = (await req.json()) as { text?: string; appId?: string };
      if (!text?.trim()) return NextResponse.json({ error: "text missing" }, { status: 400 });
      input = { tenantId, kind: "text", text, appId };
    }
    // Newline-delimited JSON: the transcript is sent as soon as speech-to-text returns, the result at the end.
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: Record<string, unknown>) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        try {
          const result = await runCapture({ ...input, onTranscript: (text, language) => send({ type: "transcript", text, language }) });
          send({ type: "result", ...result });
        } catch (e) {
          console.error(e);
          send({ type: "error", error: (e as Error).message });
        }
        controller.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-cache" } });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
