/**
 * How an AI client and what it may do are named to the person, in one place for the consent page
 * (src/lib/mcp/connect.ts) and Settings → Connected AIs (src/lib/mcp/connections.ts), so both say the same words.
 */
import { SCOPE_READ, SCOPE_WRITE } from "@/lib/mcp/scopes";

/** A client with no name of its own. */
export const UNNAMED_CLIENT = "An AI app";

/** The hostname of a URL, or null. */
export function hostOf(url: string | null | undefined): string | null {
  try {
    return url ? new URL(url).hostname : null;
  } catch {
    return null;
  }
}

export type ClientRow = { clientId: string; name: string | null; clientDiscoveryId: string | null; redirectUris?: string[] | null };

/**
 * A client's name and the host that vouches for it: a client named by its metadata URL (CIMD, client_id an https URL)
 * by that URL's host, which the authorization server checked the document against; a registered (DCR) client by the
 * host its codes go to, since its name can be anything. `redirectUri`: the one in this request, when there is one.
 */
export function clientView(c: ClientRow, redirectUri?: string | null): { name: string; host: string | null; discovered: boolean } {
  const discovered = c.clientDiscoveryId === "cimd" || c.clientId.startsWith("https://");
  return { name: c.name?.trim() || UNNAMED_CLIENT, host: discovered ? hostOf(c.clientId) : hostOf(redirectUri ?? c.redirectUris?.[0]), discovered };
}

/** What a set of scopes lets a client do, in the person's words. offline_access and unknown scopes say nothing. */
export function scopeWords(scopes: readonly string[]): string[] {
  const out: string[] = [];
  if (scopes.includes(SCOPE_READ)) out.push("Read your apps and entries");
  if (scopes.includes(SCOPE_WRITE)) out.push("Add, change and delete entries");
  return out;
}
