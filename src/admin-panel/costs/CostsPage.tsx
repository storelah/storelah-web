import Link from "next/link";
import { Card, CardTitle, Empty, Stat, cx, segmented } from "@/components/ui";
import { requireAdminPage } from "@/lib/access";
import { conversationList, conversationSentence, costOverview, latencyOverview, userCosts, type ConversationSummary, type CostOverview, type UserCostRow } from "@/lib/usage/costs";
import type { Period } from "@/lib/usage/report";
import { TableScroll, td, th } from "../usage/CallsTable";
import { tokens } from "../usage/usage-format";
import { BreakdownChart, BreakdownInline, BreakdownSpark, ErrorPanel } from "./Breakdown";
import { avgP95, num, PERIOD_LABEL, periodParam, seconds, usd } from "./costs-format";
import { LatencySection } from "./Latency";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const PAGE = 25;

/** A query's result or its error, so one failing section shows an error panel and the rest of the page still renders. */
type Loaded<T> = { ok: true; value: T } | { ok: false; error: unknown };
async function load<T>(what: string, run: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    console.error(`[admin/costs] ${what} failed`, error);
    return { ok: false, error };
  }
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function href(period: Period, extra: Record<string, string | null | undefined> = {}) {
  const q = new URLSearchParams({ period });
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  return `/admin/costs?${q}`;
}

/**
 * Admin > Costs: what the app costs in USD per user and per conversation over a period, with averages for the macro
 * view (per user, per conversation, per active day), where the money went (ASR / TTS / LLM building / LLM ingestion /
 * Jev / other), how long one ingestion and one app build take and where that time goes, each user's share, and every
 * voice conversation newest first; a conversation opens its per-step costs.
 * Every figure comes from src/lib/usage/costs.ts.
 */
export async function CostsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdminPage();
  const sp = await searchParams;
  const period = periodParam(one(sp.period));
  const userId = one(sp.user) || undefined;
  /** Which latency distribution is drawn: ingest (default) | build | kind:<kind> | step:<step>[|<model>] (latency-chart.ts). */
  const lat = one(sp.lat)?.slice(0, 300) || undefined;
  const beforeRaw = one(sp.before);
  const before = beforeRaw && !Number.isNaN(new Date(beforeRaw).getTime()) ? new Date(beforeRaw) : null;

  const [overview, latency, users, conversations] = await Promise.all([
    load("the overview", () => costOverview(period)),
    load("the latency", () => latencyOverview(period)),
    load("the per-user costs", () => userCosts(period)),
    load("the conversations", () => conversationList(period, { userId, before, limit: PAGE })),
  ]);

  const filteredUser = userId && users.ok ? users.value.find((u) => u.userId === userId) : undefined;
  const exportHref = (kind: "conversations" | "users" | "latency", format: "json" | "csv") => {
    const q = new URLSearchParams({ period, kind, format });
    if (kind === "conversations" && userId) q.set("user", userId);
    return `/api/admin/costs/export?${q}`;
  };

  return (
    <div className="space-y-6">
      <nav className={segmented.track} aria-label="Period">
        {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => (
          <Link key={p} href={href(p, { user: userId, lat })} className={segmented.item(p === period)} aria-current={p === period ? "page" : undefined}>
            {PERIOD_LABEL[p]}
          </Link>
        ))}
      </nav>

      {overview.ok ? <Overview o={overview.value} /> : <ErrorPanel what="the overview" error={overview.error} />}

      <section className="space-y-3" aria-label="Latency">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-normal tracking-tight text-ink">Latency</h2>
          <ExportLinks json={exportHref("latency", "json")} csv={exportHref("latency", "csv")} />
        </div>
        {latency.ok ? <LatencySection l={latency.value} selected={lat} selectHref={(key) => `${href(period, { user: userId, lat: key === "ingest" ? null : key })}#latency-distribution`} /> : <ErrorPanel what="the latency" error={latency.error} />}
      </section>

      <Card>
        <CardTitle hint={<ExportLinks json={exportHref("users", "json")} csv={exportHref("users", "csv")} />}>By user</CardTitle>
        {users.ok ? <UsersTable rows={users.value} period={period} /> : <ErrorPanel what="the per-user costs" error={users.error} />}
      </Card>

      <Card id="conversations">
        <CardTitle hint={<ExportLinks json={exportHref("conversations", "json")} csv={exportHref("conversations", "csv")} />}>Conversations</CardTitle>
        {userId && (
          <p className="mb-3 text-sm text-ink-2">
            Only {filteredUser?.name || filteredUser?.email || "one user"}&rsquo;s conversations.{" "}
            <Link href={`${href(period)}#conversations`} className="text-ink underline-offset-2 hover:underline">
              Show everyone
            </Link>
          </p>
        )}
        {conversations.ok ? (
          <ConversationRows rows={conversations.value} period={period} userId={userId} before={before} />
        ) : (
          <ErrorPanel what="the conversations" error={conversations.error} />
        )}
      </Card>
    </div>
  );
}

function ExportLinks({ json, csv }: { json: string; csv: string }) {
  return (
    <span className="flex gap-3">
      <a href={csv} download className="text-ink-2 hover:text-ink">
        Export CSV
      </a>
      <a href={json} download className="text-ink-2 hover:text-ink">
        JSON
      </a>
    </span>
  );
}

function Overview({ o }: { o: CostOverview }) {
  const { build, ingest } = o.avgLlmPerUser;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Total cost" value={usd(o.totalCostUsd)} sub={`${num(o.conversations)} conversation${o.conversations === 1 ? "" : "s"}`} />
        <Stat label="Active users" value={num(o.activeUsers)} sub={`${seconds(o.totalAppSec)} in the app`} />
        <Stat label="Avg cost per user" value={usd(o.avgCostPerUserUsd)} />
        <Stat label="Avg cost per conversation" value={usd(o.avgCostPerConversationUsd)} />
        <Stat label="Avg conversation time" value={seconds(o.avgConversationSec)} />
        <Stat label="ASR per conversation" value={`${num(o.avgAsrSecondsPerConversation, 1)} s`} sub={`${usd(o.avgAsrCostPerConversationUsd)} of speech-to-text`} />
        <Stat
          label="TTS per conversation"
          value={`${num(o.avgTtsCharsPerConversation)} chars`}
          sub={`${num(o.avgTtsAudioSecPerConversation, 1)} s of audio, ${usd(o.avgTtsCostPerConversationUsd)}`}
        />
        <Stat label="LLM per user: app building" value={`${tokens(build.inputTokens + build.outputTokens)} tokens`} sub={`${tokens(build.inputTokens)} in, ${tokens(build.outputTokens)} out, ${usd(build.costUsd)}`} />
        <Stat label="LLM per user: ingestion" value={`${tokens(ingest.inputTokens + ingest.outputTokens)} tokens`} sub={`${tokens(ingest.inputTokens)} in, ${tokens(ingest.outputTokens)} out, ${usd(ingest.costUsd)}`} />
        <Stat label="App time per user per day" value={seconds(o.avgAppSecPerUserDay)} sub="On the days they used the app" />
      </div>

      <Card>
        <CardTitle hint="Hover a segment for its amount">Where the money went</CardTitle>
        {o.totalCostUsd > 0 ? <BreakdownChart breakdown={o.breakdown} total={o.totalCostUsd} /> : <Empty>Nothing was billed in this period.</Empty>}
      </Card>
    </>
  );
}

function UsersTable({ rows, period }: { rows: UserCostRow[]; period: Period }) {
  if (rows.length === 0) return <Empty>No user activity in this period.</Empty>;
  const max = Math.max(...rows.map((r) => r.costUsd));
  return (
    <TableScroll minWidth={1280}>
      <thead>
        <tr className="border-b border-line">
          <th className={th}>User</th>
          <th className={cx(th, "text-right")}>Conversations</th>
          <th className={cx(th, "text-right")}>Talking</th>
          <th className={cx(th, "text-right")}>In the app</th>
          <th className={cx(th, "text-right")}>Active days</th>
          <th className={cx(th, "text-right")}>ASR</th>
          <th className={cx(th, "text-right")}>TTS</th>
          <th className={cx(th, "text-right")}>LLM build / ingest</th>
          <th className={cx(th, "text-right")} title="Average (p95) time of one ingestion request">Ingestion time</th>
          <th className={cx(th, "text-right")} title="Average (p95) time of one app build">Build time</th>
          <th className={cx(th, "text-right")}>Cost</th>
          <th className={cx(th, "w-48")}>Breakdown</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((u) => (
          <tr key={u.userId} className="relative border-b border-line last:border-0 hover:bg-surface">
            <td className={cx(td, "max-w-56 truncate")}>
              <Link href={`${href(period, { user: u.userId })}#conversations`} className="after:absolute after:inset-0 hover:underline" title="Show this user's conversations">
                {u.name || u.email || u.userId}
              </Link>
              {u.name && u.email && <span className="block text-xs text-ink-3">{u.email}</span>}
            </td>
            <td className={cx(td, "text-right")}>{num(u.conversations)}</td>
            <td className={cx(td, "text-right")}>{seconds(u.conversationSec)}</td>
            <td className={cx(td, "text-right")}>{seconds(u.appSec)}</td>
            <td className={cx(td, "text-right")}>{num(u.activeDays)}</td>
            <td className={cx(td, "text-right")}>{num(u.asrSecondsSent, 1)} s</td>
            <td className={cx(td, "text-right")}>{num(u.ttsChars)} chars</td>
            <td className={cx(td, "text-right")}>
              {tokens(u.llm.build.inputTokens + u.llm.build.outputTokens)} <span className="text-ink-3">/</span> {tokens(u.llm.ingest.inputTokens + u.llm.ingest.outputTokens)}
              <span className="block text-xs text-ink-3">
                {usd(u.llm.build.costUsd)} / {usd(u.llm.ingest.costUsd)}
              </span>
            </td>
            <td className={cx(td, "text-right whitespace-nowrap")}>
              {avgP95(u.latency.ingest)}
              {u.latency.ingest.count > 0 && <span className="block text-xs text-ink-3">{num(u.latency.ingest.count)} requests</span>}
            </td>
            <td className={cx(td, "text-right whitespace-nowrap")}>
              {avgP95(u.latency.build)}
              {u.latency.build.count > 0 && <span className="block text-xs text-ink-3">{num(u.latency.build.count)} builds</span>}
            </td>
            <td className={cx(td, "text-right text-ink")}>{usd(u.costUsd)}</td>
            <td className={cx(td, "relative z-10 align-middle")}>
              <BreakdownSpark breakdown={u.breakdown} total={u.costUsd} max={max} />
            </td>
          </tr>
        ))}
      </tbody>
    </TableScroll>
  );
}

function ConversationRows({ rows, period, userId, before }: { rows: ConversationSummary[]; period: Period; userId?: string; before: Date | null }) {
  const next = rows.length === PAGE ? rows[rows.length - 1].startedAt : null;
  return (
    <>
      {rows.length === 0 ? (
        <Empty>{before ? "No older conversations in this period." : "No conversations in this period."}</Empty>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((c) => (
            <li key={c.id} className="relative -mx-3 rounded-[var(--radius-sm)] px-3 py-3 hover:bg-surface">
              <Link href={`/admin/costs/conversations/${encodeURIComponent(c.id)}`} className="text-sm text-ink after:absolute after:inset-0 hover:underline">
                {conversationSentence(c)}
              </Link>
              <div className="mt-1 text-xs text-ink-3 tabular-nums">
                <BreakdownInline breakdown={c.breakdown} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {(before || next) && (
        <div className="mt-4 flex justify-between gap-3 text-sm">
          {before ? (
            <Link href={`${href(period, { user: userId })}#conversations`} className="text-ink-2 hover:text-ink">
              ← Newest
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link href={`${href(period, { user: userId, before: new Date(next).toISOString() })}#conversations`} className="text-ink-2 hover:text-ink">
              Older →
            </Link>
          )}
        </div>
      )}
    </>
  );
}
