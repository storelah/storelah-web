/**
 * Transcribes one WAV/MP3 file the way a capture does (OpenRouter, hedged) and prints the result.
 * Usage: pnpm stt:check <file> [term,term,...]   (the optional terms go as xAI key terms when OPENROUTER_STT_KEYTERMS=true)
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { transcribe } from "@/lib/ai/asr";
import { env } from "@/lib/env";

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("usage: pnpm stt:check <audio.wav|audio.mp3> [term,term,...]");
  const terms = process.argv[3]?.split(",").map((s) => s.trim()).filter(Boolean);
  console.log("model", env.stt().model);
  const r = await transcribe(readFileSync(file), file.endsWith(".mp3") ? "audio/mpeg" : "audio/wav", terms);
  console.log(r);
}
main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
