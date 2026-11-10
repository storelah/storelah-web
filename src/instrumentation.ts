/**
 * Runs once when a Next.js server instance starts (Next 16 instrumentation `register`). On the Node.js runtime it
 * starts the capture resume sweep (src/lib/ingest/capture-jobs.ts): captures left "processing" by a crash or a deploy
 * are picked up again a few seconds after boot, then checked once a minute. It also starts the money engine's payday job
 * (src/lib/money/tick.ts) on the same schedule, and the notification rules' job (src/lib/notify/tick.ts), which stores
 * the lines the templates' rules keep in Notifications. Each has its own switch: CAPTURE_JOBS_DISABLED,
 * MONEY_TICK_DISABLED and NOTIFY_TICK_DISABLED.
 * Not during `next build`, and not on the Edge runtime (no database driver there). It refuses to start with
 * `MONEY_TODAY` set in production (src/lib/money/clock.ts).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  // A pinned day is for local runs only: refuse to start with one in production.
  const { moneyTodayRefusal } = await import("./lib/money/clock");
  const refused = moneyTodayRefusal();
  if (refused) throw new Error(refused);
  if (process.env.CAPTURE_JOBS_DISABLED !== "true") {
    const { startCaptureSweeper } = await import("./lib/ingest/capture-jobs");
    startCaptureSweeper();
  }
  if (process.env.MONEY_TICK_DISABLED !== "true") {
    const { startMoneyTick } = await import("./lib/money/tick");
    startMoneyTick();
  }
  if (process.env.NOTIFY_TICK_DISABLED !== "true") {
    const { startNotifyTick } = await import("./lib/notify/tick");
    startNotifyTick();
  }
}
