/**
 * Transcribes one audio file (WAV, MP3, WebM, M4A, Ogg) the way a capture is: re-encoded to Ogg/Opus, then Microsoft
 * speech-to-text with the hedge (src/lib/ai/asr.ts). Prints the transcript and every request. Usage: pnpm stt:check <file>
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { transcribe } from "@/lib/ai/asr";
import { env } from "@/lib/env";
import { mimeOfKey } from "@/lib/audio/formats";

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("usage: pnpm stt:check <audio file>");
  const cfg = env.stt();
  console.log("route", cfg.route === "openrouter" ? { route: cfg.route, model: cfg.model } : cfg);
  const r = await transcribe(readFileSync(file), mimeOfKey(file));
  console.log(r);
  process.exit(0);
}
main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
