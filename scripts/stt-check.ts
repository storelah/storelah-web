/** Transcribes one WAV/MP3 file through the configured route and prints the result. Usage: pnpm stt:check <file> */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { transcribe } from "@/lib/ai/asr";
import { env } from "@/lib/env";

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("usage: pnpm stt:check <audio.wav|audio.mp3>");
  const cfg = env.stt();
  console.log("route", cfg.route === "openrouter" ? { route: cfg.route, model: cfg.model } : cfg);
  const r = await transcribe(readFileSync(file), file.endsWith(".mp3") ? "audio/mpeg" : "audio/wav");
  console.log(r);
}
main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
