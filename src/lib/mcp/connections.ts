/**
 * Settings → Connected AIs (src/components/connect/ConnectedAis.tsx, POST /api/connections/disconnect): which AI apps a person
 * has connected, when each was last used, the recent tool calls, and Disconnect.
 *
 * A connection is a client the person allowed (auth_oauth_consents) or one still holding a live refresh token for them.
 * Disconnect deletes the consent and revokes every refresh and opaque access token of that client for that person, on
 * the owner connection like the rest of auth_*; the client's JWT is refused at its next /mcp call, because the route
 * checks the consent on every call (src/app/mcp/route.ts). Activity comes from mcp_calls under the person's tenant (RLS).
 */
import { and, desc, eq, gt, inArray, isNull, lt, max, or, sql } from "drizzle-orm";
import { db, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { clientView, scopeWords, UNNAMED_CLIENT } from "@storelah/shared/mcp/client-view";

export type Connection = {
  clientId: string;
  /** The client's own name ("Claude Code", "ChatGPT"), else "An AI app". */
  name: string;
  /** The host behind a client named by its metadata URL (claude.ai, chatgpt.com); else the host it sends codes to. */
  host: string | null;
  /** What it may do, in the person's words. */
  allows: string[];
  connectedAt: Date | null;
  lastUsedAt: Date | null;
};

export type Activity = { id: string; clientName: string; tool: string; what: string; appSlug: string | null; ok: boolean; at: Date };

/** Most activity rows shown. */
export const ACTIVITY_ROWS = 20;

/** Each tool in the person's words. */
export const TOOL_WORDS: Record<string, string> = {
  list_apps: "Looked at your apps",
  describe_app: "Read how an app is set up",
  query_entries: "Read entries",
  aggregate_entries: "Added up entries",
  get_entry: "Read an entry",
  get_profile: "Checked which account it is",
  search: "Searched your data",
  fetch: "Opened a search result",
  add_entry: "Added an entry",
  log_entry: "Logged an entry from text",
  update_entry: "Changed an entry",
  delete_entry: "Deleted an entry",
};

/** A scope list in the person's words (the consent page's words: @storelah/shared/mcp/client-view). */
export const allowsOf = scopeWords;

/** The person's connected AI apps, most recently used (else connected) first. */
export async function listConnections(userId: string, tenantId: string): Promise<Connection[]> {
  const consents = await db.select().from(t.authOauthConsents).where(eq(t.authOauthConsents.userId, userId));
  const live = await db
    .select({ clientId: t.authOauthRefreshTokens.clientId, scopes: t.authOauthRefreshTokens.scopes, createdAt: t.authOauthRefreshTokens.createdAt })
    .from(t.authOauthRefreshTokens)
    .where(and(eq(t.authOauthRefreshTokens.userId, userId), isNull(t.authOauthRefreshTokens.revoked), or(isNull(t.authOauthRefreshTokens.expiresAt), gt(t.authOauthRefreshTokens.expiresAt, new Date()))));
  const ids = [...new Set([...consents.map((c) => c.clientId), ...live.map((r) => r.clientId)])];
  if (ids.length === 0) return [];
  const [clients, used] = await Promise.all([
    db
      .select({ clientId: t.authOauthClients.clientId, name: t.authOauthClients.name, clientDiscoveryId: t.authOauthClients.clientDiscoveryId, redirectUris: t.authOauthClients.redirectUris })
      .from(t.authOauthClients)
      .where(inArray(t.authOauthClients.clientId, ids)),
    withTenant(tenantId, (tx) =>
      tx
        .select({ clientId: t.mcpCalls.clientId, at: max(t.mcpCalls.createdAt) })
        .from(t.mcpCalls)
        .where(and(eq(t.mcpCalls.tenantId, tenantId), eq(t.mcpCalls.userId, userId), inArray(t.mcpCalls.clientId, ids)))
        .groupBy(t.mcpCalls.clientId),
    ),
  ]);
  return ids
    .map((clientId) => {
      const consent = consents.find((c) => c.clientId === clientId);
      const tokens = live.filter((r) => r.clientId === clientId);
      const client = clients.find((c) => c.clientId === clientId);
      const scopes = consent?.scopes ?? [...new Set(tokens.flatMap((r) => r.scopes))];
      const firstToken = tokens.map((r) => r.createdAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
      return {
        clientId,
        ...clientView({ clientId, name: client?.name ?? null, clientDiscoveryId: client?.clientDiscoveryId ?? null, redirectUris: client?.redirectUris ?? null }),
        allows: allowsOf(scopes),
        connectedAt: consent?.createdAt ?? firstToken,
        lastUsedAt: used.find((u) => u.clientId === clientId)?.at ?? null,
      };
    })
    .sort((a, b) => (b.lastUsedAt ?? b.connectedAt ?? new Date(0)).getTime() - (a.lastUsedAt ?? a.connectedAt ?? new Date(0)).getTime());
}

/**
 * Disconnects one AI app from the person: its consent goes, its refresh and opaque access tokens are revoked and its
 * unexchanged authorization codes deleted, so it can neither call /mcp again (the route checks the consent, and that a
 * token is not older than it) nor get a new token. True when there was something to
 * disconnect. One transaction on the owner connection.
 */
export async function disconnect(userId: string, clientId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const gone = await tx
      .delete(t.authOauthConsents)
      .where(and(eq(t.authOauthConsents.userId, userId), eq(t.authOauthConsents.clientId, clientId)))
      .returning({ id: t.authOauthConsents.id });
    const now = new Date();
    const revoked = await tx
      .update(t.authOauthRefreshTokens)
      .set({ revoked: now })
      .where(and(eq(t.authOauthRefreshTokens.userId, userId), eq(t.authOauthRefreshTokens.clientId, clientId), isNull(t.authOauthRefreshTokens.revoked)))
      .returning({ id: t.authOauthRefreshTokens.id });
    await tx.delete(t.authOauthAccessTokens).where(and(eq(t.authOauthAccessTokens.userId, userId), eq(t.authOauthAccessTokens.clientId, clientId)));
    // Codes issued but not yet exchanged: Better Auth's token endpoint does not look at the consent again, so a code
    // from before Disconnect would still turn into tokens. They are verification rows whose value is the JSON
    // {"type":"authorization_code","query":{…client_id…},"userId":…}; only those are parsed (other values are not JSON).
    const codes = await tx
      .delete(t.authVerifications)
      .where(
        // CASE, not AND: Postgres may evaluate AND's operands in any order, and a value that is not JSON must never be cast.
        sql`case when ${t.authVerifications.value} like '{"type":"authorization_code"%' then (${t.authVerifications.value}::jsonb ->> 'userId') = ${userId} and (${t.authVerifications.value}::jsonb -> 'query' ->> 'client_id') = ${clientId} else false end`,
      )
      .returning({ id: t.authVerifications.id });
    return gone.length + revoked.length + codes.length > 0;
  });
}

/** The person's last ACTIVITY_ROWS tool calls, newest first, with the client's name. */
export async function recentActivity(userId: string, tenantId: string, limit = ACTIVITY_ROWS): Promise<Activity[]> {
  const rows = await withTenant(tenantId, (tx) =>
    tx
      .select()
      .from(t.mcpCalls)
      .where(and(eq(t.mcpCalls.tenantId, tenantId), eq(t.mcpCalls.userId, userId)))
      .orderBy(desc(t.mcpCalls.createdAt))
      .limit(Math.max(1, Math.min(limit, ACTIVITY_ROWS))),
  );
  const ids = [...new Set(rows.map((r) => r.clientId))];
  const clients = ids.length
    ? await db
        .select({ clientId: t.authOauthClients.clientId, name: t.authOauthClients.name, clientDiscoveryId: t.authOauthClients.clientDiscoveryId, redirectUris: t.authOauthClients.redirectUris })
        .from(t.authOauthClients)
        .where(inArray(t.authOauthClients.clientId, ids))
    : [];
  return rows.map((r) => {
    const c = clients.find((x) => x.clientId === r.clientId);
    return {
      id: r.id,
      clientName: c ? clientView(c).name : UNNAMED_CLIENT,
      tool: r.tool,
      what: TOOL_WORDS[r.tool] ?? r.tool,
      appSlug: r.appSlug,
      ok: r.ok,
      at: r.createdAt,
    };
  });
}

/** How long a tool call stays in mcp_calls (the privacy page says so; change both together). */
export const ACTIVITY_DAYS = 90;
const PURGE_EVERY_MS = 60 * 60 * 1000;
const PURGE_CHUNK = 1000;
const PURGE_CHUNKS = 20;
const purge = globalThis as unknown as { mcpCallsPurgedAt?: number; mcpCallsPurging?: Promise<number> | null };

/**
 * Deletes mcp_calls rows older than ACTIVITY_DAYS, every tenant's, on the owner connection, in bounded chunks, at most
 * once an hour per process unless `force` (the debug log's purge pattern, src/lib/usage/queue.ts purgeCallLog). Run
 * lazily after a call is logged (src/lib/mcp/server.ts); never throws; resolves to the rows deleted.
 */
export function purgeOldActivity(force = false, now = Date.now()): Promise<number> {
  if (purge.mcpCallsPurging) return purge.mcpCallsPurging;
  if (!force && now - (purge.mcpCallsPurgedAt ?? 0) < PURGE_EVERY_MS) return Promise.resolve(0);
  purge.mcpCallsPurgedAt = now;
  purge.mcpCallsPurging = (async () => {
    const cutoff = new Date(now - ACTIVITY_DAYS * 86_400_000);
    let deleted = 0;
    try {
      for (let i = 0; i < PURGE_CHUNKS; i++) {
        const old = db.select({ id: t.mcpCalls.id }).from(t.mcpCalls).where(lt(t.mcpCalls.createdAt, cutoff)).limit(PURGE_CHUNK);
        const gone = await db.delete(t.mcpCalls).where(inArray(t.mcpCalls.id, old)).returning({ id: t.mcpCalls.id });
        deleted += gone.length;
        if (gone.length < PURGE_CHUNK) break;
      }
    } catch (e) {
      console.warn(`[mcp] activity purge failed: ${(e as Error).message}`);
    }
    return deleted;
  })().finally(() => {
    purge.mcpCallsPurging = null;
  });
  return purge.mcpCallsPurging;
}

/** Settings → Connected AIs' "Clear activity": deletes every tool call of this person, under RLS. Returns how many. */
export async function clearActivity(userId: string, tenantId: string): Promise<number> {
  const gone = await withTenant(tenantId, (tx) =>
    tx
      .delete(t.mcpCalls)
      .where(and(eq(t.mcpCalls.tenantId, tenantId), eq(t.mcpCalls.userId, userId)))
      .returning({ id: t.mcpCalls.id }),
  );
  return gone.length;
}
