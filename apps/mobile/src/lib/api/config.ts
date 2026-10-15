import Constants from "expo-constants";

/** The web app's production origin (docs/setup/railway.md: storelah-web serves storelah.com and www.storelah.com). */
export const PRODUCTION_API_URL = "https://www.storelah.com";

/** Port of the local web dev server (`pnpm dev`, Next's default). */
export const DEV_API_PORT = 3000;

/**
 * Absolute origin of the web API, without a trailing slash:
 * 1. EXPO_PUBLIC_API_URL when set (inlined at bundle time; scripts/ios-device-run.sh sets it for a device build);
 * 2. a development bundle talks to the dev server on the machine Metro runs on (its LAN address on a phone,
 *    localhost on the simulator);
 * 3. a release bundle talks to production.
 */
export function resolveApiUrl(opts: { envUrl?: string; isDev: boolean; metroHostUri?: string | null }): string {
  const { envUrl, isDev, metroHostUri } = opts;
  if (envUrl?.trim()) return envUrl.trim().replace(/\/+$/, "");
  if (!isDev) return PRODUCTION_API_URL;
  // hostUri is "<host>:<metro port>" (e.g. "192.168.1.20:8081"); keep the host, swap in the web server's port.
  const host = metroHostUri?.split("/")[0]?.replace(/:\d+$/, "") || "localhost";
  return `http://${host}:${DEV_API_PORT}`;
}

export const API_URL = resolveApiUrl({
  envUrl: process.env.EXPO_PUBLIC_API_URL,
  isDev: __DEV__,
  metroHostUri: Constants.expoConfig?.hostUri,
});
