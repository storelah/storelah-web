// The E2E sign-in (06-TESTING.md "Maestro flows"): storelah://dev/session?cookie=… hands the app a session minted by
// scripts/dev-session.ts, so Maestro signs in without Google. Read only in a dev build (__DEV__) with
// EXPO_PUBLIC_E2E=1: the flag alone is inlined into any build made with the same .env.local, so a release build or
// OTA export refuses the link and the route does nothing but go home.
import * as SecureStore from "expo-secure-store";

/** Whether this build accepts storelah://dev/session: a dev build with EXPO_PUBLIC_E2E=1 (03-ARCHITECTURE.md). */
export const DEV_SESSION_ENABLED = __DEV__ && process.env.EXPO_PUBLIC_E2E === "1";

/** The key @better-auth/expo keeps its cookie jar under: `${storagePrefix}_cookie` (src/lib/auth/client.ts). */
export const COOKIE_STORE_KEY = "storelah_cookie";

/** Better Auth session cookies: the plain name over http, with the __Secure- prefix over https. */
const SESSION_COOKIE = /^(__Secure-)?[\w.-]+\.session_token$/;

/**
 * The signed token (`token.signature`, base64) URL-encoded, as Better Auth sets it, whether it arrives encoded or not.
 * The router decodes a query parameter more than once, so a "+" of the signature can come in as a space: base64 has
 * no spaces, so a space is put back as "+".
 */
function encodedValue(value: string): string {
  const plus = value.replace(/ /g, "+");
  let raw = plus;
  try {
    raw = decodeURIComponent(plus);
  } catch {}
  return encodeURIComponent(raw);
}

/**
 * Pure: the cookie jar @better-auth/expo stores for one `name=value` Cookie header (scripts/dev-session.ts prints
 * that header), or null when it is not a single Better Auth session cookie. The client echoes the stored value
 * verbatim in the Cookie header, so it is kept URL-encoded.
 */
export function devCookieJar(header: string): string | null {
  const text = header.trim();
  const eq = text.indexOf("=");
  if (eq <= 0 || text.includes(";")) return null;
  const name = text.slice(0, eq).trim();
  const value = text.slice(eq + 1).trim();
  if (!SESSION_COOKIE.test(name) || value === "" || /[\t\n\r]/.test(value)) return null;
  return JSON.stringify({ [name]: { value: encodedValue(value), expires: null } });
}

/** Stores the session cookie as the auth client would after a sign-in. False when the build or the header refuses it. */
export async function storeDevSession(header: string): Promise<boolean> {
  if (!DEV_SESSION_ENABLED) return false;
  const jar = devCookieJar(header);
  if (!jar) return false;
  await SecureStore.setItemAsync(COOKIE_STORE_KEY, jar);
  return true;
}
