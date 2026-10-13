import { cx } from "@/components/ui";
import { APP_TZ } from "@/lib/format";
import type { Quota, QuotaUsage } from "@/lib/rate-limit-core";

/** What counts against each quota, in the person's words. */
const COUNTS: Record<Quota, string> = {
  build: "Build chat messages, app builds and view designs",
  ingest: "Entries, recorded or typed, and voice sessions",
};

/** "Monday 19 Oct", in Kuala Lumpur time (the week resets at its midnight). */
const resetDay = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: APP_TZ, weekday: "long", day: "numeric", month: "short" }).format(d).replace(",", "");

/**
 * The Settings page's weekly quotas (src/lib/rate-limit.ts weeklyUsage): one bar each for Build and Ingest, "x of y
 * this week", and when the week resets (Monday 00:00, Kuala Lumpur). A quota of 0 is off and shows no bar.
 */
export function UsageQuotas({ usage }: { usage: QuotaUsage[] }) {
  if (usage.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-normal tracking-tight text-ink">This week</h2>
      <div className="surface space-y-5 p-5">
        {usage.map((u) => {
          const full = u.limit > 0 && u.used >= u.limit;
          const pct = u.limit > 0 ? Math.min(100, (u.used / u.limit) * 100) : 0;
          return (
            <div key={u.quota} className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-base text-ink">{u.label}</span>
                <span className={cx("shrink-0 text-sm tabular-nums", full ? "text-bad" : "text-ink-2")}>
                  {u.limit > 0 ? `${u.used.toLocaleString("en-US")} of ${u.limit.toLocaleString("en-US")} this week` : `${u.used.toLocaleString("en-US")} this week`}
                </span>
              </div>
              {u.limit > 0 && (
                <div
                  role="progressbar"
                  aria-label={`${u.label} used this week`}
                  aria-valuemin={0}
                  aria-valuemax={u.limit}
                  aria-valuenow={u.used}
                  className="h-2 overflow-hidden rounded-[var(--radius-pill)] bg-surface-2"
                >
                  <div className={cx("h-full rounded-[var(--radius-pill)]", full ? "bg-bad" : "bg-accent")} style={{ width: `${pct}%` }} />
                </div>
              )}
              <p className="text-xs text-ink-3">{full ? `Used up. It resets ${resetDay(u.resetsAt)}.` : COUNTS[u.quota]}</p>
            </div>
          );
        })}
        <p className="text-xs text-ink-3">Resets {resetDay(usage[0].resetsAt)} at 12:00 am.</p>
      </div>
    </section>
  );
}
