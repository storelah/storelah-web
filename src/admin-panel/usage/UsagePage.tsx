import Link from "next/link";
import { Card, CardTitle, Empty, Stat, cx, segmented } from "@/components/ui";
import { requireAdminPage } from "@/lib/access";
import type { UsageFlow } from "@/lib/db/schema";
import { callLogSettings, type CallLogSettings } from "@/lib/usage/queue";
import { isPeriod, recentCalls, usageByFlow, usageByModel, usageByUser, usageTotals, type Period, type Sums } from "@/lib/usage/report";
import { CallsTable, TableScroll, td, th } from "./CallsTable";
import { APP_BUILDING, cost, FLOW_LABEL, tokens } from "./usage-format";

const PERIOD_LABEL: Record<Period, string> = { today: "Today", "7d": "7 days", "30d": "30 days", all: "All time" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const add = (a: Sums, b: Sums): Sums => ({
  calls: a.calls + b.calls,
  errors: a.errors + b.errors,
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cost: a.cost + b.cost,
  currency: a.calls ? a.currency : b.currency,
});
const ZERO: Sums = { calls: 0, errors: 0, inputTokens: 0, outputTokens: 0, cost: 0, currency: "USD" };

/** One line on what the per-call debug log keeps, so an admin knows why most calls are not listed. */
function callLogNote(s: CallLogSettings): string {
  const kept =
    s.mode === "off"
      ? "No calls are logged (USAGE_CALL_LOG=off)"
      : s.mode === "errors"
        ? "Only failed calls are logged"
        : s.mode === "all"
          ? "Every call is logged"
          : `Failed calls and ${Math.round(s.sampleRate * 1000) / 10}% of requests (all their calls) are logged`;
  return `${kept}, kept ${s.days} day${s.days === 1 ? "" : "s"}. Totals above count every call.`;
}

/**
 * Admin > Usage: what model calls cost over a period (whole Kuala Lumpur days), split into app building and data
 * ingestion, by model and by user, all from the daily rollup; then the calls the debug log kept (errors and sampled
 * requests), newest first a page at a time, each opening its payload view.
 */
export async function UsagePage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdminPage();
  const sp = await searchParams;
  const period: Period = isPeriod(sp.period) ? sp.period : "7d";
  const before = Number(sp.before) > 0 ? Number(sp.before) : null;
  const [totals, flows, models, users, recent] = await Promise.all([usageTotals(period), usageByFlow(period), usageByModel(period), usageByUser(period), recentCalls(period, before)]);

  const flowSums = new Map(flows.map((f) => [f.flow, f]));
  const sumOf = (list: UsageFlow[]) => list.reduce((acc, f) => add(acc, flowSums.get(f) ?? ZERO), ZERO);
  const building = sumOf(APP_BUILDING);
  const ingesting = sumOf(["ingest"]);
  const other = sumOf(["other"]);
  const currency = totals.currency;
  const share = (s: Sums) => (totals.cost > 0 ? `${Math.round((s.cost / totals.cost) * 100)}% of cost` : `${s.calls} calls`);

  return (
    <div className="space-y-6">
      <nav className={segmented.track} aria-label="Period">
        {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => (
          <Link key={p} href={`/admin/usage?period=${p}`} className={segmented.item(p === period)} aria-current={p === period ? "page" : undefined}>
            {PERIOD_LABEL[p]}
          </Link>
        ))}
      </nav>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Total cost" value={cost(totals.cost, currency)} sub={`${totals.calls.toLocaleString("en-US")} calls${totals.errors ? `, ${totals.errors} failed` : ""}`} />
        <Stat label="Tokens" value={tokens(totals.inputTokens + totals.outputTokens)} sub={`${tokens(totals.inputTokens)} in, ${tokens(totals.outputTokens)} out`} />
        <Stat label="App building" value={cost(building.cost, currency)} sub={share(building)} />
        <Stat label="Data ingestion" value={cost(ingesting.cost, currency)} sub={share(ingesting)} />
      </div>

      <Card>
        <CardTitle hint="App building = build chat, app builds and designed views">By flow</CardTitle>
        {totals.calls === 0 ? (
          <Empty>No model calls in this period.</Empty>
        ) : (
          <TableScroll minWidth={560}>
            <thead>
              <tr className="border-b border-line">
                <th className={th}>Flow</th>
                <th className={cx(th, "text-right")}>Calls</th>
                <th className={cx(th, "text-right")}>Tokens in / out</th>
                <th className={cx(th, "text-right")}>Cost</th>
                <th className={cx(th, "w-1/4")}>Share</th>
              </tr>
            </thead>
            <tbody>
              {[
                { label: "App building", sums: building, parts: APP_BUILDING },
                { label: "Data ingestion", sums: ingesting, parts: [] as UsageFlow[] },
                ...(other.calls ? [{ label: "Other (no request)", sums: other, parts: [] as UsageFlow[] }] : []),
              ].map((group) => (
                <FlowRows key={group.label} label={group.label} sums={group.sums} total={totals.cost} parts={group.parts.map((f) => ({ label: FLOW_LABEL[f], sums: flowSums.get(f) ?? ZERO }))} />
              ))}
            </tbody>
          </TableScroll>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle>By model</CardTitle>
          {models.length === 0 ? (
            <Empty>No model calls in this period.</Empty>
          ) : (
            <TableScroll minWidth={480}>
              <thead>
                <tr className="border-b border-line">
                  <th className={th}>Model</th>
                  <th className={cx(th, "text-right")}>Calls</th>
                  <th className={cx(th, "text-right")}>Tokens in / out</th>
                  <th className={cx(th, "text-right")}>Cost</th>
                </tr>
              </thead>
              <tbody>
                {models.map((m) => (
                  <tr key={m.model} className="border-b border-line last:border-0">
                    <td className={td}>
                      <span className="font-mono text-xs">{m.model}</span>
                      {m.label && m.label !== m.model && <span className="block text-xs text-ink-3">{m.label}</span>}
                    </td>
                    <td className={cx(td, "text-right")}>{m.calls.toLocaleString("en-US")}</td>
                    <td className={cx(td, "text-right")}>
                      {tokens(m.inputTokens)} <span className="text-ink-3">/</span> {tokens(m.outputTokens)}
                    </td>
                    <td className={cx(td, "text-right")}>{cost(m.cost, m.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </TableScroll>
          )}
        </Card>

        <Card>
          <CardTitle hint="Top 25 by cost">By user</CardTitle>
          {users.length === 0 ? (
            <Empty>No model calls in this period.</Empty>
          ) : (
            <TableScroll minWidth={480}>
              <thead>
                <tr className="border-b border-line">
                  <th className={th}>User</th>
                  <th className={cx(th, "text-right")}>Calls</th>
                  <th className={cx(th, "text-right")}>Tokens</th>
                  <th className={cx(th, "text-right")}>Cost</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.userId ?? "none"} className="border-b border-line last:border-0">
                    <td className={cx(td, "max-w-60 truncate")}>
                      {u.userId ? (
                        <>
                          {u.name || u.email || u.userId}
                          {u.email && u.name && <span className="block text-xs text-ink-3">{u.email}</span>}
                        </>
                      ) : (
                        <span className="text-ink-3">No user (scripts, background)</span>
                      )}
                    </td>
                    <td className={cx(td, "text-right")}>{u.calls.toLocaleString("en-US")}</td>
                    <td className={cx(td, "text-right")}>{tokens(u.inputTokens + u.outputTokens)}</td>
                    <td className={cx(td, "text-right")}>{cost(u.cost, u.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </TableScroll>
          )}
        </Card>
      </div>

      <Card>
        <CardTitle hint="Open a call to see what was sent and returned">Recent errors &amp; samples</CardTitle>
        <p className="-mt-2 mb-3 text-xs text-ink-3">{callLogNote(callLogSettings())}</p>
        {recent.rows.length === 0 ? (
          <Empty>{before ? "No older logged calls in this period." : "No logged calls in this period."}</Empty>
        ) : (
          <CallsTable rows={recent.rows} />
        )}
        {(before || recent.next) && (
          <div className="mt-4 flex justify-between gap-3 text-sm">
            {before ? (
              <Link href={`/admin/usage?period=${period}`} className="text-ink-2 hover:text-ink">
                ← Newest
              </Link>
            ) : (
              <span />
            )}
            {recent.next && (
              <Link href={`/admin/usage?period=${period}&before=${recent.next}`} className="text-ink-2 hover:text-ink">
                Older →
              </Link>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

/** A flow group's row with a share bar, then its parts indented under it (app building has three). */
function FlowRows({ label, sums, total, parts }: { label: string; sums: Sums; total: number; parts: { label: string; sums: Sums }[] }) {
  const pct = (s: Sums) => (total > 0 ? Math.round((s.cost / total) * 1000) / 10 : 0);
  const row = (name: string, s: Sums, sub: boolean) => (
    <tr key={name} className={cx("border-b border-line last:border-0", sub && "text-ink-2")}>
      <td className={cx(td, sub && "pl-7 text-xs")}>{name}</td>
      <td className={cx(td, "text-right")}>{s.calls.toLocaleString("en-US")}</td>
      <td className={cx(td, "text-right")}>
        {tokens(s.inputTokens)} <span className="text-ink-3">/</span> {tokens(s.outputTokens)}
      </td>
      <td className={cx(td, "text-right")}>{cost(s.cost, s.currency)}</td>
      <td className={td}>
        <div className="flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface">
            <div className={cx("h-full rounded-full", sub ? "bg-line-strong" : "bg-data")} style={{ width: `${pct(s)}%` }} />
          </div>
          <span className="w-10 text-right text-xs text-ink-3">{pct(s)}%</span>
        </div>
      </td>
    </tr>
  );
  return (
    <>
      {row(label, sums, false)}
      {parts.map((p) => row(p.label, p.sums, true))}
    </>
  );
}
