/**
 * Calm by default (docs/architecture/notifications.md, "Calm"): which of the notices the rules would store
 * (./evaluate.ts) are written now. Pure, so the scheduled job (src/lib/notify/tick.ts) and the tests decide alike.
 *
 *  - Once: a notice is kept by its dedupe key, once per (rule, subject, period), and the `notices` row's unique
 *    (app_id, dedupe_key) is the backstop when two runs race.
 *  - Few: at most PER_APP a day from one app and PER_ACCOUNT a day in all, counted on the app's clock. What the caps
 *    leave out is gone for that day: nothing queues.
 *  - Quiet: nothing is written from 22:00 to 08:00 on the app's clock. Nothing queues either: the rules are worked out
 *    again on the first run after 08:00, so a notice falls due at quiet hours' end only if it still applies then (a
 *    to-do ticked at midnight never says it's due), and one whose period has gone (yesterday's limit) is dropped.
 */
import type { NoticeDraft, NotifyMoment } from "./evaluate";

/** The most notices one app stores a day. */
export const PER_APP_A_DAY = 3;
/** The most notices an account stores a day, across its apps. */
export const PER_ACCOUNT_A_DAY = 5;
/** When no notice is written, on the app's clock: from 22:00 to 08:00. */
export const QUIET_HOURS = { from: "22:00", to: "08:00" } as const;

/** Whether a time of day ("HH:MM") falls in quiet hours, which may run past midnight. */
export function isQuiet(time: string, quiet: { from: string; to: string } = QUIET_HOURS): boolean {
  return quiet.from > quiet.to ? time >= quiet.from || time < quiet.to : time >= quiet.from && time < quiet.to;
}

/** What has been stored today already: the dedupe keys by app, and how many each app and the account wrote today. */
export type StoredToday = {
  /** Every key the apps hold for the periods under way, as `${appId} ${dedupeKey}`. */
  keys: ReadonlySet<string>;
  byApp: Readonly<Record<string, number>>;
  account: number;
};

export const storedKey = (appId: string, dedupeKey: string) => `${appId} ${dedupeKey}`;

/**
 * The drafts to write now, in their order: none in quiet hours; never one already stored or twice in one run; and only
 * while its app and the account are under their caps for the day.
 */
export function planNotices(
  drafts: readonly NoticeDraft[],
  at: NotifyMoment,
  stored: StoredToday,
  caps: { perApp: number; perAccount: number } = { perApp: PER_APP_A_DAY, perAccount: PER_ACCOUNT_A_DAY },
): NoticeDraft[] {
  if (isQuiet(at.time)) return [];
  const seen = new Set(stored.keys);
  const byApp = new Map(Object.entries(stored.byApp));
  let account = stored.account;
  const out: NoticeDraft[] = [];
  for (const draft of drafts) {
    const key = storedKey(draft.appId, draft.dedupeKey);
    if (seen.has(key)) continue;
    const ofApp = byApp.get(draft.appId) ?? 0;
    if (ofApp >= caps.perApp || account >= caps.perAccount) continue;
    seen.add(key);
    byApp.set(draft.appId, ofApp + 1);
    account += 1;
    out.push(draft);
  }
  return out;
}
