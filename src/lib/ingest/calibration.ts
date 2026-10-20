/**
 * Calibration of the routing confidence, per tenant, from that tenant's own capture history.
 *
 * The decision's raw confidence (the fused probability of the winning table, plan.ts fuseRoute) is a model's number. What
 * the auto-save gate needs is "how often was a decision this sure actually right, for this person". From the captures
 * table, each settled capture is one observation of (raw confidence, right?):
 *
 *   saved                       not counted: filed without a question, and nothing yet records a saved row being moved
 *                               or deleted, so every one would read as right. Counting them made the gate feed itself:
 *                               the buckets at the threshold filled with "right", interpolation lifted the values just
 *                               under it over it, those were saved, and so counted as right in turn.
 *   confirmed                   right when the person saved it into the table it was held under (the top suggestion),
 *                               wrong when they picked another one: a correction
 *   discarded                   wrong (it was held as an entry and the person threw it away), unless it was held for a
 *                               reason that is not where it goes, so throwing it away says the entry was unwanted, not
 *                               that the table was wrong: a routed entry held for missing details (decision.unfilled) or
 *                               for a number that reads two ways (decision.decimalsRecovered), for numbers the check
 *                               could not match to what was said even on a second reading (decision.numberCheck.held),
 *                               for numbers EXTRACT was asked to read and failed on (decision.extractFailed),
 *                               a question with no value in it (decision.rescued.asksWithoutValue), or an entry that names nothing
 *                               (decision.rescued.noSubject). A thin entry (rescued.thinEntry) still counts: it is held
 *                               because the person's habits or the decision model doubt the table
 *   failed / processing / held  not counted
 *
 * Observations fall into ten buckets of raw confidence. Each bucket's rate is shrunk towards the raw value by a
 * pseudo-count (CAPTURE_CALIBRATION_PRIOR), made monotone (pool-adjacent violators), and the curve is interpolated
 * between bucket centres. With fewer than CAPTURE_CALIBRATION_MIN observations the raw value is used as is. A raw value
 * under the auto-save gate (CAPTURE_AUTOSAVE_THRESHOLD) is lifted over it only when its own bucket's calibrated rate is
 * over it, never by interpolating towards a neighbouring bucket.
 *
 * Read with one aggregate query per tenant, cached in process (CAPTURE_CALIBRATION_CACHE_MS), and started in parallel
 * with transcription and DECIDE, so it adds nothing to a capture's critical path.
 */
import { sql } from "drizzle-orm";
import type { CaptureConfig } from "./config";
import { failureCode } from "./capture-log";

export const BUCKETS = 10;

/** Observations per raw-confidence bucket (index 0 = [0, 0.1), …, 9 = [0.9, 1]). */
export type CalibrationTable = { n: number[]; right: number[] };

export type Calibrated = {
  raw: number;
  value: number;
  /** Observations behind the curve; 0 when the raw value was used. */
  n: number;
  applied: boolean;
};

export const emptyTable = (): CalibrationTable => ({ n: Array(BUCKETS).fill(0), right: Array(BUCKETS).fill(0) });

export const bucketOf = (raw: number) => Math.min(BUCKETS - 1, Math.max(0, Math.floor(raw * BUCKETS)));

/** Pool-adjacent violators: the closest non-decreasing sequence to `ys` under weights `ws`. */
export function isotonic(ys: number[], ws: number[]): number[] {
  const blocks: { y: number; w: number; len: number }[] = [];
  ys.forEach((y, i) => {
    blocks.push({ y, w: ws[i], len: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].y > blocks[blocks.length - 1].y) {
      const b = blocks.pop()!;
      const a = blocks.pop()!;
      const w = a.w + b.w;
      blocks.push({ y: (a.y * a.w + b.y * b.w) / w, w, len: a.len + b.len });
    }
  });
  return blocks.flatMap((b) => Array(b.len).fill(b.y));
}

/** The calibrated value at each bucket centre: shrunk towards the centre by `prior` pseudo-observations, then monotone. */
export function curve(table: CalibrationTable, prior: number): number[] {
  const centre = (b: number) => (b + 0.5) / BUCKETS;
  const rates = table.n.map((n, b) => (table.right[b] + prior * centre(b)) / (n + prior || 1));
  return isotonic(rates, table.n.map((n) => n + prior));
}

/**
 * Maps a raw confidence through the tenant's curve; the raw value when the history is too thin. A value under the
 * auto-save gate stays under it unless its own bucket's calibrated rate is over the gate too.
 */
export function calibrate(raw: number, table: CalibrationTable | null, cfg: Pick<CaptureConfig, "calibrationMin" | "calibrationPrior" | "autosave">): Calibrated {
  const n = table ? table.n.reduce((a, b) => a + b, 0) : 0;
  if (!table || n < cfg.calibrationMin || !Number.isFinite(raw)) return { raw, value: raw, n: 0, applied: false };
  const ys = curve(table, cfg.calibrationPrior);
  const x = Math.min(1, Math.max(0, raw)) * BUCKETS - 0.5;
  const lo = Math.max(0, Math.min(BUCKETS - 1, Math.floor(x)));
  const hi = Math.min(BUCKETS - 1, lo + 1);
  const f = Math.min(1, Math.max(0, x - lo));
  let value = Math.round((ys[lo] * (1 - f) + ys[hi] * f) * 1000) / 1000;
  // Crossing the gate upwards takes evidence at this confidence, not a neighbour's.
  if (raw < cfg.autosave && value >= cfg.autosave && ys[bucketOf(raw)] < cfg.autosave) value = Math.max(raw, Math.floor(cfg.autosave * 1000 - 1) / 1000);
  return { raw, value, n, applied: true };
}

/** One tenant's observations from its captures of the last 180 days. */
export async function loadCalibration(tenantId: string): Promise<CalibrationTable> {
  const { withTenant } = await import("@/lib/db/client");
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<{ b: number; n: number; right: number }>(sql`
      select least(${BUCKETS - 1}, greatest(0, floor(raw * ${BUCKETS})))::int as b, count(*)::int as n, count(*) filter (where ok)::int as right
      from (
        select
          coalesce(
            (decision->>'rawConfidence')::real,
            case when decision ? 'suggestions' then confidence else (decision->>'targetConfidence')::real end,
            confidence
          ) as raw,
          case
            when status = 'confirmed' then
              coalesce(decision->'settled'->>'collectionId', collection_id::text)
                = coalesce(decision->'suggestions'->0->>'collectionId', decision->'target'->>'collectionId')
            when status = 'discarded'
              and not (decision ? 'unfilled' or decision ? 'decimalsRecovered')
              and not coalesce((decision->'numberCheck'->>'held')::boolean, false)
              and not coalesce((decision->>'extractFailed')::boolean, false)
              and not coalesce(decision->'rescued' ? 'asksWithoutValue' or decision->'rescued' ? 'noSubject', false) then false
          end as ok
        from captures
        where tenant_id = ${tenantId}::uuid
          and status in ('confirmed', 'discarded')
          and created_at > now() - interval '180 days'
          and (decision ? 'suggestions' or jsonb_typeof(decision->'target') = 'object')
      ) x
      where ok is not null and raw is not null
      group by 1`),
  );
  const table = emptyTable();
  for (const r of rows) {
    table.n[r.b] = Number(r.n);
    table.right[r.b] = Number(r.right);
  }
  return table;
}

type Entry = { at: number; value: Promise<CalibrationTable | null> };
const KEY = Symbol.for("storelah.ingest.calibration");
const g = globalThis as unknown as Record<symbol, Map<string, Entry> | undefined>;

/** The tenant's calibration table from the in-process cache, else loaded; null when calibration is off or the read failed. */
export function tenantCalibration(tenantId: string, cfg: Pick<CaptureConfig, "calibration" | "calibrationCacheMs">, now = Date.now()): Promise<CalibrationTable | null> {
  if (!cfg.calibration) return Promise.resolve(null);
  const cache = (g[KEY] ??= new Map());
  const hit = cache.get(tenantId);
  if (hit && now - hit.at < cfg.calibrationCacheMs) return hit.value;
  const value = loadCalibration(tenantId).catch((e: unknown) => {
    console.warn(`[capture] calibration unavailable, using raw confidence: ${failureCode(e)}`);
    cache.delete(tenantId);
    return null;
  });
  cache.set(tenantId, { at: now, value });
  return value;
}
