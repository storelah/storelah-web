/** Absolute origin of the web API (EXPO_PUBLIC_API_URL, inlined at build time); the local dev server otherwise. */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000").replace(/\/+$/, "");
