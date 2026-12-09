// Typed wrapper over expo-sqlite/kv-store (03-ARCHITECTURE.md "Persistent kv"). Values are JSON; the sync API is
// used because these are small flags read during render. A value that will not parse reads as missing.
import { Storage } from "expo-sqlite/kv-store";

type KvSchema = {
  "storelah:onboarded": boolean;
  /** Who gave the AI processing consent on this device, and when (ISO). Consent is personal, so it is per user. */
  "storelah:consent": { userId: string; at: string };
  /**
   * When Continue with Google was pressed on Sign in (ISO): the agreement its footnote asks for, given before anyone is
   * signed in. Kept only until GET /api/me names who signed in, who then takes it as their consent (lib/consent.ts).
   */
  "storelah:consentPending": string;
  /** ISO time of the last visit to Notifications (unread badge). */
  "storelah:logsVisit": string;
  "storelah:buildModel": string;
  /** Up next's items a reminder hides, each key until when (ms since the epoch). */
  "storelah:upNextHidden": Record<string, number>;
  /** The apps Home's messages leave out ("Show items from"), by slug. */
  "storelah:upNextOff": Record<string, true>;
  /** Settings › Appearance (ui/appearance.ts): per device, kept on sign-out. */
  "storelah:appearance": "system" | "light" | "dark";
  /**
   * Who has seen the first-open tour on this device, and when (ISO), by user id (features/onboarding/seen.ts): kept on
   * sign-out, so an account isn't shown it twice here while its server flag is still on its way.
   */
  "storelah:tourSeen": Record<string, string>;
  /** Who has answered the "Set up Expenses" popup on this device, and when (ISO), by user id: kept as `tourSeen` is. */
  "storelah:expensesOffered": Record<string, string>;
};

export type KvKey = keyof KvSchema;

/**
 * Keys an older build wrote that nothing reads any more: "storelah:voiceSpeech" (the retired Voice screen's speech
 * settings). Dropped once at start-up (app/_layout.tsx), so an old install doesn't keep them.
 */
const RETIRED_KEYS = ["storelah:voiceSpeech"] as const;

/** Removes RETIRED_KEYS. Safe to call on every launch: removing a missing key does nothing. */
export function dropRetiredKeys(): void {
  for (const key of RETIRED_KEYS) Storage.removeItemSync(key);
}

export const kv = {
  get<K extends KvKey>(key: K): KvSchema[K] | null {
    const raw = Storage.getItemSync(key);
    if (raw == null) return null;
    try {
      return JSON.parse(raw) as KvSchema[K];
    } catch {
      return null;
    }
  },
  set<K extends KvKey>(key: K, val: KvSchema[K]): void {
    Storage.setItemSync(key, JSON.stringify(val));
  },
  remove(key: KvKey): void {
    Storage.removeItemSync(key);
  },
};
