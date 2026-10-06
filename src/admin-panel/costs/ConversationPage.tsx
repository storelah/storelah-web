import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Card, CardTitle, Chip, Empty, cx } from "@/components/ui";
import { requireAdminPage } from "@/lib/access";
import { formatDateTime } from "@/lib/format";
import { conversationDetail, conversationSentence, type ConversationLine, type ConversationSummary } from "@/lib/usage/costs";
import { TableScroll, td, th } from "../usage/CallsTable";
import { tokens } from "../usage/usage-format";
import { BreakdownChart, ErrorPanel } from "./Breakdown";
import { ms, num, seconds, usd } from "./costs-format";
import { DistributionChart } from "./Latency";

type SampledCall = NonNullable<Awaited<ReturnType<typeof conversationDetail>>>["sampledCalls"][number];

const UNIT: Record<ConversationLine["unit"], string> = { tokens: "tokens", seconds: "s", chars: "chars" };

/**
 * What the conversation consumed, as each provider bills it (and, where it differs, what it saved): the quantities
 * behind the breakdown's amounts.
 */
function Consumed({ c }: { c: ConversationSummary }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Speech-to-text">
        {num(c.asrSecondsSent, 1)} s sent <span className="text-ink-3">of {num(c.asrSecondsHeard, 1)} s heard</span>
      </Field>
      <Field label="Text-to-speech">
        {num(c.ttsChars)} chars{" "}
        <span className="text-ink-3">
          + {num(c.ttsCachedChars)} cached, {num(c.ttsAudioSec, 1)} s of audio{c.ttsProvider ? `, ${c.ttsProvider}` : ""}
        </span>
      </Field>
      <Field label="LLM tokens">
        {tokens(c.llmInputTokens)} <span className="text-ink-3">in /</span> {tokens(c.llmOutputTokens)} <span className="text-ink-3">out</span>
      </Field>
      <Field label="Jev tokens">{tokens(c.jevInputTokens)}</Field>
    </dl>
  );
}

export async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage();
  const id = safeDecode((await params).id);
  if (!id || id.length > 200) notFound();

  let detail: Awaited<ReturnType<typeof conversationDetail>>;
  try {
    detail = await conversationDetail(id);
  } catch (error) {
    console.error("[admin/costs] conversation detail failed", error);
    return (
      <div className="space-y-6">
        <BackLink />
        <ErrorPanel what="this conversation" error={error} />
      </div>
    );
  }
  if (!detail) notFound();
  const { conversation: c, lines, sampledCalls } = detail;

  return (
    <div className="space-y-6">
      <BackLink />

      <Card>
        <p className="text-xl font-normal tracking-tight text-ink">{conversationSentence(c)}</p>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          <Field label="Started">{formatDateTime(c.startedAt)}</Field>
          <Field label="Ended">{c.endedAt ? formatDateTime(c.endedAt) : "Still open"}</Field>
          <Field label="Length">{seconds(c.durationSec)}</Field>
          <Field label="Turns">{num(c.turns)}</Field>
          <Field label="Avg turn latency">
            {ms(c.turnLatency.avgMs)}
            {c.turnLatency.timedTurns > 0 && <span className="text-ink-3"> over {num(c.turnLatency.timedTurns)} turns</span>}
          </Field>
          <Field label="p95 turn latency">
            {ms(c.turnLatency.p95Ms)} <span className="text-ink-3">p50 {ms(c.turnLatency.p50Ms)}</span>
          </Field>
          <Field label="User">
            {c.userId ? (
              <Link href={`/admin/users/${c.userId}`} className="hover:underline">
                {c.userName || c.userEmail || c.userId}
              </Link>
            ) : (
              <span className="text-ink-3">No user</span>
            )}
          </Field>
          <Field label="Conversation" mono>
            {c.id}
          </Field>
        </dl>
      </Card>

      <Card>
        <CardTitle hint="End of the user's turn → first audio of the reply">Turn latency distribution</CardTitle>
        {c.turnLatency.timedTurns > 0 ? (
          <>
            <p className="mb-4 text-sm text-ink">
              {num(c.turnLatency.timedTurns)} timed turn{c.turnLatency.timedTurns === 1 ? "" : "s"}{" "}
              <span className="text-xs text-ink-3 tabular-nums">
                p50 {ms(c.turnLatency.p50Ms)} · avg {ms(c.turnLatency.avgMs)} · p95 {ms(c.turnLatency.p95Ms)} · slowest {ms(c.turnLatency.maxMs)}
              </span>
            </p>
            <DistributionChart f={c.turnLatency} noun="turn" />
          </>
        ) : (
          <Empty>No turn of this conversation was timed (a reply that was never heard has no latency).</Empty>
        )}
      </Card>

      <Card>
        <CardTitle hint={`Total ${usd(c.costUsd)}`}>Where the money went</CardTitle>
        {c.costUsd > 0 ? <BreakdownChart breakdown={c.breakdown} total={c.costUsd} /> : <Empty>Nothing was billed for this conversation.</Empty>}
        <div className="mt-5 border-t border-line pt-4">
          <Consumed c={c} />
        </div>
      </Card>

      <Card>
        <CardTitle hint={`${num(lines.reduce((n, l) => n + l.calls, 0))} calls, ${usd(lines.reduce((n, l) => n + l.costUsd, 0))}`}>By step</CardTitle>
        {lines.length === 0 ? <Empty>No billed calls were logged for this conversation.</Empty> : <LineRows lines={lines} />}
      </Card>

      <Card>
        <CardTitle hint={`${sampledCalls.length} kept`}>Sampled calls</CardTitle>
        <p className="mb-3 text-xs text-ink-3">Only calls that failed and a sample of the rest keep their full row; the costs above count every call.</p>
        {sampledCalls.length === 0 ? <Empty>No calls from this conversation were kept.</Empty> : <SampledRows calls={sampledCalls} />}
      </Card>
    </div>
  );
}

function safeDecode(raw: string) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function BackLink() {
  return (
    <Link href="/admin/costs" className="text-sm text-ink-2 hover:text-ink">
      ← Costs
    </Link>
  );
}

function Field({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className={mono ? "truncate font-mono text-xs text-ink" : "text-sm text-ink"}>{children}</dd>
    </div>
  );
}

function Quantity({ line }: { line: ConversationLine }) {
  if (line.unit === "tokens") {
    return (
      <>
        {tokens(line.inputTokens)} <span className="text-ink-3">in /</span> {tokens(line.outputTokens)} <span className="text-ink-3">out tokens</span>
      </>
    );
  }
  return (
    <>
      {num(line.quantity, line.unit === "seconds" ? 1 : 0)} <span className="text-ink-3">{UNIT[line.unit]}</span>
    </>
  );
}

/** One row per step and model: how many calls, what they consumed and what they cost, most expensive first. */
function LineRows({ lines }: { lines: ConversationLine[] }) {
  const sorted = [...lines].sort((a, b) => b.costUsd - a.costUsd);
  const total = lines.reduce((n, l) => n + l.costUsd, 0);
  return (
    <TableScroll minWidth={640}>
      <thead>
        <tr className="border-b border-line">
          <th className={th}>Step</th>
          <th className={th}>Model</th>
          <th className={cx(th, "text-right")}>Calls</th>
          <th className={cx(th, "text-right")}>Quantity</th>
          <th className={cx(th, "text-right")}>Cost</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((l) => (
          <tr key={`${l.step}:${l.model}:${l.unit}`} className="border-b border-line">
            <td className={cx(td, "font-mono text-xs text-ink-2")}>{l.step}</td>
            <td className={cx(td, "font-mono text-xs")}>{l.model}</td>
            <td className={cx(td, "text-right")}>{num(l.calls)}</td>
            <td className={cx(td, "text-right")}>
              <Quantity line={l} />
            </td>
            <td className={cx(td, "text-right")}>{usd(l.costUsd)}</td>
          </tr>
        ))}
        <tr>
          <td className={cx(td, "font-medium text-ink")}>Total</td>
          <td className={td} colSpan={3} />
          <td className={cx(td, "text-right font-medium text-ink")}>{usd(total)}</td>
        </tr>
      </tbody>
    </TableScroll>
  );
}

/** The kept call rows, in the order the data layer returns them; each opens the call's payload view. */
function SampledRows({ calls }: { calls: SampledCall[] }) {
  return (
    <ul className="divide-y divide-line">
      {calls.map((r) => (
        <li key={r.id} className="relative -mx-3 flex items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2 text-sm hover:bg-surface">
          <Link href={`/admin/usage/${r.id}`} className="shrink-0 text-ink after:absolute after:inset-0 hover:underline">
            {formatDateTime(r.at, false)}
          </Link>
          <span className="min-w-0 truncate font-mono text-xs text-ink-2">
            {r.step} · {r.model}
          </span>
          <span className="ml-auto shrink-0 tabular-nums">{usd(r.costUsd)}</span>
          {r.status === "ok" ? <Chip tone="ok">ok</Chip> : <Chip tone="bad">error</Chip>}
        </li>
      ))}
    </ul>
  );
}
