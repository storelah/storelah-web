/**
 * The speech-to-text vocabulary hint for one tenant: the words this person is likely to say that a general model
 * mishears, derived from their own workspace (never a hand-written list), and sent to grok as xAI key terms
 * (src/lib/ai/asr.ts). In order, until KEYTERM_LIMITS.maxTerms (100) terms:
 *
 *   1. their apps' and tables' names (the words they file by);
 *   2. the labels of their select fields' options (the categories they pick from);
 *   3. the spoken names of the currencies their money fields use, and their number fields' units;
 *   4. what they write most: short text values they repeat (an item, a place, a person) and then single words that
 *      recur across their recent records' text fields, counted once per record, at least MIN_RECORDS records each.
 *
 * Built from the schema the pipeline already loaded (no query) plus the recent records, which are read in the
 * background and cached per tenant (CAPTURE_KEYTERMS_CACHE_MS, 30 minutes by default; a stale entry is still used
 * while a fresh one is read), so the hint never puts a database read on the capture's critical path. The cache is
 * process-local and kept on globalThis, like the schema cache.
 *
 * Pure parts (schemaTerms, frequentTerms, mergeTerms) are exported for the tests; the loader is passed in.
 */
import { keyterms as clampTerms, KEYTERM_LIMITS } from "@/lib/ai/asr";
import { currencyNames, CURRENCY_WORDS } from "./parse";
import { FILLER_WORDS, wordsOf } from "./vocab-echo";
import { failureCode } from "./capture-log";

/** The tenant's locale profile as this module reads it: a money field without its own currency is in `currency`. */
export type KeytermProfile = { currency?: string; locale?: string };

/** A table as this module reads it (a subset of what listCollections returns). */
export type KeytermTable = {
  id: string;
  label: string;
  app: { name: string };
  fields: { key: string; type: string; options?: { choices?: { value: string; label: string }[]; currency?: string; unit?: string } | null }[];
};

/** One recent record: its table and its values. */
export type KeytermRecord = { collectionId: string; data: Record<string, unknown> };

/** Budget per group, so one large group cannot crowd the others out of the 100. */
export const KEYTERM_BUDGET = { names: 30, labels: 30, units: 10, phrases: 15, words: 30 } as const;
/** A recent word or phrase must appear in at least this many records to count as the person's vocabulary. */
export const MIN_RECORDS = 2;
/** Records read per table for the frequent words, newest first, and tables read at most. */
export const RECENT_PER_TABLE = 50;
export const RECENT_TABLES = 20;

/**
 * Common English function words, as a frequency list would rank them: never vocabulary. Generic (no domain words),
 * on top of vocab-echo's filler words.
 */
const STOPWORDS = new Set(
  (
    "about after again all also am are because been before being both can could did does doing done down during each few from " +
    "further had has have having how into more most much must not now off once only other over own same should some such than " +
    "too under until very what when where which while who whom why will would yes yet " +
    "one two three four five six seven eight nine ten hundred thousand today yesterday tomorrow morning evening night"
  ).split(/\s+/),
);

/** Names of apps and tables, then option labels, then currencies and units, each list in schema order. */
export function schemaTerms(tables: readonly KeytermTable[], profile: KeytermProfile = {}): { names: string[]; labels: string[]; units: string[] } {
  const fallback = (profile.currency || "MYR").toUpperCase();
  const names: string[] = [];
  const labels: string[] = [];
  const units: string[] = [];
  for (const t of tables) names.push(t.app.name);
  for (const t of tables) names.push(t.label);
  for (const t of tables) {
    for (const f of t.fields) {
      if (f.type === "select") for (const c of f.options?.choices ?? []) labels.push(c.label || c.value);
      if (f.type === "currency") {
        const code = (f.options?.currency || fallback).toUpperCase();
        // Only the spoken names: codes ("myr") and the cent words are not what speech-to-text needs help with. A
        // currency the table does not list is named by Intl in the tenant's locale.
        const said = (CURRENCY_WORDS[code] ?? currencyNames(code, profile.locale)).filter((w) => w.length > 3 && w !== code.toLowerCase() && !/^(cents|pence|bucks|sen)$/.test(w));
        units.push(...said);
      }
      if (f.type === "number" && f.options?.unit && f.options.unit.length > 2) units.push(f.options.unit);
    }
  }
  return { names, labels, units };
}

/**
 * What the person writes most in their text fields: whole short values they repeat ("Fried rice", "Ali"), then single
 * words recurring across records. Counted once per record, so one long note cannot dominate. Words that are numbers,
 * shorter than 3 letters or function words are skipped, as are terms already in `known` (lower-case).
 */
export function frequentTerms(tables: readonly KeytermTable[], records: readonly KeytermRecord[], known: ReadonlySet<string> = new Set()): { phrases: string[]; words: string[] } {
  const textKeys = new Map(tables.map((t) => [t.id, t.fields.filter((f) => f.type === "text").map((f) => f.key)]));
  const phraseCount = new Map<string, { n: number; shown: string }>();
  const wordCount = new Map<string, number>();
  for (const r of records) {
    const keys = textKeys.get(r.collectionId) ?? [];
    const seenWords = new Set<string>();
    const seenPhrases = new Set<string>();
    for (const k of keys) {
      const v = r.data?.[k];
      if (typeof v !== "string") continue;
      const value = v.replace(/\s+/g, " ").trim();
      if (!value) continue;
      const words = wordsOf(value);
      // A short value said as a whole (an item, a name, a place): kept with its own spelling.
      if (words.length >= 1 && words.length <= 3 && value.length <= 30 && !/\p{N}/u.test(value)) {
        const key = words.join(" ");
        if (!seenPhrases.has(key)) {
          seenPhrases.add(key);
          const cur = phraseCount.get(key);
          phraseCount.set(key, { n: (cur?.n ?? 0) + 1, shown: cur?.shown ?? value });
        }
      }
      for (const w of words) {
        if (w.length < 3 || /\p{N}/u.test(w) || FILLER_WORDS.has(w) || STOPWORDS.has(w) || seenWords.has(w)) continue;
        seenWords.add(w);
        wordCount.set(w, (wordCount.get(w) ?? 0) + 1);
      }
    }
  }
  const rank = <T>(m: Map<string, T>, n: (v: T) => number) =>
    [...m.entries()].filter(([, v]) => n(v) >= MIN_RECORDS).sort((a, b) => n(b[1]) - n(a[1]) || a[0].localeCompare(b[0]));
  const phrases = rank(phraseCount, (v) => v.n)
    .filter(([k]) => !known.has(k) && k.split(" ").some((w) => w.length >= 3 && !FILLER_WORDS.has(w) && !STOPWORDS.has(w)))
    .map(([, v]) => v.shown);
  // A word inside a phrase that is sent anyway adds nothing ("fried" next to "Fried rice").
  const inPhrases = new Set(phrases.slice(0, KEYTERM_BUDGET.phrases).flatMap((p) => wordsOf(p)));
  const words = rank(wordCount, (n) => n)
    .map(([w]) => w)
    .filter((w) => !known.has(w) && !inPhrases.has(w));
  return { phrases, words };
}

/** The groups merged in priority order, each within its budget, then clamped to xAI's limits (dedup, length, count). */
export function mergeTerms(groups: { names: string[]; labels: string[]; units: string[]; phrases?: string[]; words?: string[] }): string[] {
  const take = (xs: string[] | undefined, n: number) => clampTerms(xs ?? []).slice(0, n);
  return clampTerms([
    ...take(groups.names, KEYTERM_BUDGET.names),
    ...take(groups.labels, KEYTERM_BUDGET.labels),
    ...take(groups.units, KEYTERM_BUDGET.units),
    ...take(groups.phrases, KEYTERM_BUDGET.phrases),
    ...take(groups.words, KEYTERM_BUDGET.words),
  ]).slice(0, KEYTERM_LIMITS.maxTerms);
}

/** The schema terms alone (no records): what a first capture on a cold process sends. */
export function termsFromSchema(tables: readonly KeytermTable[], profile: KeytermProfile = {}): string[] {
  return mergeTerms(schemaTerms(tables, profile));
}

/** A tenant's cached hint: the schema's terms as of `schemaKey`, and the frequent ones read at `at`. */
type Entry = { schemaKey: string; schema: ReturnType<typeof schemaTerms>; phrases: string[]; words: string[]; terms: string[]; at: number; refreshing: boolean };
const KEY = Symbol.for("storelah.ingest.keyterms");
const g = globalThis as unknown as Record<symbol, Map<string, Entry> | undefined>;
const cache = () => (g[KEY] ??= new Map());
const cacheKey = (tenantId: string, appId?: string) => `${tenantId}:${appId ?? ""}`;

/** How long a tenant's frequent words are fresh (CAPTURE_KEYTERMS_CACHE_MS, default 30 min); after that they are still used while re-read. */
export function keytermTtlMs(): number {
  const n = Number(process.env.CAPTURE_KEYTERMS_CACHE_MS);
  return process.env.CAPTURE_KEYTERMS_CACHE_MS && Number.isFinite(n) && n >= 0 ? n : 30 * 60_000;
}

/**
 * How long the first voice capture of a tenant in this process waits for its apps and tables before it starts
 * speech-to-text without a hint (CAPTURE_KEYTERMS_WAIT_MS, default 150 ms). Later captures use the cached terms and
 * do not wait at all.
 */
export function keytermWaitMs(): number {
  const n = Number(process.env.CAPTURE_KEYTERMS_WAIT_MS);
  return process.env.CAPTURE_KEYTERMS_WAIT_MS && Number.isFinite(n) && n >= 0 ? n : 150;
}

/** The cached terms for this tenant (and app scope), fresh or stale; null when none were built in this process yet. */
export function peekKeyterms(tenantId: string, appId?: string): string[] | null {
  return cache().get(cacheKey(tenantId, appId))?.terms ?? null;
}

/** Forgets every cached hint (of one tenant, or all): tests. */
export function forgetKeyterms(tenantId?: string): void {
  if (!tenantId) return cache().clear();
  for (const k of [...cache().keys()]) if (k.startsWith(`${tenantId}:`)) cache().delete(k);
}

/**
 * Called once the pipeline has the tenant's tables. The schema part is brought up to date at once whenever the schema
 * changed (a new table or option is in the next capture's hint); when the frequent words are missing or stale, the
 * recent records are read in the background to add them. Never throws and is never awaited on the capture's path;
 * returns the background read for the tests.
 */
export function refreshKeyterms(
  tenantId: string,
  appId: string | undefined,
  tables: readonly KeytermTable[],
  loadRecent: (tables: readonly KeytermTable[]) => Promise<KeytermRecord[]>,
  now: () => number = Date.now,
  profile: KeytermProfile = {},
): Promise<void> {
  const key = cacheKey(tenantId, appId);
  const schema = schemaTerms(tables, profile);
  const schemaKey = JSON.stringify(schema);
  const prev = cache().get(key);
  let entry: Entry = prev ?? { schemaKey: "", schema, phrases: [], words: [], terms: [], at: 0, refreshing: false };
  if (entry.schemaKey !== schemaKey) {
    entry = { ...entry, schemaKey, schema, terms: mergeTerms({ ...schema, phrases: entry.phrases, words: entry.words }) };
    cache().set(key, entry);
  }
  if (entry.refreshing || (entry.at > 0 && now() - entry.at < keytermTtlMs())) return Promise.resolve();
  cache().set(key, { ...entry, refreshing: true });
  const known = new Set([...schema.names, ...schema.labels, ...schema.units].flatMap((x) => [x.toLowerCase(), ...wordsOf(x)]));
  const done = (phrases: string[], words: string[]) => {
    // The schema may have changed while the records were read: merge onto the entry as it is now.
    const cur = cache().get(key) ?? entry;
    cache().set(key, { ...cur, phrases, words, terms: mergeTerms({ ...cur.schema, phrases, words }), at: now(), refreshing: false });
  };
  return loadRecent(tables.filter((t) => t.fields.some((f) => f.type === "text")).slice(0, RECENT_TABLES))
    .then((records) => {
      const { phrases, words } = frequentTerms(tables, records, known);
      done(phrases, words);
    })
    .catch((e: unknown) => {
      console.warn(`[stt] key terms: recent words not read: ${failureCode(e)}`);
      done(entry.phrases, entry.words);
    });
}
