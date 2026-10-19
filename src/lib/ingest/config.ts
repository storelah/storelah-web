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
   * The auto-save gate: a table won, and its calibrated confidence (src/lib/ingest/calibration.ts) must reach this for
   * the entry to be saved without a question; under it the entry is held for confirmation with the top two tables
   * (CAPTURE_AUTOSAVE_THRESHOLD; 0 = never hold). CAPTURE_HOLD_BELOW, its old name, is still read when it is unset.
   */
  autosave: number;
  /** How strongly fill-ability (can the table's fields take the parsed values?) moves a table's score (CAPTURE_FILL_WEIGHT; 0 = off). */
  fillWeight: number;
  /** How strongly the person's own similar past entries move a table's score (CAPTURE_MEMORY_WEIGHT; 0 = off). */
  memoryWeight: number;
  /**
   * How strongly the shape of the person's past entries moves a table's score: entries said the same way (the same kinds
   * of values, with or without words) went there before (CAPTURE_HABIT_WEIGHT; 0 = off).
   */
  habitWeight: number;
  /** How strongly the person's own records whose text reads like this entry's words move a table's score (CAPTURE_AFFINITY_WEIGHT; 0 = off). */
  affinityWeight: number;
  /**
   * A table whose money fields are in another currency than the one the entry named, with no field recording the
   * currency, is multiplied by this: it would store the amount as the wrong money (CAPTURE_CURRENCY_MISMATCH; 1 = off).
   */
  currencyMismatch: number;
  /**
   * A money table whose money goes the other way than the entry says (it pays money out; the entry says money comes to
   * the person: "<name> owes me <amount>") is multiplied by this (CAPTURE_DIRECTION_MISMATCH; 1 = off).
   */
  directionMismatch: number;
  /**
   * "None of these" is multiplied by this when the utterance carries values (an amount, a number, a date) and some table
   * can take all of them, so a plain entry is not vetoed for being short or verbless (CAPTURE_NONE_DISCOUNT; 1 = off).
   */
  noneDiscount: number;
  /** Retrieve similar past captures and recent rows as context for DECIDE and EXTRACT (CAPTURE_MEMORY; "false" = off). */
  memory: boolean;
  /**
   * An entry of one unfamiliar word and a bare number (plan.ts thinEntry) is saved without a question only when the
   * decision model gave its table at least this much itself (CAPTURE_THIN_SURE; 0 = never hold for it).
   */
  thinSure: number;
  /** How long a tenant's habits (past captures' shapes, their records' words) are reused in process (CAPTURE_HABITS_CACHE_MS). */
  habitsCacheMs: number;
  /** The longest the memory lookup may hold up DECIDE; slower lookups are dropped for this capture (CAPTURE_MEMORY_BUDGET_MS). */
  memoryBudgetMs: number;
  /** Map raw routing confidence through the tenant's own history before the auto-save gate (CAPTURE_CALIBRATION; "false" = off). */
  calibration: boolean;
  /** Settled captures a tenant needs before its history moves the confidence at all (CAPTURE_CALIBRATION_MIN). */
  calibrationMin: number;
  /** Pseudo-count pulling each confidence bucket towards the raw value, so thin buckets barely move it (CAPTURE_CALIBRATION_PRIOR). */
  calibrationPrior: number;
  /** How long a tenant's calibration table is reused in process (CAPTURE_CALIBRATION_CACHE_MS). */
  calibrationCacheMs: number;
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
    autosave: num("CAPTURE_AUTOSAVE_THRESHOLD", num("CAPTURE_HOLD_BELOW", 0.6)),
    fillWeight: num("CAPTURE_FILL_WEIGHT", 1),
    memoryWeight: num("CAPTURE_MEMORY_WEIGHT", 1.5),
    noneDiscount: num("CAPTURE_NONE_DISCOUNT", 0.35),
    habitWeight: num("CAPTURE_HABIT_WEIGHT", 1),
    affinityWeight: num("CAPTURE_AFFINITY_WEIGHT", 1.5),
    currencyMismatch: num("CAPTURE_CURRENCY_MISMATCH", 0.25),
    directionMismatch: num("CAPTURE_DIRECTION_MISMATCH", 0.35),
    memory: process.env.CAPTURE_MEMORY !== "false",
    memoryBudgetMs: num("CAPTURE_MEMORY_BUDGET_MS", 150),
    habitsCacheMs: num("CAPTURE_HABITS_CACHE_MS", 300_000),
    thinSure: num("CAPTURE_THIN_SURE", 0.85),
    calibration: process.env.CAPTURE_CALIBRATION !== "false",
    calibrationMin: num("CAPTURE_CALIBRATION_MIN", 20),
    calibrationPrior: num("CAPTURE_CALIBRATION_PRIOR", 8),
    calibrationCacheMs: num("CAPTURE_CALIBRATION_CACHE_MS", 600_000),
    spanWords: num("CAPTURE_SPAN_WORDS", 8),
    noteWords: num("CAPTURE_NOTE_WORDS", 40),
    schemaCacheMs: num("CAPTURE_SCHEMA_CACHE_MS", 45_000),
    timeZone: process.env.CAPTURE_TIME_ZONE || "Asia/Kuala_Lumpur",
  };
}
