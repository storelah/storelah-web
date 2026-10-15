/**
 * Runs once when a Next.js server instance starts (Next 16 instrumentation `register`). On the Node.js runtime it
 * starts the capture resume sweep (src/lib/ingest/capture-jobs.ts): captures left "processing" by a crash or a deploy
 * are picked up again a few seconds after boot, then checked once a minute; and it warms the speech-to-text
 * connections (startSttWarmer). Not during `next build`, and not on the
 * Edge runtime (no database driver there).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.CAPTURE_JOBS_DISABLED === "true") return;
  const { startCaptureSweeper } = await import("./lib/ingest/capture-jobs");
  startCaptureSweeper();
  // Keeps warm connections to openrouter.ai for capture speech-to-text (src/lib/ai/asr.ts).
  const { startSttWarmer } = await import("./lib/ai/asr");
  startSttWarmer();
}
