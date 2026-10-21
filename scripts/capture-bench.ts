/**
 * Replay benchmark of web-microphone ingestion. Every labelled voice capture's stored audio is fetched from the bucket
 * and run through the capture pipeline again (`runCapture`, the same entry point POST /api/capture calls), then scored
 * against agent/tests/fixtures/capture-labels.json. Rules and results: docs/research/capture-benchmark.md.
 *
 * Nothing lands in the user's data: the source tenant's apps, tables and fields are copied into a throwaway tenant,
 * the replay writes its captures and records there, and that tenant is deleted (cascade) at the end. The upload is not
 * part of the measurement (the audio is already stored; its key is passed as is). LangSmith tracing is off and usage
 * rows are not written to the usage tables (pass --log-usage to keep them); calls are still observed in process to
 * cost the run.
 *
 * Usage: pnpm capture:bench [--stt openrouter] [--limit N] [--concurrency 3] [--label baseline|after]
 *                           [--out .agent-logs/capture-bench-<label>.json] [--labels <file>] [--ids id1,id2] [--log-usage] [--trace]
 *                           [--transcripts agent/tests/fixtures/capture-transcripts.json]
 *        pnpm capture:bench --rescore <result.json> [--labels <file>]   re-scores a finished run against edited labels, no model calls
 *
 * --transcripts <file>: a JSON map of capture id → transcript ({ transcripts: {...} } or the bare map). Speech-to-text is
 * stubbed to answer with that text: the OpenRouter transcription request (global fetch) is answered in process, so the
 * capture stays kind "voice" and every voice-only path (hedging, echo strip, cleaning) still runs, with no paid STT call.
 * Labels v2 (capture-labels-v2.json) also score the extracted values field by field (see fieldScores).
 */
import { config } from "dotenv";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";

config({ quiet: true });

type Args = { rescore?: string; stt: "openrouter"; limit?: number; concurrency: number; label: string; out?: string; labels: string; transcripts?: string; ids?: string[]; logUsage: boolean; trace: boolean };

function parseArgs(argv: string[]): Args {
  const get = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  // Captures transcribe on OpenRouter only (src/lib/ai/asr.ts); the Qwen3-ASR pass of older runs is gone.
  const stt = get("stt") ?? "openrouter";
  if (stt !== "openrouter") throw new Error("--stt must be openrouter: captures no longer use Qwen3-ASR");
  const limit = get("limit");
  return {
    rescore: get("rescore"),
    stt,
    limit: limit ? Number(limit) : undefined,
    concurrency: Number(get("concurrency") ?? 3),
    label: get("label") ?? "baseline",
    out: get("out"),
    labels: get("labels") ?? "agent/tests/fixtures/capture-labels-v2.json",
    transcripts: get("transcripts"),
    ids: get("ids")?.split(","),
    logUsage: argv.includes("--log-usage"),
    trace: argv.includes("--trace"),
  };
}

type Label = {
  id: string;
  transcript: string;
  originalStatus: string;
  expect: "entry" | "not_an_entry";
  /** Acceptable "<app slug>/<table key>" targets; empty for not_an_entry. */
  tables: string[];
  /** Expected money amounts, one per row; null when not scored (no amount said, or not heard). */
  amounts: number[] | null;
  amountsAlt?: number[][];
  entries: number | null;
  dateOffsetDays?: number;
  confidence: "high" | "medium" | "low";
  why: string;
  /** v2: the one table the entry belongs in, or "none" when no current table fits (left out of the routing headline). */
  target?: string;
  /** v2: the expected rows; a field missing from `values` is expected null, `alt` lists other acceptable values. */
  rows?: ExpectedRow[];
  /** v2: the frozen transcript the rows were judged from. */
  heard?: string;
  notes?: string;
};
type DateSpec = { offsetDays?: number; offsetMonths?: number };
type Expected = string | number | null | DateSpec;
type ExpectedRow = { values: Record<string, Expected>; alt?: Record<string, Expected[]> };
type FieldSpec = { type: string; defaultNow?: boolean };
type LabelFile = { sourceTenantId: string; amountKeys: Record<string, string>; fields?: Record<string, Record<string, FieldSpec>>; labels: Label[] };

type Call = { step: string; model: string; unit: string; inputTokens: number; outputTokens: number; quantity: number; status: string };

type ClipResult = {
  id: string;
  stt: "qwen" | "openrouter";
  audioSeconds: number;
  sttModel?: string;
  sttRoute?: string;
  /** Paid speech-to-text requests for this clip (decision.stt.attempts) and whether the hedge fired. */
  sttAttempts?: number;
  sttHedged?: boolean;
  transcript?: string;
  status: string;
  error?: string;
  table: string | null;
  /** needs_confirmation: the tables offered, best first ("<app slug>/<table key>"), from decision.suggestions. */
  suggestions?: string[];
  /** Which extraction ran (decision.extractPath, or decision.rescued.extractPath on a held capture): fast, llm, … */
  extractPath?: string;
  entries: Record<string, unknown>[];
  /** ms from calling runCapture to the onTranscript callback. */
  toTranscriptMs?: number;
  /** ms for the whole runCapture call, DB writes to the throwaway tenant included. */
  wallMs: number;
  timings: Record<string, number>;
  decisionModel?: string;
  decisionConfidence?: number;
  calls: Call[];
  costUsd: number;
};

/**
 * USD per unit. Qwen3-ASR Flash bills USD 0.000035 per second of audio (older runs); grok-stt-1.0 and mai-transcribe-2 are
 * USD 0.10 per hour of audio on OpenRouter (each hedge or retry is a request of its own), and the real OpenRouter spend
 * is read from the key's usage before and after. Jev USD 0.042 per 1M input tokens; qwen3.8-flash 0.15 in / 0.47 out per 1M.
 */
const PRICE = {
  qwenAsrPerSecond: 0.000035,
  openrouterSttPerHour: 0.1,
  tokens: { "jev-latest": [0.042, 0], "jev-1.13.0": [0.042, 0], "typesafe-ai/jev": [0.042, 0], "qwen3.8-flash": [0.15, 0.47] } as Record<string, [number, number]>,
};

function wavSeconds(buf: Buffer): number {
  if (buf.toString("ascii", 0, 4) !== "RIFF") return 0;
  let off = 12;
  let byteRate = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") byteRate = buf.readUInt32LE(off + 16);
    if (id === "data") return byteRate ? Math.min(size, buf.length - off - 8) / byteRate : 0;
    off += 8 + size + (size % 2);
  }
  return 0;
}

function costOf(calls: Call[], audioSeconds: number, stt: string, sttModel?: string): number {
  let usd = 0;
  for (const c of calls) {
    const p = PRICE.tokens[c.model];
    if (p && c.status === "ok") usd += (c.inputTokens * p[0] + c.outputTokens * p[1]) / 1e6;
  }
  // A failed call (a 429, say) is not billed; an aborted hedge is counted as failed although it may be.
  const onOpenRouter = (model?: string) => !!model && model.includes("/");
  if (stt === "stub") return usd;
  const asrCalls = calls.filter((c) => c.step === "asr" && c.status === "ok");
  for (const c of asrCalls) {
    if (onOpenRouter(c.model)) usd += (audioSeconds / 3600) * PRICE.openrouterSttPerHour;
    else usd += audioSeconds * PRICE.qwenAsrPerSecond;
  }
  // No asr call observed (logging changed): cost the route that answered.
  if (asrCalls.length === 0) usd += onOpenRouter(sttModel) || (!sttModel && stt === "openrouter") ? (audioSeconds / 3600) * PRICE.openrouterSttPerHour : audioSeconds * PRICE.qwenAsrPerSecond;
  return usd;
}

async function openRouterUsage(): Promise<number | null> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${key}` } });
    const json = (await res.json()) as { data?: { usage?: number } };
    return json.data?.usage ?? null;
  } catch {
    return null;
  }
}

async function pool<T, R>(items: T[], n: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, n) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

// ---- metrics ----

function pct(xs: number[], p: number): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}
function stats(xs: number[]) {
  const avg = xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  return { n: xs.length, p50: pct(xs, 50), p95: pct(xs, 95), avg, max: xs.length ? Math.max(...xs) : null };
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.005;
function sameAmounts(got: number[], want: number[]) {
  if (got.length !== want.length) return false;
  const g = [...got].sort((a, b) => a - b);
  const w = [...want].sort((a, b) => a - b);
  return g.every((x, i) => near(x, w[i]));
}

function klDay(offsetDays: number) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(d);
}

type Scored = ClipResult & {
  expect: Label["expect"];
  confidence: Label["confidence"];
  target?: string;
  fields?: FieldResult;
  /**
   * Entries: correct (saved to an accepted table), held_right / held_second (needs_confirmation with an accepted table
   * as suggestion #1 / only #2), misrouted (saved, or failed, under a wrong table), false_rejection (anything else).
   * Not entries: false_accept (saved), false_hold (needs_confirmation: a nuisance), correct_reject.
   */
  verdict: "correct" | "misrouted" | "false_rejection" | "held_right" | "held_second" | "false_accept" | "false_hold" | "correct_reject" | "error";
  amountsGot: number[] | null;
  amountExact: boolean | null;
  entryCountOk: boolean | null;
  dateOk: boolean | null;
};

function score(r: ClipResult, l: Label, amountKeys: Record<string, string>): Scored {
  const accepted = r.status === "saved" || r.status === "confirmed";
  let verdict: Scored["verdict"];
  if (r.status === "error") verdict = "error";
  else if (l.expect === "not_an_entry") verdict = accepted ? "false_accept" : r.status === "needs_confirmation" ? "false_hold" : "correct_reject";
  else if (r.status === "needs_confirmation") {
    // Before suggestions existed a held capture offered only its own table.
    const offered = r.suggestions?.length ? r.suggestions : r.table ? [r.table] : [];
    verdict = offered[0] && l.tables.includes(offered[0]) ? "held_right" : offered[1] && l.tables.includes(offered[1]) ? "held_second" : "false_rejection";
  }
  else if (!accepted) verdict = r.table && !l.tables.includes(r.table) ? "misrouted" : "false_rejection";
  else verdict = r.table && l.tables.includes(r.table) ? "correct" : "misrouted";

  const key = r.table ? amountKeys[r.table] : undefined;
  const amountsGot = key ? r.entries.map((e) => e[key]).filter((v): v is number => typeof v === "number") : null;
  let amountExact: boolean | null = null;
  if (l.expect === "entry" && l.amounts) {
    amountExact = (verdict === "correct" || verdict === "held_right") && !!amountsGot && [l.amounts, ...(l.amountsAlt ?? [])].some((w) => sameAmounts(amountsGot, w));
  }
  const entryCountOk = l.expect === "entry" && l.entries != null && verdict === "correct" ? r.entries.length === l.entries : null;
  let dateOk: boolean | null = null;
  if (l.dateOffsetDays != null && verdict === "correct") {
    const want = klDay(l.dateOffsetDays);
    const dates = r.entries.flatMap((e) => Object.values(e).filter((v): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)));
    dateOk = dates.some((v) => v.slice(0, 10) === want || (v.length > 10 && new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date(v)) === want));
  }
  return { ...r, expect: l.expect, confidence: l.confidence, target: l.target, verdict, amountsGot, amountExact, entryCountOk, dateOk };
}

// ---- field-level extraction scoring (labels v2) ----

/** One expected row × field, yes or no. */
type FieldCell = { row: number; field: string; type: string; expected: Expected; alt?: Expected[]; got: unknown; ok: boolean };
type FieldResult = {
  /** Scored on this clip: an entry with a real target and expected rows, not a low-confidence label. */
  target: string;
  /** The table the stored rows belong to (saved, or suggestion #1 when held). */
  gotTable: string | null;
  onTarget: boolean;
  /** As stored: rows in another table (or none) leave every expected field a no. */
  cells: FieldCell[];
  rowsExpected: number;
  rowsMissing: number;
  extraRows: number;
};

/** The calendar day in Kuala Lumpur, `offsetDays`/`offsetMonths` from `from`. */
function klDayFrom(from: Date, spec: DateSpec = {}): string {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: ENTRY_TZ_BENCH }).format(from);
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + (spec.offsetMonths ?? 0), d + (spec.offsetDays ?? 0)));
  return t.toISOString().slice(0, 10);
}
const ENTRY_TZ_BENCH = "Asia/Kuala_Lumpur";

function normText(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[\s.,;:!?"'()\-]+|[\s.,;:!?"'()\-]+$/g, "");
  return s === "" ? null : s;
}
function gotDay(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(v)) return v == null || v === "" ? null : String(v);
  return v.length > 10 ? new Intl.DateTimeFormat("en-CA", { timeZone: ENTRY_TZ_BENCH }).format(new Date(v)) : v.slice(0, 10);
}

/** Whether a stored value equals one expected value, by the field's type. */
function sameValue(spec: FieldSpec, want: Expected, got: unknown, runDay: Date): boolean {
  const t = spec.type;
  if (t === "date") {
    const g = gotDay(got);
    // A date that was not said is expected null; a defaultNow field filled with the replay day counts as null.
    if (want == null) return g == null || (!!spec.defaultNow && g === klDayFrom(runDay));
    return g === klDayFrom(runDay, want as DateSpec);
  }
  if (want == null) return got == null || (typeof got === "string" && got.trim() === "") || (Array.isArray(got) && got.length === 0);
  if (t === "currency" || t === "number" || t === "integer") {
    const g = typeof got === "number" ? got : typeof got === "string" ? Number(got.replace(/[^\d.-]/g, "")) : got && typeof got === "object" && "amount" in got ? Number((got as { amount: unknown }).amount) : NaN;
    return Number.isFinite(g) && near(g, Number(want));
  }
  if (t === "location" && got && typeof got === "object") return normText((got as { name?: unknown }).name) === normText(want);
  return normText(got) === normText(want);
}

function cellsFor(exp: ExpectedRow, got: Record<string, unknown> | undefined, row: number, specs: [string, FieldSpec][], runDay: Date): FieldCell[] {
  return specs.map(([field, spec]) => {
    const expected = exp.values[field] ?? null;
    const alt = exp.alt?.[field];
    const value = got ? (got[field] ?? null) : undefined;
    const ok = got !== undefined && [expected, ...(alt ?? [])].some((w) => sameValue(spec, w, value, runDay));
    return { row, field, type: spec.type, expected, ...(alt ? { alt } : {}), got: value ?? null, ok };
  });
}

/**
 * Pairs got rows with expected rows to maximise the matching fields (exact, over all assignments: rows are few).
 * Returns, per expected row, the index of its got row or -1.
 */
function alignRows(expected: ExpectedRow[], got: Record<string, unknown>[], specs: [string, FieldSpec][], runDay: Date): number[] {
  const score = expected.map((e, i) => got.map((g) => cellsFor(e, g, i, specs, runDay).filter((c) => c.ok).length));
  const memo = new Map<string, { total: number; pick: number[] }>();
  const best = (i: number, used: number): { total: number; pick: number[] } => {
    if (i === expected.length) return { total: 0, pick: [] };
    const key = `${i}:${used}`;
    const hit = memo.get(key);
    if (hit) return hit;
    let out = (() => {
      const rest = best(i + 1, used);
      return { total: rest.total, pick: [-1, ...rest.pick] };
    })();
    for (let j = 0; j < got.length; j++) {
      if (used & (1 << j)) continue;
      const rest = best(i + 1, used | (1 << j));
      // A paired row beats leaving it unmatched on ties (its zero-match fields are still scored against it).
      if (score[i][j] + rest.total > out.total || (score[i][j] + rest.total === out.total && out.pick[0] === -1)) out = { total: score[i][j] + rest.total, pick: [j, ...rest.pick] };
    }
    memo.set(key, out);
    return out;
  };
  return best(0, 0).pick;
}

/** The scored fields of a table: the label file's fields that the run's schema has (an unknown schema keeps them all). */
function scoredFields(file: LabelFile, table: string, schema?: Record<string, string[]>): [string, FieldSpec][] {
  const specs = Object.entries(file.fields?.[table] ?? {});
  const have = schema?.[table];
  return have ? specs.filter(([k]) => have.includes(k)) : specs;
}

function scoreFields(r: ClipResult, l: Label, file: LabelFile, runDay: Date, schema?: Record<string, string[]>): FieldResult | undefined {
  if (l.expect !== "entry" || !l.target || l.target === "none" || !l.rows?.length || l.confidence === "low" || !file.fields?.[l.target]) return undefined;
  const specs = scoredFields(file, l.target, schema);
  const held = r.status === "needs_confirmation";
  const gotTable = held ? (r.suggestions?.[0] ?? r.table) : r.table;
  const kept = r.status === "saved" || r.status === "confirmed" || held;
  const onTarget = kept && gotTable === l.target;
  const got = onTarget ? r.entries : [];
  const pick = alignRows(l.rows, got, specs, runDay);
  const cells = l.rows.flatMap((e, i) => cellsFor(e, pick[i] >= 0 ? got[pick[i]] : undefined, i, specs, runDay));
  const matched = pick.filter((j) => j >= 0).length;
  return { target: l.target, gotTable: kept ? (gotTable ?? null) : null, onTarget, cells, rowsExpected: l.rows.length, rowsMissing: l.rows.length - matched, extraRows: got.length - matched };
}

const KIND: Record<string, string> = { text: "text", currency: "numeric", number: "numeric", integer: "numeric", select: "select", date: "date", location: "text" };

/** Field accuracy, per field, per table, per kind of field and overall: (a) as stored, (b) only clips on the target table. */
function fieldSummary(scored: Scored[]) {
  const rate = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const view = (xs: Scored[]) => {
    const fr = xs.map((s) => s.fields!).filter(Boolean);
    const cells = fr.flatMap((f) => f.cells.map((c) => ({ ...c, table: f.target })));
    const group = (key: (c: (typeof cells)[number]) => string) => {
      const out: Record<string, { scored: number; yes: number; pct: number | null }> = {};
      for (const c of cells) {
        const k = key(c);
        out[k] ??= { scored: 0, yes: 0, pct: null };
        out[k].scored++;
        if (c.ok) out[k].yes++;
      }
      for (const v of Object.values(out)) v.pct = rate(v.yes, v.scored);
      return out;
    };
    const yes = cells.filter((c) => c.ok).length;
    return {
      clips: fr.length,
      rowsExpected: fr.reduce((a, f) => a + f.rowsExpected, 0),
      rowsMissing: fr.reduce((a, f) => a + f.rowsMissing, 0),
      extraRows: fr.reduce((a, f) => a + f.extraRows, 0),
      cells: cells.length,
      yes,
      pct: rate(yes, cells.length),
      byKind: group((c) => KIND[c.type] ?? c.type),
      textVsOther: group((c) => (KIND[c.type] === "text" ? "text" : KIND[c.type] === "date" ? "date" : "numeric+select")),
      byTable: group((c) => c.table),
      byField: group((c) => `${c.table}.${c.field}`),
    };
  };
  const withFields = scored.filter((s) => s.fields);
  return { asStored: view(withFields), onTarget: view(withFields.filter((s) => s.fields!.onTarget)) };
}

/** The speech model that actually produced the transcript: on the OpenRouter route a failed call falls back to Qwen. */
function sttUsed(r: ClipResult): string {
  return r.calls.find((c) => c.step === "asr" && c.status === "ok")?.model ?? r.sttModel ?? "none";
}

function accuracy(scored: Scored[]) {
  // An entry no current table fits (labels v2 target "none": money owed to the user, a gym log) leaves the headline.
  const head = scored.filter((s) => s.confidence !== "low" && !(s.expect === "entry" && s.target === "none"));
  const entries = head.filter((s) => s.expect === "entry");
  const nots = head.filter((s) => s.expect === "not_an_entry");
  const count = (xs: Scored[], v: Scored["verdict"]) => xs.filter((s) => s.verdict === v).length;
  const rate = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const withAmount = entries.filter((s) => s.amountExact !== null);
  const routedWithAmount = withAmount.filter((s) => s.verdict === "correct" || s.verdict === "held_right");
  const counted = entries.filter((s) => s.entryCountOk !== null);
  const dated = entries.filter((s) => s.dateOk !== null);
  return {
    clips: head.length,
    entries: entries.length,
    routedCorrectly: count(entries, "correct"),
    routingAccuracyPct: rate(count(entries, "correct"), entries.length),
    falseRejections: count(entries, "false_rejection"),
    misrouted: count(entries, "misrouted"),
    heldRight: count(entries, "held_right"),
    heldSecond: count(entries, "held_second"),
    rightTableSavedOrFirstSuggestionPct: rate(count(entries, "correct") + count(entries, "held_right"), entries.length),
    notEntries: nots.length,
    falseAccepts: count(nots, "false_accept"),
    falseHolds: count(nots, "false_hold"),
    correctRejects: count(nots, "correct_reject"),
    errors: head.filter((s) => s.verdict === "error").length,
    amountScored: withAmount.length,
    amountExact: withAmount.filter((s) => s.amountExact).length,
    amountExactPct: rate(withAmount.filter((s) => s.amountExact).length, withAmount.length),
    amountExactGivenRoutedPct: rate(routedWithAmount.filter((s) => s.amountExact).length, routedWithAmount.length),
    entryCountOk: `${counted.filter((s) => s.entryCountOk).length}/${counted.length}`,
    dateOk: `${dated.filter((s) => s.dateOk).length}/${dated.length}`,
  };
}

function summarise(scored: Scored[]) {
  const uncertain = scored.filter((s) => s.confidence === "low");
  const models = [...new Set(scored.map(sttUsed))];
  return {
    latency: {
      transcribe: stats(scored.map((s) => s.timings.transcribe).filter((x): x is number => typeof x === "number")),
      decide: stats(scored.map((s) => s.timings.decide).filter((x): x is number => typeof x === "number")),
      extract: stats(scored.map((s) => s.timings.extract).filter((x): x is number => typeof x === "number")),
      total: stats(scored.map((s) => s.timings.total).filter((x): x is number => typeof x === "number")),
      totalSaved: stats(scored.filter((s) => s.status === "saved").map((s) => s.timings.total ?? s.wallMs)),
      extractWait: stats(scored.map((s) => s.timings.extractWait).filter((x): x is number => typeof x === "number")),
      listCollections: stats(scored.map((s) => s.timings.listCollections).filter((x): x is number => typeof x === "number")),
      wall: stats(scored.map((s) => s.wallMs)),
      toTranscript: stats(scored.map((s) => s.toTranscriptMs).filter((x): x is number => typeof x === "number")),
      afterTranscript: stats(scored.filter((s) => s.toTranscriptMs != null).map((s) => s.wallMs - s.toTranscriptMs!)),
    },
    accuracy: accuracy(scored),
    fields: fieldSummary(scored),
    extractPaths: scored.reduce<Record<string, number>>((acc, s) => {
      if (s.extractPath) acc[s.extractPath] = (acc[s.extractPath] ?? 0) + 1;
      return acc;
    }, {}),
    /** The same scores split by the speech model that actually answered (only meaningful on the OpenRouter pass). */
    byActualStt: Object.fromEntries(models.map((m) => [m, accuracy(scored.filter((s) => sttUsed(s) === m))])),
    uncertain: uncertain.map((s) => ({ id: s.id.slice(0, 8), expect: s.expect, status: s.status, table: s.table, transcript: s.transcript })),
    sttHedged: scored.filter((s) => s.sttHedged).length,
    sttAttempts: scored.reduce((a, s) => a + (s.sttAttempts ?? 0), 0),
    costUsd: Math.round(scored.reduce((a, s) => a + s.costUsd, 0) * 1e5) / 1e5,
  };
}

// ---- report ----

type Meta = {
  label: string;
  ranAt: string;
  git: string | null;
  clips: number;
  audioSeconds: number;
  models: Record<string, string | null>;
  openrouterKeyUsageDeltaUsd: number | null;
  /** The bench tenant's field keys per "<app slug>/<table key>" (which label fields can be scored). */
  schema?: Record<string, string[]>;
  /** The --transcripts file when speech-to-text was stubbed. */
  transcripts?: string | null;
};
type Report = ReturnType<typeof buildReport>;

function buildReport(results: ClipResult[], file: LabelFile, meta: Meta) {
  const byId = new Map(file.labels.map((l) => [l.id, l]));
  const runDay = new Date(meta.ranAt);
  // An older result has no schema: the field keys of the rows it stored stand in for it.
  const schema =
    meta.schema ??
    results.reduce<Record<string, string[]>>((acc, r) => {
      if (r.table) acc[r.table] = [...new Set([...(acc[r.table] ?? []), ...r.entries.flatMap((e) => Object.keys(e))])];
      return acc;
    }, {});
  const scored = results
    .filter((r) => byId.has(r.id))
    .map((r) => {
      const l = byId.get(r.id)!;
      const s = score(r, l, file.amountKeys);
      const fields = scoreFields(r, l, file, runDay, schema);
      return fields ? { ...s, fields } : s;
    });
  const routes = [...new Set(scored.map((s) => s.stt))];
  const { openrouterKeyUsageDeltaUsd, ...rest } = meta;
  return {
    ...rest,
    spend: { estimatedUsd: Math.round(scored.reduce((a, s) => a + s.costUsd, 0) * 1e5) / 1e5, openrouterKeyUsageDeltaUsd },
    summary: Object.fromEntries(routes.map((stt) => [stt, summarise(scored.filter((s) => s.stt === stt))])),
    clipsDetail: scored,
  };
}

function writeReport(out: string, report: Report) {
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(resolve(out), JSON.stringify(report, null, 1));
}

function printReport(report: Report, out: string) {
  for (const [stt, s] of Object.entries(report.summary)) {
    console.log(`\n== ${stt} ==`);
    console.table(s.latency);
    console.log(s.accuracy, `cost ~$${s.costUsd}`, `stt hedged ${s.sttHedged}, requests ${s.sttAttempts}`);
    for (const [name, v] of Object.entries(s.fields)) {
      if (!v.cells) continue;
      console.log(`fields (${name}): ${v.yes}/${v.cells} = ${v.pct}% over ${v.clips} clips; rows missing ${v.rowsMissing}/${v.rowsExpected}, extra ${v.extraRows}`);
      console.table(Object.fromEntries(Object.entries({ ...v.textVsOther, ...v.byField }).map(([k, x]) => [k, `${x.yes}/${x.scored} ${x.pct}%`])));
    }
    if (Object.keys(s.byActualStt).length > 1) console.log("by the speech model that answered:", s.byActualStt);
  }
  const or = report.spend.openrouterKeyUsageDeltaUsd;
  console.log(`\nspend: estimated $${report.spend.estimatedUsd}; OpenRouter key delta ${or == null ? "n/a" : `$${or}`}\nwrote ${out}`);
}

/** Re-scores a finished run against the current labels (after a label fix) without calling any model. */
function rescore(args: Args) {
  const prev = JSON.parse(readFileSync(resolve(args.rescore!), "utf8")) as Report & { spend: { openrouterKeyUsageDeltaUsd: number | null } };
  const file = JSON.parse(readFileSync(resolve(args.labels), "utf8")) as LabelFile;
  const { clipsDetail, summary: _summary, spend, ...meta } = prev;
  void _summary;
  const report = buildReport(clipsDetail, file, { ...(meta as Omit<Meta, "openrouterKeyUsageDeltaUsd">), openrouterKeyUsageDeltaUsd: spend.openrouterKeyUsageDeltaUsd });
  const out = args.out ?? args.rescore!;
  writeReport(out, report);
  printReport(report, out);
}

// ---- main ----

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.rescore) return rescore(args);
  if (!args.trace) process.env.LANGSMITH_TRACING = "false";

  // Imported after the environment is settled (tracing off) so module-level reads see it.
  const { runCapture } = await import("@/lib/ai/pipeline");
  const { pool: pg } = await import("@/lib/db/client");
  const { getObjectBytes } = await import("@/lib/storage/s3");
  const { withUsageContext } = await import("@/lib/usage/context");
  const queue = await import("@/lib/usage/queue");

  if (!args.logUsage) {
    // The usage queue keeps its buffer on globalThis; a buffer that drops every row keeps bench calls out of the
    // usage tables while observers (below) still see each call.
    const g = globalThis as unknown as { aiUsageQueue?: { buffer: unknown[] } };
    if (g.aiUsageQueue) {
      const sink: unknown[] = [];
      sink.push = () => 0;
      g.aiUsageQueue.buffer = sink;
    }
  }

  const file = JSON.parse(readFileSync(resolve(args.labels), "utf8")) as LabelFile;
  let labels = file.labels;
  if (args.ids) labels = labels.filter((l) => args.ids!.some((id) => l.id.startsWith(id)));
  if (args.limit) labels = labels.slice(0, args.limit);
  const routes: "openrouter"[] = [args.stt];
  const { env } = await import("@/lib/env");
  const orModel = env.sttModel();
  if (!process.env.OPENROUTER_API_KEY) throw new Error("capture speech-to-text needs OPENROUTER_API_KEY");

  const src = file.sourceTenantId;
  const { rows: caps } = await pg.query<{ id: string; media_key: string }>(`select id, media_key from captures where id = any($1::uuid[]) and media_key is not null`, [labels.map((l) => l.id)]);
  const keyOf = new Map(caps.map((c) => [c.id, c.media_key]));
  labels = labels.filter((l) => keyOf.has(l.id));

  // Audio first, outside the measurement.
  const audio = new Map<string, Buffer>();
  await pool(labels, 8, async (l) => audio.set(l.id, await getObjectBytes(keyOf.get(l.id)!)));

  // Frozen transcripts: the OpenRouter transcription request is answered in process with the clip's stored text,
  // found by the audio it carries. The pipeline still sees a voice capture with audio, so main's and the branch's
  // voice-only paths run unchanged; no paid STT request is sent.
  const stubbed = !!args.transcripts;
  if (args.transcripts) {
    const raw = JSON.parse(readFileSync(resolve(args.transcripts), "utf8")) as { transcripts?: Record<string, string> } & Record<string, unknown>;
    const frozen = (raw.transcripts ?? raw) as Record<string, string>;
    const byAudio = new Map<string, string>();
    for (const l of labels) {
      const text = frozen[l.id];
      if (typeof text !== "string") throw new Error(`--transcripts has no transcript for ${l.id}`);
      byAudio.set(audio.get(l.id)!.toString("base64"), text);
    }
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.includes("/audio/transcriptions")) return realFetch(input, init);
      const body = JSON.parse(String(init?.body ?? "{}")) as { input_audio?: { data?: string } };
      const text = byAudio.get(body.input_audio?.data ?? "");
      if (text == null) throw new Error("stubbed STT: no frozen transcript for this audio");
      await new Promise((ok) => setTimeout(ok, 5));
      return new Response(JSON.stringify({ text, usage: { seconds: 0 } }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    console.log(`speech-to-text stubbed with ${byAudio.size} frozen transcripts from ${args.transcripts}`);
  }

  // Throwaway tenant: a copy of the source tenant's apps, tables and fields (ids remapped), so routing sees exactly the
  // user's apps and nothing is written to the user's own tenant. Leftovers of a crashed run are removed first.
  await pg.query(`delete from tenants where name like 'capture-bench %'`);
  const bench = randomUUID();
  await pg.query(`insert into tenants (id, name) values ($1, $2)`, [bench, `capture-bench ${args.label} ${new Date().toISOString()}`]);
  const remap = new Set(["id", "app_id", "collection_id"]);
  try {
    for (const table of ["apps", "collections", "fields"]) {
      const { rows } = await pg.query<{ column_name: string }>(`select column_name from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position`, [table]);
      const cols = rows.map((r) => r.column_name);
      const sel = cols.map((c) => (c === "tenant_id" ? "$1::uuid" : remap.has(c) ? `md5(${c}::text || $1)::uuid` : c));
      await pg.query(`insert into ${table} (${cols.map((c) => `"${c}"`).join(", ")}) select ${sel.join(", ")} from ${table} where tenant_id = $2`, [bench, src]);
    }
    const { rows: colRows } = await pg.query<{ id: string; slug: string; key: string }>(`select c.id, a.slug, c.key from collections c join apps a on a.id = c.app_id where c.tenant_id = $1`, [bench]);
    const tableOf = new Map(colRows.map((r) => [r.id, `${r.slug}/${r.key}`]));
    const { rows: fieldRows } = await pg.query<{ collection_id: string; key: string }>(`select collection_id, key from fields where tenant_id = $1 order by position`, [bench]);
    const schema: Record<string, string[]> = {};
    for (const f of fieldRows) {
      const t = tableOf.get(f.collection_id);
      if (t) (schema[t] ??= []).push(f.key);
    }
    console.log(`bench tenant: ${colRows.length} tables copied; ${labels.length} clips; routes ${routes.join(", ")}; concurrency ${args.concurrency}`);

    const results: ClipResult[] = [];
    const orBefore = routes.includes("openrouter") ? await openRouterUsage() : null;
    for (const stt of routes) {
      const pass = await pool(labels, args.concurrency, async (l, i) => {
        const buffer = audio.get(l.id)!;
        const mediaKey = keyOf.get(l.id)!;
        const requestId = randomUUID();
        const calls: Call[] = [];
        const stop = queue.observeUsage(requestId, (e) => calls.push({ step: e.step, model: e.model, unit: e.unit, inputTokens: e.inputTokens, outputTokens: e.outputTokens, quantity: e.quantity, status: e.status }));
        const started = Date.now();
        let toTranscriptMs: number | undefined;
        const audioSeconds = Math.round(wavSeconds(buffer) * 10) / 10;
        let r: ClipResult;
        try {
          const out = await withUsageContext({ requestId, userId: null, tenantId: bench, flow: "ingest" }, () =>
            runCapture({
              tenantId: bench,
              kind: "voice",
              audio: { buffer, mimeType: mediaKey.endsWith(".mp3") ? "audio/mpeg" : "audio/wav", mediaKey },
              onTranscript: () => {
                toTranscriptMs ??= Date.now() - started;
              },
            }),
          );
          const cap = out.capture;
          const d = (cap.decision ?? {}) as {
            model?: string;
            stt?: { route?: string; model?: string; attempts?: number; hedged?: boolean };
            suggestions?: { appSlug: string; key: string }[];
            extractPath?: string;
            rescued?: { extractPath?: string };
          };
          const table = out.collection ? `${out.collection.appSlug}/${out.collection.key}` : cap.collectionId ? (tableOf.get(cap.collectionId) ?? null) : null;
          r = {
            id: l.id,
            stt,
            audioSeconds,
            sttModel: d.stt?.model,
            sttRoute: d.stt?.route,
            sttAttempts: d.stt?.attempts,
            sttHedged: d.stt?.hedged,
            transcript: cap.transcript,
            status: cap.status,
            error: cap.error ?? undefined,
            table,
            entries: (cap.entries ?? []) as Record<string, unknown>[],
            suggestions: d.suggestions?.map((x) => `${x.appSlug}/${x.key}`),
            extractPath: d.extractPath ?? d.rescued?.extractPath,
            toTranscriptMs,
            wallMs: Date.now() - started,
            timings: (cap.timings ?? {}) as Record<string, number>,
            decisionModel: d.model,
            decisionConfidence: cap.confidence,
            calls,
            costUsd: 0,
          };
        } catch (e) {
          r = { id: l.id, stt, audioSeconds, status: "error", error: (e as Error).message, table: null, entries: [], toTranscriptMs, wallMs: Date.now() - started, timings: {}, calls, costUsd: 0 };
        } finally {
          stop();
        }
        r.costUsd = costOf(r.calls, r.audioSeconds, stubbed ? "stub" : stt, r.sttModel);
        const mark = l.expect === "entry" ? (l.tables.includes(r.table ?? "") ? (r.status === "saved" ? "ok " : r.status === "needs_confirmation" ? "h  " : "XX ") : "XX ") : r.status === "saved" ? "XX " : r.status === "needs_confirmation" ? "h  " : "ok ";
        console.log(`${mark}[${stt}] ${String(i + 1).padStart(2)}/${labels.length} ${l.id.slice(0, 8)} ${r.status.padEnd(18)} ${(r.table ?? "-").padEnd(40)} ${String(r.wallMs).padStart(5)} ms | ${(r.transcript ?? r.error ?? "").replace(/\s+/g, " ").slice(0, 70)}`);
        return r;
      });
      results.push(...pass);
    }
    // OpenRouter's key usage settles a few seconds after the last call.
    let orSpend: number | null = null;
    if (orBefore != null) {
      await new Promise((ok) => setTimeout(ok, 8_000));
      const after = await openRouterUsage();
      if (after != null) orSpend = Math.round((after - orBefore) * 1e6) / 1e6;
    }

    const audioSeconds = labels.reduce((a, l) => a + wavSeconds(audio.get(l.id)!), 0);
    const report = buildReport(results, file, {
      label: args.label,
      ranAt: new Date().toISOString(),
      git: process.env.BENCH_GIT_REF ?? null,
      clips: labels.length,
      audioSeconds: Math.round(audioSeconds),
      models: { openrouterStt: orModel, extract: process.env.QWEN_MODEL_EXTRACT ?? "qwen3.8-flash" },
      openrouterKeyUsageDeltaUsd: orSpend,
      schema,
      transcripts: args.transcripts ?? null,
    });
    const out = args.out ?? `.agent-logs/capture-bench-${args.label}.json`;
    writeReport(out, report);
    printReport(report, out);
  } finally {
    await pg.query(`delete from tenants where id = $1`, [bench]);
    await queue.flushUsage();
    await pg.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
