/**
 * Where to return after the pre-release gate. Every app page sends anyone not admitted to "/" (the landing page, where
 * the code is entered by holding the wordmark) with the page they asked for as `?next=`; once in, they go back there.
 * The value comes from the URL, so it is only ever a path on this site: anything that could leave it (an absolute
 * URL, "//host", a backslash, control characters) or that is not a page (/api) is dropped. Pure, so the proxy, the
 * server and the browser share it.
 */

/** The page a request asked for (path + query), stamped by the proxy (src/proxy.ts) for the (app) layout's gate. */
export const PATH_HEADER = "x-storelah-path";

const ORIGIN = "http://storelah.invalid";

/** `value` as a same-origin path + query, or null when it is not one (or is the landing page or an API). */
export function safeNext(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 1024 || !value.startsWith("/") || value.startsWith("//")) return null;
  if (value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value, ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== ORIGIN) return null;
  const path = url.pathname + url.search;
  // Checked again once resolved: "/..//host" resolves to "//host", which a browser reads as another site.
  if (url.pathname.startsWith("//") || url.pathname === "/" || url.pathname === "/api" || url.pathname.startsWith("/api/")) return null;
  return path;
}

/** Where someone goes once let in: `next` when it is a safe place to come back to, else their apps. */
export const nextOrApps = (next: unknown): string => safeNext(next) ?? "/apps";

/** The landing page, carrying `next` when it is a safe place to come back to. */
export function gateHref(next: unknown): string {
  const path = safeNext(next);
  return path ? `/?next=${encodeURIComponent(path)}` : "/";
}
