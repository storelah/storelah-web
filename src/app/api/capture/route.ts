import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { runCapture } from "@/lib/ai/pipeline";
import { currentTenantId } from "@/lib/db/tenant";
import { captureKey, putObject } from "@/lib/storage/s3";

export const maxDuration = 60;

/**
 * POST multipart/form-data: audio=<wav blob> [appId]
 * POST application/json: { text, appId? }
 * -> { capture, collection }
 */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const tenantId = await currentTenantId();
  try {
    const contentType = req.headers.get("content-type") ?? "";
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
      const result = await runCapture({ tenantId, kind: "voice", appId, audio: { buffer, mimeType: isMp3 ? "audio/mpeg" : "audio/wav", mediaKey } });
      return NextResponse.json(result);
    }
    const { text, appId } = (await req.json()) as { text?: string; appId?: string };
    if (!text?.trim()) return NextResponse.json({ error: "text missing" }, { status: 400 });
    const result = await runCapture({ tenantId, kind: "text", text, appId });
    return NextResponse.json(result);
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
