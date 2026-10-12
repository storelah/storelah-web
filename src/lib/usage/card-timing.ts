/**
 * Per-card query timing on the app page: every data card's load (src/components/renderer/Renderer.tsx) is timed here,
 * from the start of its query to its data, so pool queueing counts too: it is the wait the person sees.
 *
 *  - every load is a timing sample in latency_daily (scope "step", name `card.<type>`, through logTiming: a push onto
 *    the usage buffer, no I/O on the request), so /admin/costs "Where the time goes" shows each card type's latency;
 *  - a load slower than SLOW_CARD_MS (env, default 300) also writes one structured line to the server log, with the
 *    component, its collection, the time and the rows it returned, to find the first real bottlenecks.
 */
import { logTiming } from "./queue";

/** A card load at or above this many ms is logged as slow. */
export const SLOW_CARD_MS = (() => {
  const v = Number(process.env.SLOW_CARD_MS);
  return Number.isFinite(v) && v > 0 ? v : 300;
})();

export type CardMeta = { type: string; componentId: string; collectionId: string };

/** Rows a load returned, when that is cheap to tell (a list of points or rows). */
function rowsOf(data: unknown): number | undefined {
  if (Array.isArray(data)) return data.length;
  return undefined;
}

/** Runs one card's load and records how long it took. Never changes the result or the error. */
export async function timeCard<T>(card: CardMeta, load: () => Promise<T>): Promise<T> {
  const start = performance.now();
  let data: T | undefined;
  let error = false;
  try {
    data = await load();
    return data;
  } catch (e) {
    error = true;
    throw e;
  } finally {
    const ms = Math.round(performance.now() - start);
    logTiming({ scope: "step", name: `card.${card.type}`, durationMs: ms, error });
    if (ms >= SLOW_CARD_MS) {
      console.warn(JSON.stringify({ event: "slow_card", ...card, ms, rows: rowsOf(data), error, thresholdMs: SLOW_CARD_MS }));
    }
  }
}
