// The weekly Entries quota as the phone knows it (round 88; founder, 5 Dec: "It should not be a server check all the
// time, but rather a fetch periodically, hence latency wouldnt be added onto when the mic recording is required"). It is
// GET /api/me's `usage` for `ingest`, read by the session's me query when the app starts and whenever it comes back to
// the front (lib/api/lifecycle.ts), counted up by one in that query's cache as each upload is accepted, and set to the
// limit when the server refuses one for the quota anyway (the count was behind). The next read corrects either, and
// Settings' bar moves with it. Nothing is asked before a recording: the dock's mic reads this (Dock.tsx), and at the
// limit it opens the upgrade sheet (UpgradeSheet.tsx) instead.
import type { QueryClient } from "@tanstack/react-query";

import type { MeResponse } from "@storelah/shared/api/contracts";
import { APP_TZ, addDays, localDate } from "@storelah/shared/clock";
import { classify } from "@storelah/shared/capture/outbox-core";
import type { UploadReply } from "@storelah/shared/capture/queue-core";
import { DUE_WHEN_WORDS } from "@storelah/shared/logs/notification";

import { qk } from "@/lib/api/queries/keys";

export type Usage = MeResponse["usage"][number];

/** This week's Entries quota, or null when there is none to keep to (me not read yet, or the quota is off: limit 0). */
export function entriesQuota(me: Pick<MeResponse, "usage"> | undefined): Usage | null {
  return (me?.usage ?? []).find((u) => u.quota === "ingest" && u.limit > 0) ?? null;
}

/** What is used of a quota at `now`: nothing once its week has reset, until the next read says otherwise. */
export const usedNow = (u: Pick<Usage, "used" | "resetsAt">, now = Date.now()): number =>
  now >= Date.parse(u.resetsAt) ? 0 : u.used;

/** The Entries quota when it is used up at `now` (the mic opens the upgrade sheet then), else null. */
export function quotaFull(me: Pick<MeResponse, "usage"> | undefined, now = Date.now()): Usage | null {
  const quota = entriesQuota(me);
  return quota && usedNow(quota, now) >= quota.limit ? quota : null;
}

/** "200", "1,000": a count as the sheet and Settings write it. */
export const countWords = (n: number) => n.toLocaleString("en-US");

/**
 * The upgrade sheet's title and the refused card's words (founder, 5 Dec: "simple and short. Limit reached, upgrade"):
 * "Weekly", so it never reads as Expenses' "Today's limit reached" (a spending limit).
 */
export const LIMIT_REACHED = "Weekly limit reached";

/**
 * When more come, in the app's day words: "tomorrow" on the Sunday before, else "on Monday" (the week resets at Monday
 * 00:00 in the app's zone, rate-limit-core.ts KL_WEEK_OFFSET).
 */
export function moreWhen(resetsAt: string, now = Date.now()): string {
  const tomorrow = addDays(localDate(APP_TZ, new Date(now)), 1);
  return localDate(APP_TZ, new Date(resetsAt)) === tomorrow ? DUE_WHEN_WORDS.tomorrow.toLowerCase() : "on Monday";
}

/**
 * What an upload's answer means for the quota: "accepted" counts one entry; "full", a 429 that says `quota` (rate-limit.ts,
 * not the minute's burst limit), means it is used up; anything else leaves the count alone. The phone hears one
 * acceptance per entry (the outbox keeps no item once accepted), and a resend the server answers without counting is
 * the answer to a request it did count, so the phone never counts ahead. It can fall behind: confirming a held entry,
 * an AI app's log_entry, voice sessions and the web count on the server only, and its 429 then says the week is used.
 */
export function quotaAnswer(reply: UploadReply): "accepted" | "full" | null {
  if (classify(reply.status, reply.json, reply.retryAfter).kind === "accepted") return "accepted";
  const body = reply.json;
  return reply.status === 429 && body && "quota" in body && body.quota === true ? "full" : null;
}

const answers = new Set<(answer: "accepted" | "full") => void>();

/** Runs `cb` for each upload answer that moves the quota (the capture queue's uploads, queue.ts). */
export function onQuotaAnswer(cb: (answer: "accepted" | "full") => void): () => void {
  answers.add(cb);
  return () => void answers.delete(cb);
}

/** Tells the listeners what an upload's answer means for the quota, when it means anything. */
export function noteUploadReply(reply: UploadReply): void {
  const answer = quotaAnswer(reply);
  if (answer) answers.forEach((cb) => cb(answer));
}

/**
 * Applies an answer to the me query's cache: one more used once accepted; used up when refused for the quota, and me
 * read again then, since a count that far behind may be a week behind too.
 */
export function countAnswer(queryClient: QueryClient, answer: "accepted" | "full"): void {
  queryClient.setQueryData<MeResponse>(
    qk.me,
    (me) =>
      me && {
        ...me,
        usage: me.usage.map((u) =>
          u.quota === "ingest" && u.limit > 0 ? { ...u, used: answer === "full" ? u.limit : u.used + 1 } : u,
        ),
      },
  );
  if (answer === "full") void queryClient.invalidateQueries({ queryKey: qk.me });
}
