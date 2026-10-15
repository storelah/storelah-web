import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { captureMediaKey } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";
import { mimeOfKey } from "@/lib/audio/formats";
import { getObjectBytes } from "@/lib/storage/s3";

/**
 * GET -> the recorded audio of a capture, streamed from object storage through the app
 * so the bucket stays private. Honours a single `Range` header, which Safari needs to play audio.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/captures/[id]/audio">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const tenantId = await currentTenantId();
  let key: string | null;
  try {
    key = await captureMediaKey(tenantId, id);
  } catch {
    key = null; // a malformed id is simply not found
  }
  if (!key) return NextResponse.json({ error: "No audio for this entry." }, { status: 404 });

  let bytes: Buffer;
  try {
    bytes = await getObjectBytes(key);
  } catch {
    return NextResponse.json({ error: "The audio file is no longer available." }, { status: 404 });
  }
  const headers: Record<string, string> = {
    "Content-Type": mimeOfKey(key),
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    const size = bytes.length;
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    return new Response(new Uint8Array(bytes.subarray(start, end + 1)), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new Response(new Uint8Array(bytes), { headers: { ...headers, "Content-Length": String(bytes.length) } });
}
