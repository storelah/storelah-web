/**
 * Memory from the person's own data, for DECIDE and EXTRACT. No model call and no embeddings: two small reads.
 *
 *   similarEntries   their past captures that read most like this one (Postgres pg_trgm similarity ≥ 0.2 on
 *                    captures.transcript, GIN trigram index from drizzle/0004_captures_transcript_trgm.sql), with the
 *                    table each went into and the values stored. A capture the person confirmed or corrected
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
import { failureCode } from "./capture-log";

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
/** Longest transcript looked up (longer ones are cut): trigram similarity of a paragraph says little. */
const MAX_LOOKUP_CHARS = 300;

/** The database client, loaded on first use so the pure helpers here (and the prompts importing them) need no database. */
const db = () => import("@/lib/db/client");

let warned = false;
const warnOnce = (what: string, e: unknown) => {
  if (warned) return;
  warned = true;
  console.warn(`[capture] ${what} unavailable, continuing without memory: ${failureCode(e)}`);
};

/** The person's past saved or confirmed captures most like `transcript`, most similar first. */
export async function similarEntries(tenantId: string, transcript: string, limit = SIMILAR_LIMIT): Promise<PastEntry[]> {
  const text = transcript.trim().slice(0, MAX_LOOKUP_CHARS);
  if (!text) return [];
  const sim = sql<number>`similarity(${t.captures.transcript}, ${text})`;
  try {
    const { withTenant } = await db();
    const rows = await withTenant(tenantId, async (tx) => {
      await tx.execute(sql`select set_config('pg_trgm.similarity_threshold', ${String(SIMILARITY_THRESHOLD)}, true)`);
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

/** A stored row in a few words, in the table's own labels: `Item "Fried rice", Amount 5`. */
export function summarizeRow(fields: Pick<Field, "key" | "label">[], row: Record<string, unknown>, max = 90): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(row)) {
    if (v === null || v === undefined || v === "") continue;
    const label = fields.find((f) => f.key === k)?.label ?? k;
    parts.push(`${label} ${typeof v === "string" ? JSON.stringify(v.length > 40 ? `${v.slice(0, 39)}…` : v) : String(v)}`);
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

/**
 * The EXTRACT model's view of the person's own entries in one table: similar past entries (what they said and what was
 * stored) and the newest rows, so it follows their wording, units and categories. Null when there is nothing.
 */
export function extractContext(col: { id: string; fields: Field[] }, similar: PastEntry[], recent: RecentRows): string | null {
  const lines: string[] = [];
  for (const e of similar.filter((x) => x.collectionId === col.id).slice(0, 3)) {
    const rows = e.values.slice(0, 2).map((r) => summarizeRow(col.fields, r)).filter(Boolean);
    if (rows.length) lines.push(`- said "${e.transcript.slice(0, 120)}" -> saved ${rows.join(" | ")}`);
  }
  for (const r of (recent.get(col.id) ?? []).slice(0, 2)) {
    const s = summarizeRow(col.fields, r);
    if (s) lines.push(`- recent row: ${s}`);
  }
  if (!lines.length) return null;
  return `This person's earlier entries in this table, for their usual wording, units and choices only (fill the row from THIS entry; never copy a value it does not say):\n${lines.join("\n")}`;
}
