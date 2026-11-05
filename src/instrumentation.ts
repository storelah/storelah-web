/**
 * Runs once when a Next.js server instance starts (Next 16 instrumentation `register`). On the Node.js runtime it
 * starts the capture resume sweep (src/lib/ingest/capture-jobs.ts): captures left "processing" by a crash or a deploy
 * are picked up again a few seconds after boot, then checked once a minute. It also starts the money engine's payday job
 * (src/lib/money/tick.ts) on the same schedule. Each has its own switch: CAPTURE_JOBS_DISABLED and MONEY_TICK_DISABLED.
 * Not during `next build`, and not on the Edge runtime (no database driver there).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.CAPTURE_JOBS_DISABLED !== "true") {
    const { startCaptureSweeper } = await import("./lib/ingest/capture-jobs");
    startCaptureSweeper();
  }
  if (process.env.MONEY_TICK_DISABLED !== "true") {
    const { startMoneyTick } = await import("./lib/money/tick");
    startMoneyTick();
  }
}
