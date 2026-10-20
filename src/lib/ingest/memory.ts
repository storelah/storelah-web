/**
 * Memory from the person's own data, for DECIDE and EXTRACT. No model call and no embeddings: two small reads.
 *
 *   similarEntries   their past captures that read most like this one (Postgres pg_trgm similarity ≥ 0.2 on
 *                    captures.transcript; the extension from drizzle/0004_captures_transcript_trgm.sql), with the
 *                    table each went into and the values stored. No index serves it: under RLS the planner cannot use
 *                    a trigram index (pg_trgm's `%` is not leakproof, so the tenant policy filters first), so it scans
 *                    the tenant's own captures, bounded by LOOKUP_TIMEOUT_MS and the pipeline's memory budget. A capture the person confirmed or corrected
 *                    (status "confirmed", decision.settled) is strong memory: they said where it belongs. This is the
 *                    learning-from-corrections loop.
 *   recentRows       the newest rows of every candidate table, so the decision model sees what an entry there really
 *                    looks like (their wording, units, categories), not only the field names.
 *
 * Both are best effort: a failure (an old database without pg_trgm, say) returns nothing and the capture goes on
 * without memory. The pipeline bounds the wait (CAPTURE_MEMORY_BUDGET_MS) so memory never costs more than that.
 */
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import * as t from "@/lib/db/schema";
import type { Field } from "@/lib/db/schema";
import { placeWords } from "@storelah/shared/location";
import { failureCode } from "./capture-log";
import { parseValues } from "./parse";

/** One of the person's past entries that reads like the new one. */
export type PastEntry = {
  transcript: string;
  collectionId: string;
  /** The rows it was saved as (captures.entries). */
  values: Record<string, unknown>[];
  /** Confirmed or corrected by the person (a held capture they settled): stronger evidence than an automatic save. */
  strong: boolean;
  /** pg_trgm similarity to the new transcript, 0..1. */
  similarity: number;
};

/** collectionId -> its newest rows, newest first. */
export type RecentRows = Map<string, Record<string, unknown>[]>;

/** Past entries returned at most. */
const SIMILAR_LIMIT = 5;
/**
 * The pg_trgm `%` threshold for this lookup (pg_trgm.similarity_threshold, transaction-local). Lower than pg_trgm's 0.3
 * because short entries that share their subject but not their numbers ("<name> two fifty" / "<name> three hundred")
 * score about 0.29; a weak match weighs little anyway (memoryShares weights by similarity).
 */
const SIMILARITY_THRESHOLD = 0.2;
/**
 * The longest the trigram lookup may run (statement_timeout, transaction-local). The capture stops waiting for it after
 * CAPTURE_MEMORY_BUDGET_MS; this frees its pooled connection soon after, instead of letting a slow scan hold it.
 */
const LOOKUP_TIMEOUT_MS = 1_000;
/** Longest transcript looked up (longer ones are cut): trigram similarity of a paragraph says little. */
const MAX_LOOKUP_CHARS = 300;

/** The database client, loaded on first use so the pure helpers here (and the prompts importing them) need no database. */
const db = () => import("@/lib/db/client");

/** The failures already logged, by lookup and failure code: each different failure is logged once per process. */
const warned = new Set<string>();
export const warnOnce = (what: string, e: unknown) => {
  const code = failureCode(e) ?? "error";
  const key = `${what}|${code}`;
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[capture] ${what} unavailable, continuing without memory: ${code}`);
};

/** The person's past saved or confirmed captures most like `transcript`, most similar first. */
export async function similarEntries(tenantId: string, transcript: string, limit = SIMILAR_LIMIT): Promise<PastEntry[]> {
  const text = transcript.trim().slice(0, MAX_LOOKUP_CHARS);
  if (!text) return [];
  const sim = sql<number>`similarity(${t.captures.transcript}, ${text})`;
  try {
    const { withTenant } = await db();
    const rows = await withTenant(tenantId, async (tx) => {
      await tx.execute(
        sql`select set_config('pg_trgm.similarity_threshold', ${String(SIMILARITY_THRESHOLD)}, true), set_config('statement_timeout', ${String(LOOKUP_TIMEOUT_MS)}, true)`,
      );
      return tx
        .select({
          transcript: t.captures.transcript,
          collectionId: t.captures.collectionId,
          entries: t.captures.entries,
          status: t.captures.status,
          settled: sql<boolean>`(${t.captures.decision} ? 'settled')`,
          similarity: sim,
        })
        .from(t.captures)
        .where(
          and(
            eq(t.captures.tenantId, tenantId),
            inArray(t.captures.status, ["saved", "confirmed"]),
            isNotNull(t.captures.collectionId),
            sql`${t.captures.transcript} % ${text}`,
          ),
        )
        .orderBy(desc(sim), desc(t.captures.createdAt))
        .limit(limit);
    });
    return rows.map((r) => ({
      transcript: r.transcript,
      collectionId: r.collectionId!,
      values: r.entries ?? [],
      strong: r.status === "confirmed" || r.settled === true,
      similarity: Number(r.similarity),
    }));
  } catch (e) {
    warnOnce("similar-entry lookup", e);
    return [];
  }
}

/** The newest `perTable` rows of each table (one index range per table: records_collection_seq). */
export async function recentRows(tenantId: string, collectionIds: string[], perTable: number): Promise<RecentRows> {
  const out: RecentRows = new Map();
  if (collectionIds.length === 0 || perTable <= 0) return out;
  try {
    const { withTenant } = await db();
    const ids = sql.join(collectionIds.map((id) => sql`${id}`), sql`, `);
    const { rows } = await withTenant(tenantId, (tx) =>
      tx.execute<{ collection_id: string; data: Record<string, unknown> }>(sql`
        select c.id::text as collection_id, r.data
        from unnest(array[${ids}]::uuid[]) as c(id)
        cross join lateral (
          select ${t.records.data} as data from ${t.records}
          where ${t.records.tenantId} = ${tenantId}::uuid and ${t.records.collectionId} = c.id
          order by ${t.records.seq} desc
          limit ${perTable}
        ) r`),
    );
    for (const r of rows) out.set(r.collection_id, [...(out.get(r.collection_id) ?? []), r.data]);
  } catch (e) {
    warnOnce("recent-row lookup", e);
  }
  return out;
}

/**
 * Each table's share of the memory, 0..1: the similarity-weighted votes of the past entries filed there (a confirmed
 * one counts double), over the total plus one. The "plus one" stands for "nothing similar": one weak match moves a
 * table a little, several strong ones a lot. Keys are whatever `keyOf` maps a collection id to (the option keys).
 */
export function memoryShares(entries: PastEntry[], keyOf: (collectionId: string) => string | undefined): Record<string, number> {
  const votes: Record<string, number> = {};
  let total = 0;
  for (const e of entries) {
    const key = keyOf(e.collectionId);
    if (!key) continue;
    const w = e.similarity * (e.strong ? 2 : 1);
    votes[key] = (votes[key] ?? 0) + w;
    total += w;
  }
  return Object.fromEntries(Object.entries(votes).map(([k, v]) => [k, Math.round((v / (total + 1)) * 100) / 100]));
}

/**
 * One stored value as a model prompt shows it: text quoted (cut at `maxText` characters), a place by its words, quoted
 * (never "[object Object]" or its coordinates), a list item by item, anything else as it is. Every prompt that prints
 * record values (DECIDE, EXTRACT, the voice router) goes through this, so no object is ever stringified.
 */
export function promptValue(v: unknown, maxText = Infinity): string {
  const quote = (s: string) => JSON.stringify(s.length > maxText ? `${s.slice(0, maxText - 1)}…` : s);
  if (typeof v === "string") return quote(v);
  if (Array.isArray(v)) return v.map((x) => promptValue(x, maxText)).join(", ");
  // A place by its words, never its coordinates (placeWords is "" for a place with no name): "" prints nothing.
  if (v !== null && typeof v === "object") {
    const words = placeWords(v);
    return words ? quote(words) : "";
  }
  return String(v);
}

/** A stored row in a few words, in the table's own labels: `Item "Fried rice", Amount 5`. */
export function summarizeRow(fields: Pick<Field, "key" | "label">[], row: Record<string, unknown>, max = 90): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(row)) {
    if (v === null || v === undefined || v === "") continue;
    const label = fields.find((f) => f.key === k)?.label ?? k;
    const shown = promptValue(v, 40);
    if (shown) parts.push(`${label} ${shown}`);
  }
  const s = parts.join(", ");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Waits for `p` at most `ms`; on timeout or failure resolves to `fallback` (the slow read keeps running, unobserved). */
export function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), Math.max(0, ms));
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

const withoutKeys = (row: Record<string, unknown>, drop: (key: string, value: unknown) => boolean) => Object.fromEntries(Object.entries(row).filter(([k, v]) => !drop(k, v)));

/** The numbers an entry said, as the parser reads them (words and digits, a price said as two numbers both ways). */
export function saidNumbers(transcript: string): Set<number> {
  const out = new Set<number>();
  const parsed = parseValues(transcript, { today: "2000-01-01", now: "2000-01-01T00:00:00Z", timeZone: "UTC" });
  for (const c of parsed.candidates) {
    if (typeof c.value === "number") out.add(c.value);
    for (const p of c.parts ?? []) out.add(p);
  }
  for (const m of transcript.matchAll(/\d+(?:[.,]\d+)?/g)) out.add(Number(m[0].replace(",", ".")));
  return out;
}

/** Similar past entries and rows of each shown to EXTRACT; recent rows shown to it. */
const SHOWN_ENTRIES = 3;
const SHOWN_ROWS = 2;

/**
 * The similar past entries of one table as EXTRACT is shown them: what each said and its stored rows without the
 * numbers it did not say (a jar's target, a running total came from somewhere else: shown, they get copied into the new
 * row). The model cannot copy a number it is never shown, so its numbers are trusted as it returns them (values.ts).
 */
export function shownEntries(col: { id: string; fields: Pick<Field, "key" | "type">[] }, similar: PastEntry[]): { transcript: string; rows: Record<string, unknown>[] }[] {
  const numeric = new Set(col.fields.filter((f) => f.type === "number" || f.type === "currency").map((f) => f.key));
  return similar
    .filter((x) => x.collectionId === col.id)
    .slice(0, SHOWN_ENTRIES)
    .map((e) => {
      const said = saidNumbers(e.transcript);
      return { transcript: e.transcript, rows: e.values.slice(0, SHOWN_ROWS).map((r) => withoutKeys(r, (k, v) => numeric.has(k) && !said.has(Number(v)))) };
    });
}

/**
 * The EXTRACT model's view of the person's own entries in one table: similar past entries (what they said and what was
 * stored, without numbers they did not say) and the newest rows (without their numbers), so it follows their wording,
 * units and categories and never copies another entry's amount. Null when there is nothing.
 */
export function extractContext(col: { id: string; fields: Field[] }, similar: PastEntry[], recent: RecentRows): string | null {
  const lines: string[] = [];
  const numeric = new Set(col.fields.filter((f) => f.type === "number" || f.type === "currency").map((f) => f.key));
  for (const e of shownEntries(col, similar)) {
    const rows = e.rows.map((r) => summarizeRow(col.fields, r)).filter(Boolean);
    if (rows.length) lines.push(`- said "${e.transcript.slice(0, 120)}" -> saved ${rows.join(" | ")}`);
  }
  // The newest rows show wording, units and choices; their numbers belong to other entries and are left out.
  for (const r of (recent.get(col.id) ?? []).slice(0, SHOWN_ROWS)) {
    const s = summarizeRow(col.fields, withoutKeys(r, (k) => numeric.has(k)));
    if (s) lines.push(`- recent row: ${s}`);
  }
  if (!lines.length) return null;
  return `This person's earlier entries in this table, for their usual wording, units and choices only (fill the row from THIS entry; never copy a value it does not say):\n${lines.join("\n")}`;
}

// ---------- Habits: how the person says entries, and the words their records hold ----------

/**
 * The person's own data read for routing, once per tenant and cached in process (CAPTURE_HABITS_CACHE_MS): their past
 * saved or confirmed captures (what was said, where it went) and the short text values of each table's newest
 * records. Two pure readings use it:
 *
 *   habitShares     where entries said in the same shape went: "<words> <bare number>" from a person who logs
 *                   "<item> <price>" all day goes where those went, even when no past entry shares a word with it
 *   affinityShares  which tables hold records whose words read like this entry's (their items, titles, names)
 */
export type HabitSource = {
  past: { transcript: string; collectionId: string; strong: boolean }[];
  /** collectionId -> short text values of its newest records. */
  texts: Map<string, string[]>;
  /** transcript -> its shape, filled lazily by the caller's parser (the parse needs the tenant's locale). */
  shapes: Map<string, EntryShape>;
};

/** Past captures read for habits, newest first, and records per table read for affinity. */
const HABIT_CAPTURES = 300;
const HABIT_RECORDS = 50;
/** A text value longer than this is prose, not an item or a name. */
const MAX_TEXT = 60;

export async function loadHabitSource(tenantId: string): Promise<HabitSource> {
  const { withTenant } = await db();
  const [past, rows] = await withTenant(tenantId, async (tx) => {
    const caps = await tx
      .select({ transcript: t.captures.transcript, collectionId: t.captures.collectionId, status: t.captures.status, settled: sql<boolean>`(${t.captures.decision} ? 'settled')` })
      .from(t.captures)
      .where(and(eq(t.captures.tenantId, tenantId), inArray(t.captures.status, ["saved", "confirmed"]), isNotNull(t.captures.collectionId), sql`${t.captures.createdAt} > now() - interval '180 days'`))
      .orderBy(desc(t.captures.createdAt))
      .limit(HABIT_CAPTURES);
    const recs = await tx.execute<{ collection_id: string; data: Record<string, unknown> }>(sql`
      select c.id::text as collection_id, r.data
      from ${t.collections} c
      cross join lateral (
        select ${t.records.data} as data from ${t.records}
        where ${t.records.tenantId} = ${tenantId}::uuid and ${t.records.collectionId} = c.id
        order by ${t.records.seq} desc
        limit ${HABIT_RECORDS}
      ) r
      where c.tenant_id = ${tenantId}::uuid`);
    return [caps, recs.rows] as const;
  });
  const texts = new Map<string, string[]>();
  for (const r of rows) {
    const list = texts.get(r.collection_id) ?? [];
    for (const v of Object.values(r.data ?? {})) if (isShortText(v)) list.push(v.trim());
    texts.set(r.collection_id, list);
  }
  return {
    past: past.filter((p) => p.transcript?.trim()).map((p) => ({ transcript: p.transcript!, collectionId: p.collectionId!, strong: p.status === "confirmed" || p.settled === true })),
    texts,
    shapes: new Map(),
  };
}

const isShortText = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length > 1 && v.trim().length <= MAX_TEXT && !/^\d{4}-\d{2}-\d{2}/.test(v.trim()) && !/^[\d\s.,:+-]+$/.test(v.trim());

type HabitEntry = { at: number; value: Promise<HabitSource | null> };
const HABITS_KEY = Symbol.for("storelah.ingest.habits");
const hg = globalThis as unknown as Record<symbol, Map<string, HabitEntry> | undefined>;

/** The tenant's habit source from the in-process cache, else loaded; null when memory is off or the read failed. */
export function tenantHabits(tenantId: string, cfg: { memory: boolean; habitsCacheMs: number }, now = Date.now()): Promise<HabitSource | null> {
  if (!cfg.memory) return Promise.resolve(null);
  const cache = (hg[HABITS_KEY] ??= new Map());
  const hit = cache.get(tenantId);
  if (hit && now - hit.at < cfg.habitsCacheMs) return hit.value;
  const value = loadHabitSource(tenantId).catch((e: unknown) => {
    warnOnce("habit lookup", e);
    cache.delete(tenantId);
    return null;
  });
  cache.set(tenantId, { at: now, value });
  return value;
}

/**
 * What kinds of values an entry carries, ignoring the values themselves and the dates (often incidental): `exact` keeps
 * an amount said as money apart from a bare number, `coarse` does not. Two entries said as "<item> <number>" share
 * both; "<item> <number> <currency>" shares only the coarse one. Words count only when they name something (plan.ts namesSubject).
 */
export type EntryShape = { exact: string; coarse: string };

export function entryShape(candidates: { role: string; unit?: string }[], namesSomething: boolean, unitOf: (u: string | undefined) => string | null): EntryShape {
  const kinds = candidates.filter((c) => c.role !== "date" && c.role !== "datetime").map((c) => (c.role === "quantity" ? `qty:${unitOf(c.unit) ?? "?"}` : c.role));
  const words = namesSomething ? ["words"] : [];
  const exact = [...kinds, ...words].sort().join("|");
  const coarse = [...kinds.map((k) => (k === "amount" ? "number" : k)), ...words].sort().join("|");
  return { exact, coarse };
}

/**
 * Each table's share of the person's past entries said in this shape: an exact match counts 1, a coarse one ½, a
 * confirmed one double; over the total plus two, so a habit takes a few entries to weigh. Empty for an entry with no
 * values (a shape of words alone says nothing about a table).
 */
export function habitShares(shape: EntryShape, past: { collectionId: string; strong: boolean; shape: EntryShape }[], keyOf: (collectionId: string) => string | undefined): Record<string, number> {
  if (!shape.coarse || shape.coarse === "words") return {};
  const votes: Record<string, number> = {};
  let total = 0;
  for (const p of past) {
    const key = keyOf(p.collectionId);
    if (!key) continue;
    const w = (p.shape.exact === shape.exact ? 1 : p.shape.coarse === shape.coarse ? 0.5 : 0) * (p.strong ? 2 : 1);
    if (w === 0) continue;
    votes[key] = (votes[key] ?? 0) + w;
    total += w;
  }
  return Object.fromEntries(Object.entries(votes).map(([k, v]) => [k, Math.round((v / (total + 2)) * 100) / 100]));
}

/** Where the person's entries said in this shape went, per collection, most first, with a few of them as said. */
export type HabitExample = { collectionId: string; count: number; examples: string[] };

export function habitExamples(shape: EntryShape, past: { transcript?: string; collectionId: string; shape: EntryShape }[], max = 3): HabitExample[] {
  if (!shape.coarse || shape.coarse === "words") return [];
  const by = new Map<string, HabitExample>();
  for (const p of past) {
    if (p.shape.coarse !== shape.coarse) continue;
    const e = by.get(p.collectionId) ?? { collectionId: p.collectionId, count: 0, examples: [] };
    e.count++;
    if (p.transcript && e.examples.length < 2 && !e.examples.includes(p.transcript)) e.examples.push(p.transcript.slice(0, 60));
    by.set(p.collectionId, e);
  }
  return [...by.values()].sort((a, b) => b.count - a.count).slice(0, max);
}

/**
 * Similar past entries weighed by what they share with this one's subject: pg_trgm similarity on whole transcripts is
 * moved as much by the numbers and currency words ("… seven ringgit") as by what the entry is about, so a past entry
 * that shares none of `words` (this entry's content words) keeps a quarter of its similarity. Without words (an entry
 * of values only) the similarity stands.
 */
export function subjectWeighted(similar: PastEntry[], words: string[]): PastEntry[] {
  if (words.length === 0) return similar;
  return similar.map((e) => (wordOverlap(words, e.transcript) > 0 ? e : { ...e, similarity: Math.round(e.similarity * 25) / 100 }));
}

/** Trigrams of one word as pg_trgm makes them: two spaces before, one after. */
function trigrams(word: string): Set<string> {
  const w = `  ${word} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= w.length; i++) out.add(w.slice(i, i + 3));
  return out;
}

function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const x = trigrams(a);
  const y = trigrams(b);
  let common = 0;
  for (const g of x) if (y.has(g)) common++;
  return common / (x.size + y.size - common);
}

/**
 * How much of what the words name a stored text value repeats: each content word of `words` matched to its closest
 * word of `value` (trigram similarity, so "noodle" meets "noodles"), averaged. "fried rice" against "chicken rice"
 * is 0.5 (one of two words), against "bench press" 0.
 */
export function wordOverlap(words: string[], value: string): number {
  const vs = value.toLowerCase().split(/[^\p{L}\p{N}'-]+/u).filter(Boolean);
  if (words.length === 0 || vs.length === 0) return 0;
  const best = words.map((w) => Math.max(...vs.map((v) => wordSimilarity(w, v))));
  return best.reduce((a, b) => a + (b >= 0.5 ? b : 0), 0) / words.length;
}

/** Matching values counted per table, so one table's long history does not drown the others. */
const AFFINITY_PER_TABLE = 5;

/** The records whose text matched, per table, best first (for the decision model's context). */
export type RelatedRecords = { collectionId: string; values: string[] };

/**
 * Each table's share of the person's records whose words read like this entry's (`words`: its content words, from
 * plan.ts subjectWords): the summed overlap of its matching values (at least half the words, at most
 * AFFINITY_PER_TABLE values each), over the total plus one. Also the matching values, for the decision's context.
 */
export function affinityShares(words: string[], texts: Map<string, string[]>, keyOf: (collectionId: string) => string | undefined): { shares: Record<string, number>; related: RelatedRecords[] } {
  if (words.length === 0) return { shares: {}, related: [] };
  const votes: Record<string, number> = {};
  const related: RelatedRecords[] = [];
  let total = 0;
  for (const [collectionId, values] of texts) {
    const key = keyOf(collectionId);
    if (!key) continue;
    const hits = values
      .map((v) => ({ v, s: wordOverlap(words, v) }))
      .filter((h) => h.s >= 0.5)
      .sort((a, b) => b.s - a.s)
      .slice(0, AFFINITY_PER_TABLE);
    if (hits.length === 0) continue;
    const w = hits.reduce((a, h) => a + h.s, 0);
    votes[key] = w;
    total += w;
    related.push({ collectionId, values: [...new Set(hits.map((h) => h.v))].slice(0, 3) });
  }
  const shares = Object.fromEntries(Object.entries(votes).map(([k, v]) => [k, Math.round((v / (total + 1)) * 100) / 100]));
  related.sort((a, b) => (shares[keyOf(b.collectionId)!] ?? 0) - (shares[keyOf(a.collectionId)!] ?? 0));
  return { shares, related };
}
