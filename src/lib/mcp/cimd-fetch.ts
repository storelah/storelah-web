/**
 * The network transport cimd() fetches Client ID Metadata Documents (and a client's jwks_uri) with. It is
 * @better-auth/cimd/node's fetchClientMetadataResource with one change: of the host's DNS answers, an IPv4 address is
 * pinned before an IPv6 one. The plugin's own transport pins the first answer as the resolver returns it, and for
 * claude.ai that is an IPv6 address; on a network without an IPv6 route (this development machine, measured
 * 2026-10-22: connect ETIMEDOUT to 2607:6bc0::10) the fetch hangs until the plugin's 5 s timeout and Claude's
 * connection fails with "Metadata document fetch timed out". Every safety rule is kept: HTTPS only, GET and HEAD only,
 * one DNS resolution whose every answer must be public-routable, the chosen address pinned for the connection (so a
 * second lookup cannot be steered to a private one), SNI and Host left as the original name, redirects returned and
 * never followed.
 */
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { isPublicRoutableHost } from "@better-auth/core/utils/host";

const NO_BODY = new Set([204, 205, 304]);

function responseHeaders(headers: Record<string, string | string[] | undefined>): Headers {
  const out = new Headers();
  for (const [name, value] of Object.entries(headers)) {
    if (Array.isArray(value)) for (const v of value) out.append(name, v);
    else if (value !== undefined) out.append(name, value);
  }
  return out;
}

export async function fetchClientMetadataResource(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const webRequest = new Request(input, init);
  const url = new URL(webRequest.url);
  if (url.protocol !== "https:") throw new TypeError("CIMD transport requires an HTTPS URL");
  if (webRequest.method !== "GET" && webRequest.method !== "HEAD") throw new TypeError("CIMD transport supports only GET and HEAD");
  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (addresses.length === 0) throw new TypeError("metadata hostname returned no DNS addresses");
  for (const a of addresses) if (!isPublicRoutableHost(a.address)) throw new TypeError("metadata hostname must resolve only to public-routable addresses");
  const pinned = addresses.find((a) => a.family === 4) ?? addresses[0];
  const headers = Object.fromEntries(webRequest.headers.entries());
  headers.host = url.host;
  const signal = init?.signal ?? webRequest.signal;
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        agent: false,
        headers,
        method: webRequest.method,
        servername: isIP(url.hostname.replace(/^\[|\]$/g, "")) === 0 ? url.hostname : undefined,
        signal: signal ?? undefined,
        // Only ever the validated address, whether Node asks for one answer or all of them.
        lookup: (_hostname, options, callback) => {
          if ((options as { all?: boolean }).all) (callback as (e: null, a: { address: string; family: number }[]) => void)(null, [pinned]);
          else (callback as (e: null, a: string, f: number) => void)(null, pinned.address, pinned.family);
        },
      },
      (res) => {
        const status = res.statusCode ?? 500;
        const body = webRequest.method === "HEAD" || NO_BODY.has(status) ? null : (Readable.toWeb(res) as ReadableStream);
        resolve(new Response(body, { headers: responseHeaders(res.headers), status, statusText: res.statusMessage }));
      },
    );
    req.once("error", reject);
    req.end();
  });
}
