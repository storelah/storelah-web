/**
 * Tunables of the web capture pipeline (src/lib/ai/pipeline.ts), all from the environment so the benchmark can move
 * them without a code change. Read on every capture (cheap), so a changed env applies on the next request in dev.
 */

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export type CaptureConfig = {
  /** Minimum probability for a select-field label from Jev to be used (CAPTURE_T_LABEL). */
  label: number;
  /** Minimum probability for Jev's pick among several parsed amounts or dates (CAPTURE_T_PICK). */
  pick: number;
  /**
   * "None of these" won, but the best real table still got at least this much: held for confirmation with the top
   * two tables as suggestions instead of failing (CAPTURE_RESCUE_TABLE).
   */
  rescueTable: number;
  /**
   * "None of these" won and the utterance looks like an entry (an amount, a quantity, a date): held for confirmation
   * when the best real table got at least this much (CAPTURE_RESCUE_FLOOR). Below it, or for chit-chat, "failed".
   */
  rescueFloor: number;
  /**
   * A table won, but the decision's confidence (the lower of the app's and the table's) is under this: held for
   * confirmation with the top two tables instead of saved, so the person settles it (CAPTURE_HOLD_BELOW; 0 = never).
   */
  holdBelow: number;
  /** Longest cleaned transcript span (in words) the fast path puts into a short text field such as an item or title (CAPTURE_SPAN_WORDS). */
  spanWords: number;
  /** Longest span (in words) for a note-like text field (notes, description, details) (CAPTURE_NOTE_WORDS). */
  noteWords: number;
  /** How long the per-tenant list of apps, tables and fields is reused before it is read again (CAPTURE_SCHEMA_CACHE_MS; 0 = off). */
  schemaCacheMs: number;
  /** Time zone of "today", "now" and relative dates (CAPTURE_TIME_ZONE). */
  timeZone: string;
};

export function captureConfig(): CaptureConfig {
  return {
    label: num("CAPTURE_T_LABEL", 0.5),
    pick: num("CAPTURE_T_PICK", 0.6),
    rescueTable: num("CAPTURE_RESCUE_TABLE", 0.2),
    rescueFloor: num("CAPTURE_RESCUE_FLOOR", 0.05),
    holdBelow: num("CAPTURE_HOLD_BELOW", 0.6),
    spanWords: num("CAPTURE_SPAN_WORDS", 8),
    noteWords: num("CAPTURE_NOTE_WORDS", 40),
    schemaCacheMs: num("CAPTURE_SCHEMA_CACHE_MS", 45_000),
    timeZone: process.env.CAPTURE_TIME_ZONE || "Asia/Kuala_Lumpur",
  };
}
