/**
 * The tables a session can dictate into, loaded once per session and kept off the hot path.
 *
 * Loading the schema is three queries (apps, collections, fields); a turn must not pay for that. The snapshot is
 * loaded when the session starts, and afterwards a cheap fingerprint query (an md5 over the tenant's collections and
 * fields) runs in the background at most every `checkEveryMs`; only when the fingerprint changed is the full schema
 * reloaded. Readers always get the last good snapshot synchronously, so a table created in the web app mid-session
 * shows up a few seconds later without any turn waiting on the database.
 */
import { sql } from "drizzle-orm";
import { listCollections } from "@/lib/apps";
import { withTenant } from "@/lib/db/client";
import type { AgentConfig } from "../config";
import type { SchemaSnapshot } from "../contracts";
import { toTableCtx } from "../router/tables";

/** One md5 over everything a TableCtx is built from. Rows are visible only for the tenant (RLS). */
async function fingerprint(tenantId: string): Promise<string> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<{ v: string }>(sql`
      select md5(
        coalesce((select string_agg(a.id::text || a.name || a.description, '|' order by a.id) from apps a where a.tenant_id = ${tenantId}::uuid), '') || '#' ||
        coalesce((select string_agg(c.id::text || c.label || c.description || c.position::text, '|' order by c.id) from collections c where c.tenant_id = ${tenantId}::uuid), '') || '#' ||
        coalesce((select string_agg(f.id::text || f.key || f.type || f.label || f.description || f.required::text || f.options::text || f.position::text, '|' order by f.id) from fields f where f.tenant_id = ${tenantId}::uuid), '')
      ) as v`),
  );
  return rows[0]?.v ?? "empty";
}

/**
 * Loads a fresh snapshot: every collection of every app the tenant has, as TableCtx, but a locked one. Speech can't
 * write a locked table (write-policy.ts), so the agent never names, files or moves into one. Locks are set when a
 * template is adopted, with the table, so the fingerprint needs no column for them.
 */
export async function loadSchema(tenantId: string, cfg: Pick<AgentConfig, "requireAmount">): Promise<SchemaSnapshot> {
  const [version, collections] = await Promise.all([fingerprint(tenantId), listCollections(tenantId)]);
  const open = collections.filter((c) => c.writePolicy !== "locked");
  return { tenantId, tables: toTableCtx(open, { requireAmount: cfg.requireAmount }), version: version.slice(0, 12), loadedAt: Date.now() };
}

export class SchemaCache {
  #snapshot: SchemaSnapshot;
  #checkedAt = Date.now();
  #checking: Promise<void> | null = null;
  #listeners: ((s: SchemaSnapshot) => void)[] = [];

  private constructor(
    private readonly tenantId: string,
    private readonly cfg: Pick<AgentConfig, "requireAmount">,
    snapshot: SchemaSnapshot,
    private readonly checkEveryMs: number,
  ) {
    this.#snapshot = snapshot;
  }

  static async create(tenantId: string, cfg: Pick<AgentConfig, "requireAmount">, checkEveryMs = 10_000): Promise<SchemaCache> {
    return new SchemaCache(tenantId, cfg, await loadSchema(tenantId, cfg), checkEveryMs);
  }

  /** Called after a reload that changed the schema (new version), e.g. to refresh the LLM prompt and STT vocabulary. */
  onChange(fn: (s: SchemaSnapshot) => void): void {
    this.#listeners.push(fn);
  }

  #set(next: SchemaSnapshot): void {
    const changed = next.version !== this.#snapshot.version;
    this.#snapshot = next;
    if (!changed) return;
    for (const fn of this.#listeners) {
      try {
        fn(next);
      } catch (e) {
        console.warn(`[agent] schema listener failed: ${(e as Error).message}`);
      }
    }
  }

  /** The last good snapshot. Never waits; schedules a background change check when the last one is old enough. */
  current(): SchemaSnapshot {
    if (Date.now() - this.#checkedAt >= this.checkEveryMs) void this.check();
    return this.#snapshot;
  }

  /** Reloads only when the fingerprint moved. Errors keep the old snapshot (a DB blip must not empty the table list). */
  check(): Promise<void> {
    if (this.#checking) return this.#checking;
    this.#checkedAt = Date.now();
    this.#checking = (async () => {
      try {
        const v = (await fingerprint(this.tenantId)).slice(0, 12);
        if (v !== this.#snapshot.version) this.#set(await loadSchema(this.tenantId, this.cfg));
      } catch (e) {
        console.warn(`[agent] schema check failed, keeping version ${this.#snapshot.version}: ${(e as Error).message}`);
      } finally {
        this.#checking = null;
      }
    })();
    return this.#checking;
  }

  /** Forces a reload now (e.g. when an RPC names a table the snapshot does not know). */
  async refresh(): Promise<SchemaSnapshot> {
    try {
      this.#checkedAt = Date.now();
      this.#set(await loadSchema(this.tenantId, this.cfg));
    } catch (e) {
      console.warn(`[agent] schema refresh failed: ${(e as Error).message}`);
    }
    return this.#snapshot;
  }
}
