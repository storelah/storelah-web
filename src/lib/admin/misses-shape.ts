/**
 * Capture misses for the admin users page: a captured entry (voice or text) that its owner changed soon after the
 * capture saved it, so the capture did not store what they meant. Counted in a window the admin picks when reading:
 * one miss per entry however many times it was changed; ticks never count. The windows and the counting, pure, so the
 * users list (a client component) switches windows without a fetch; the query is ./misses.ts.
 */
import { EDIT_LOG_HORIZON_MS } from "@/lib/record-edits";

const MINUTE = 60 * 1000;

/** The windows the admin page offers, narrowest first. None may be wider than what changeRecord logs. */
export const MISS_WINDOWS = [
  { key: "5m", label: "5 min", ms: 5 * MINUTE },
  { key: "30m", label: "30 min", ms: 30 * MINUTE },
  { key: "24h", label: "24 h", ms: EDIT_LOG_HORIZON_MS },
] as const;
export type MissWindow = (typeof MISS_WINDOWS)[number]["key"];
export const DEFAULT_MISS_WINDOW: MissWindow = "30m";

/** Misses per window for one workspace, and how many entries its captures saved (the rate's denominator). */
export type MissCounts = { captured: number; misses: Record<MissWindow, number> };

/** One changed entry: its workspace and how long after the capture saved it the first correction came. */
export type EditedEntry = { tenantId: string; firstGapMs: number };

const noMisses = (): Record<MissWindow, number> => Object.fromEntries(MISS_WINDOWS.map((w) => [w.key, 0])) as Record<MissWindow, number>;

/**
 * Misses per workspace and window: an entry is a miss in every window its first correction falls inside (so a wider
 * window never counts fewer). Each entry comes once (the query keeps its earliest correction), so changing it again
 * adds nothing.
 */
export function countMisses(edited: readonly EditedEntry[], captured: ReadonlyMap<string, number>): Map<string, MissCounts> {
  const out = new Map<string, MissCounts>();
  const at = (tenantId: string) => {
    let c = out.get(tenantId);
    if (!c) out.set(tenantId, (c = { captured: captured.get(tenantId) ?? 0, misses: noMisses() }));
    return c;
  };
  for (const [tenantId] of captured) at(tenantId);
  for (const e of edited) {
    const c = at(e.tenantId);
    for (const w of MISS_WINDOWS) if (e.firstGapMs <= w.ms) c.misses[w.key] += 1;
  }
  return out;
}

/** Misses as a share of captured entries, 0 to 1; null with nothing captured. */
export function missRate(misses: number, captured: number): number | null {
  return captured > 0 ? Math.min(1, misses / captured) : null;
}

/**
 * Totals across workspaces, for the page's summary card, from each user's workspace and its counts: a workspace two
 * users share counts once.
 */
export function totalMisses(all: Iterable<readonly [tenantId: string, counts: MissCounts]>): MissCounts {
  const total: MissCounts = { captured: 0, misses: noMisses() };
  const seen = new Set<string>();
  for (const [tenantId, c] of all) {
    if (seen.has(tenantId)) continue;
    seen.add(tenantId);
    total.captured += c.captured;
    for (const w of MISS_WINDOWS) total.misses[w.key] += c.misses[w.key];
  }
  return total;
}

