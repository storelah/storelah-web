/**
 * The two pages an AI client sends a person to while connecting (src/app/(marketing)/connect): sign in, then allow.
 * The authorization server redirects to them with every /oauth2/authorize parameter plus a signature (exp, ba_iat,
 * ba_param, sig) over the lot; these helpers read that query back, check it, and name the client in plain words.
 */
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { clientView, hostOf, scopeWords } from "@storelah/shared/mcp/client-view";
import { SCOPE_READ } from "@storelah/shared/mcp/scopes";

type PageQuery = Record<string, string | string[] | undefined>;

/**
 * The page's query as the raw string the plugin signed (repeated keys kept, so `ba_param` and several `resource`
 * values survive). The signature is over the sorted parameters, so the order Next hands them in does not matter.
 */
export function rawQuery(params: PageQuery): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) for (const one of Array.isArray(v) ? v : v === undefined ? [] : [v]) q.append(k, one);
  return q.toString();
}

/** True when the query is the plugin's own, unaltered and not expired (10 minutes after the authorize request). */
export async function signedQueryValid(query: string): Promise<boolean> {
  if (!query) return false;
  return verifyOAuthQueryParams(query, (await auth.$context).secret);
}

/** Who is asking, as the consent page shows it: the name, the host behind it, and where the code will be sent. */
export type ClientView = { name: string; host: string | null; redirectHost: string | null; discovered: boolean };

/**
 * The client as the consent page names it (@storelah/shared/mcp/client-view): by its metadata URL's host when it has one;
 * a registered client only has the name it gave itself, so the page shows the redirect's host beside it (the MCP spec
 * asks for it: a name alone can be anything).
 */
export async function describeClient(clientId: string, redirectUri: string | null): Promise<ClientView> {
  const [row] = await db
    .select({ name: t.authOauthClients.name, clientDiscoveryId: t.authOauthClients.clientDiscoveryId })
    .from(t.authOauthClients)
    .where(eq(t.authOauthClients.clientId, clientId))
    .limit(1);
  const v = clientView({ clientId, name: row?.name ?? null, clientDiscoveryId: row?.clientDiscoveryId ?? null }, redirectUri);
  return { name: v.name, host: v.discovered ? v.host : null, redirectHost: hostOf(redirectUri), discovered: v.discovered };
}

/** What the requested scopes let the client do, in the person's words (no scope asked: the server's default, read). */
export function scopeLines(scope: string | null): string[] {
  const asked = (scope ?? "").split(" ").filter(Boolean);
  return scopeWords(asked.length ? asked : [SCOPE_READ]);
}

/** The first value of a page parameter. */
export const param = (params: PageQuery, key: string): string | null => {
  const v = params[key];
  return (Array.isArray(v) ? v[0] : v) ?? null;
};
