/** The web app's production origin (docs/setup/railway.md: storelah-web serves storelah.com and www.storelah.com). */
export const PRODUCTION_API_URL = "https://www.storelah.com";

/**
 * The local web dev server (`pnpm dev`) as the simulator reaches it. Kept on localhost, never Metro's address: Google
 * returns to BETTER_AUTH_URL (http://localhost:3000), and better-auth's OAuth state cookie only matches there.
 */
export const DEV_API_URL = "http://localhost:3000";

/**
 * Absolute origin of the web API, without a trailing slash:
 * 1. EXPO_PUBLIC_API_URL when set (inlined at bundle time; scripts/ios-device-run.sh sets it for an iPhone build);
 * 2. a development bundle talks to the dev server on localhost;
 * 3. a release bundle talks to production.
 */
export function resolveApiUrl(opts: { envUrl?: string; isDev: boolean }): string {
  const { envUrl, isDev } = opts;
  if (envUrl?.trim()) return envUrl.trim().replace(/\/+$/, "");
  return isDev ? DEV_API_URL : PRODUCTION_API_URL;
}

export const API_URL = resolveApiUrl({ envUrl: process.env.EXPO_PUBLIC_API_URL, isDev: __DEV__ });
