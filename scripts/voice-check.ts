/** Runs one WAV through the whole capture pipeline (store, transcribe, decide, extract, save) and prints each stage. Usage: pnpm voice:check <file.wav> [tenantId] */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { runCapture } from "@/lib/ai/pipeline";
import { pool } from "@/lib/db/client";
import { DEMO_TENANT_ID } from "@/lib/db/tenant";
import { captureKey, putObject } from "@/lib/storage/s3";

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("usage: pnpm voice:check <audio.wav> [tenantId]");
  const tenantId = process.argv[3] ?? DEMO_TENANT_ID;
  const buffer = readFileSync(file);
  const mediaKey = captureKey(tenantId, "wav");
  await putObject(mediaKey, buffer, "audio/wav");
  const t0 = Date.now();
  const r = await runCapture({
    tenantId,
    kind: "voice",
    audio: { buffer, mimeType: "audio/wav", mediaKey },
    onTranscript: (text, language) => console.log(`[${Date.now() - t0} ms] transcript: "${text}" (${language ?? "?"})`),
  });
  const d = r.capture.decision as Record<string, unknown>;
  console.log(`[${Date.now() - t0} ms] ${r.capture.status} | confidence ${r.capture.confidence} | ${r.collection ? `${r.collection.appName} › ${r.collection.label}` : "-"}`);
  console.log("stt", d.stt, "| timings", r.capture.timings);
  console.log("entries", r.capture.entries, r.capture.error ? `| ${r.capture.error}` : "");
  await pool.end();
}
main().catch(async (e) => {
  console.error((e as Error).message);
  await pool.end();
  process.exit(1);
});
