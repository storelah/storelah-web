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
 * Speech-to-text is Microsoft (OpenRouter) only, as in the app: `--stt qwen|both` is refused (Qwen3-ASR is no longer
 * a capture route); old result files with a qwen pass can still be re-scored.
 *
 * Usage: pnpm capture:bench [--stt openrouter] [--limit N] [--concurrency 3] [--label baseline|after]
 *                           [--out .agent-logs/capture-bench-<label>.json] [--labels <file>] [--ids id1,id2] [--log-usage] [--trace]
 *        pnpm capture:bench --rescore <result.json> [--labels <file>]   re-scores a finished run against edited labels, no model calls
 */
import { config } from "dotenv";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";

config({ quiet: true });

type Args = { rescore?: string; stt: "qwen" | "openrouter" | "both"; limit?: number; concurrency: number; label: string; out?: string; labels: string; ids?: string[]; logUsage: boolean; trace: boolean };

function parseArgs(argv: string[]): Args {
  const get = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const stt = get("stt") ?? "openrouter";
  if (stt !== "openrouter") throw new Error("--stt must be openrouter: captures use Microsoft speech-to-text only");
  const limit = get("limit");
  return {
    rescore: get("rescore"),
    stt,
    limit: limit ? Number(limit) : undefined,
    concurrency: Number(get("concurrency") ?? 3),
    label: get("label") ?? "baseline",
    out: get("out"),
    labels: get("labels") ?? "agent/tests/fixtures/capture-labels.json",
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
};
type LabelFile = { sourceTenantId: string; amountKeys: Record<string, string>; labels: Label[] };

type Call = { step: string; model: string; unit: string; inputTokens: number; outputTokens: number; quantity: number; status: string };

type ClipResult = {
  id: string;
  stt: "qwen" | "openrouter";
  audioSeconds: number;
  sttModel?: string;
  sttRoute?: string;
  sttFallback?: string;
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
 * USD per unit. Qwen3-ASR Flash bills USD 0.000035 per second of audio; mai-transcribe-2 is USD 0.10 per hour of audio
 * on OpenRouter (its /models "prompt": 0.1; a 9 s clip came back with usage.cost 0.00025), and the real OpenRouter spend
 * is read from the key's usage before and after. Jev USD 0.042 per 1M input tokens; qwen3.8-flash 0.15 in / 0.47 out per 1M.
 */
const PRICE = {
  qwenAsrPerSecond: 0.000035,
  maiPerHour: 0.1,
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
  // A failed call (an OpenRouter 429 before the Qwen fallback) is not billed.
  const asrCalls = calls.filter((c) => c.step === "asr" && c.status === "ok");
  for (const c of asrCalls) {
    if (c.model.startsWith("microsoft/")) usd += (audioSeconds / 3600) * PRICE.maiPerHour;
    else usd += audioSeconds * PRICE.qwenAsrPerSecond;
  }
  // No asr call observed (logging changed): cost the route that answered.
  if (asrCalls.length === 0) usd += sttModel?.startsWith("microsoft/") || (!sttModel && stt === "openrouter") ? (audioSeconds / 3600) * PRICE.maiPerHour : audioSeconds * PRICE.qwenAsrPerSecond;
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
  return { ...r, expect: l.expect, confidence: l.confidence, verdict, amountsGot, amountExact, entryCountOk, dateOk };
}

/** The speech model that actually produced the transcript: on the OpenRouter route a failed call falls back to Qwen. */
function sttUsed(r: ClipResult): string {
  return r.calls.find((c) => c.step === "asr" && c.status === "ok")?.model ?? r.sttModel ?? "none";
}

function accuracy(scored: Scored[]) {
  const head = scored.filter((s) => s.confidence !== "low");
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
    extractPaths: scored.reduce<Record<string, number>>((acc, s) => {
      if (s.extractPath) acc[s.extractPath] = (acc[s.extractPath] ?? 0) + 1;
      return acc;
    }, {}),
    /** The same scores split by the speech model that actually answered (only meaningful on the OpenRouter pass). */
    byActualStt: Object.fromEntries(models.map((m) => [m, accuracy(scored.filter((s) => sttUsed(s) === m))])),
    uncertain: uncertain.map((s) => ({ id: s.id.slice(0, 8), expect: s.expect, status: s.status, table: s.table, transcript: s.transcript })),
    sttFallbacks: scored.filter((s) => s.sttFallback).length,
    costUsd: Math.round(scored.reduce((a, s) => a + s.costUsd, 0) * 1e5) / 1e5,
  };
}

// ---- report ----

type Meta = { label: string; ranAt: string; git: string | null; clips: number; audioSeconds: number; models: Record<string, string | null>; openrouterKeyUsageDeltaUsd: number | null };
type Report = ReturnType<typeof buildReport>;

function buildReport(results: ClipResult[], file: LabelFile, meta: Meta) {
  const byId = new Map(file.labels.map((l) => [l.id, l]));
  const scored = results.filter((r) => byId.has(r.id)).map((r) => score(r, byId.get(r.id)!, file.amountKeys));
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
    console.log(s.accuracy, `cost ~$${s.costUsd}`, `stt fallbacks ${s.sttFallbacks}`);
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
  const { mimeOfKey } = await import("@/lib/audio/formats");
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
  const routes: ("qwen" | "openrouter")[] = ["openrouter"];
  const orKey = process.env.OPENROUTER_API_KEY;
  const orModel = process.env.OPENROUTER_STT_MODEL;
  if (routes.includes("openrouter") && !(orKey && orModel)) throw new Error("--stt openrouter needs OPENROUTER_API_KEY and OPENROUTER_STT_MODEL");

  const src = file.sourceTenantId;
  const { rows: caps } = await pg.query<{ id: string; media_key: string }>(`select id, media_key from captures where id = any($1::uuid[]) and media_key is not null`, [labels.map((l) => l.id)]);
  const keyOf = new Map(caps.map((c) => [c.id, c.media_key]));
  labels = labels.filter((l) => keyOf.has(l.id));

  // Audio first, outside the measurement.
  const audio = new Map<string, Buffer>();
  await pool(labels, 8, async (l) => audio.set(l.id, await getObjectBytes(keyOf.get(l.id)!)));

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
    console.log(`bench tenant: ${colRows.length} tables copied; ${labels.length} clips; routes ${routes.join(", ")}; concurrency ${args.concurrency}`);

    const results: ClipResult[] = [];
    const orBefore = routes.includes("openrouter") ? await openRouterUsage() : null;
    for (const stt of routes) {
      // env.stt() reads these on every call, so the route switches between passes.
      if (stt === "qwen") delete process.env.OPENROUTER_API_KEY;
      else process.env.OPENROUTER_API_KEY = orKey;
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
              audio: { buffer, mimeType: mimeOfKey(mediaKey), mediaKey },
              onTranscript: () => {
                toTranscriptMs ??= Date.now() - started;
              },
            }),
          );
          const cap = out.capture;
          const d = (cap.decision ?? {}) as {
            model?: string;
            stt?: { route?: string; model?: string; fallbackReason?: string };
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
            sttFallback: d.stt?.fallbackReason,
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
        r.costUsd = costOf(r.calls, r.audioSeconds, stt, r.sttModel);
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
      models: { openrouterStt: orModel ?? null, qwenAsr: process.env.QWEN_ASR_MODEL ?? "qwen3-asr-flash", extract: process.env.QWEN_MODEL_EXTRACT ?? "qwen3.8-flash" },
      openrouterKeyUsageDeltaUsd: orSpend,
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
