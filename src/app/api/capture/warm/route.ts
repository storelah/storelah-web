import { guardApi } from "@/lib/access";
import { warmStt } from "@/lib/ai/asr";

/**
 * POST -> 204. Sent by the capture dock when the microphone opens and every few seconds while it records: keeps this
 * server's connection to the speech-to-text provider open (src/lib/ai/asr.ts warmStt), and the browser's connection to
 * this server, so the upload and the transcription that follow the tap skip their handshakes. Nothing is stored.
 */
export async function POST() {
  const denied = await guardApi();
  if (denied) return denied;
  warmStt();
  return new Response(null, { status: 204 });
}
