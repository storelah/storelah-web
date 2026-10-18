/**
 * A short-lived, per-tenant, in-process cache of what `listCollections` returns (apps, tables, fields), so a capture
 * does not read three tables before it can even start transcribing. Entries live `ttlMs` (CAPTURE_SCHEMA_CACHE_MS,
 * 45 s by default) and are dropped at once by `invalidateTenantSchema`, which every write path of apps, tables and
 * fields in this process calls (src/lib/apps.ts, src/lib/schema-edit.ts, src/lib/ai/blueprint.ts). A write from
 * another process (the voice agent, a script) is picked up when the entry expires.
 *
 * No database import here: the loader is passed in, so the write paths can import this module without a cycle.
 * Kept on globalThis so Next.js dev's separately bundled route modules share one cache.
 */

type Entry = { value: Promise<unknown>; at: number; generation: number };
type Store = { entries: Map<string, Entry>; generations: Map<string, number> };

const KEY = Symbol.for("storelah.ingest.schemaCache");
const g = globalThis as unknown as Record<symbol, Store | undefined>;

function store(): Store {
  return (g[KEY] ??= { entries: new Map(), generations: new Map() });
}

/** Forget a tenant's cached schema. Call after any write to its apps, collections or fields. */
export function invalidateTenantSchema(tenantId: string): void {
  const s = store();
  s.entries.delete(tenantId);
  s.generations.set(tenantId, (s.generations.get(tenantId) ?? 0) + 1);
}

/**
 * The tenant's schema, from the cache when fresh, else from `load` (concurrent callers share one load). A load that
 * was overtaken by an invalidation is returned to its caller but not kept, so a write is never hidden by a read that
 * started before it.
 */
export async function cachedSchema<T>(tenantId: string, ttlMs: number, load: () => Promise<T>, now: () => number = Date.now): Promise<{ value: T; hit: boolean }> {
  const s = store();
  const generation = s.generations.get(tenantId) ?? 0;
  const hit = s.entries.get(tenantId);
  if (ttlMs > 0 && hit && hit.generation === generation && now() - hit.at < ttlMs) return { value: (await hit.value) as T, hit: true };
  const value = load();
  if (ttlMs > 0) {
    const entry: Entry = { value, at: now(), generation };
    s.entries.set(tenantId, entry);
    // A failed load is not cached; neither is one an invalidation overtook.
    value.then(
      () => {
        if ((s.generations.get(tenantId) ?? 0) !== generation && s.entries.get(tenantId) === entry) s.entries.delete(tenantId);
      },
      () => {
        if (s.entries.get(tenantId) === entry) s.entries.delete(tenantId);
      },
    );
  }
  return { value: await value, hit: false };
}

const LAST = Symbol.for("storelah.ingest.lastTable");
const gl = globalThis as unknown as Record<symbol, Map<string, string> | undefined>;

/**
 * The table this tenant saved into most recently, as seen by this process: the guess a speculative extraction starts
 * on before Jev has answered. `null` when nothing was saved since the process started and nothing was seeded.
 */
export function lastTable(tenantId: string): string | null {
  return gl[LAST]?.get(tenantId) ?? null;
}

export function rememberLastTable(tenantId: string, collectionId: string): void {
  (gl[LAST] ??= new Map()).set(tenantId, collectionId);
}

/**
 * Values derived from a cached schema object (a table's card for DECIDE, say), computed once per object. The schema
 * cache hands out the same objects until it reloads, so this lives exactly as long as the cache entry it came from:
 * a schema write drops the entry, the next load makes new objects, and their derived values are made afresh.
 */
const DERIVED = new WeakMap<object, Map<string, unknown>>();

export function derived<T>(owner: object, key: string, make: () => T): T {
  let byKey = DERIVED.get(owner);
  if (!byKey) DERIVED.set(owner, (byKey = new Map()));
  if (!byKey.has(key)) byKey.set(key, make());
  return byKey.get(key) as T;
}
