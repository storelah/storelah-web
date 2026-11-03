import { cx } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import type { Quota, QuotaUsage } from "@/lib/rate-limit-core";

/**
 * What counts against each quota shown, in the person's words. Build has ended, so its quota, which the server still
 * counts and sends, gets no bar.
 */
const COUNTS: Partial<Record<Quota, string>> = {
  ingest: "Entries, recorded or typed, and voice sessions",
};

/** "Monday 19 Oct, 12:00 am", in Kuala Lumpur time: the week always resets at midnight going into a Monday. */
const resetsOn = (d: Date) => `Monday ${formatDateTime(d, false)}`;

/**
 * The Settings page's weekly quota (src/lib/rate-limit.ts weeklyUsage, which leaves out a quota set to 0): a bar for
 * Ingest, "x of y this week", and when the week resets (Monday 00:00, Kuala Lumpur).
 */
export function UsageQuotas({ usage }: { usage: QuotaUsage[] }) {
  const quotas = usage.filter((u) => COUNTS[u.quota]);
  if (quotas.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-normal tracking-tight text-ink">This week</h2>
      <div className="surface space-y-5 p-5">
        {quotas.map((u) => {
          const full = u.used >= u.limit;
          return (
            <div key={u.quota} className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-base text-ink">{u.label}</span>
                <span className={cx("shrink-0 text-sm tabular-nums", full ? "text-bad" : "text-ink-2")}>
                  {u.used.toLocaleString("en-US")} of {u.limit.toLocaleString("en-US")} this week
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={`${u.label} used this week`}
                aria-valuemin={0}
                aria-valuemax={u.limit}
                aria-valuenow={u.used}
                className="h-2 overflow-hidden rounded-[var(--radius-pill)] bg-surface-2"
              >
                <div className={cx("h-full rounded-[var(--radius-pill)]", full ? "bg-bad" : "bg-accent")} style={{ width: `${Math.min(100, (u.used / u.limit) * 100)}%` }} />
              </div>
              <p className="text-xs text-ink-3">{full ? `Used up. It resets ${resetsOn(u.resetsAt)}.` : COUNTS[u.quota]}</p>
            </div>
          );
        })}
        <p className="text-xs text-ink-3">Resets {resetsOn(quotas[0].resetsAt)}.</p>
      </div>
    </section>
  );
}
