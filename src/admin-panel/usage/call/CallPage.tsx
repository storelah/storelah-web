import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Card, CardTitle, Chip } from "@/components/ui";
import { requireAdminPage } from "@/lib/access";
import { formatDateTime } from "@/lib/format";
import { requestCalls, usageCall } from "@/lib/usage/report";
import { CallsTable, userLabel } from "../CallsTable";
import { cost, duration, FLOW_LABEL, tokens } from "../usage-format";
import { PayloadView } from "./PayloadView";

function Field({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className={mono ? "truncate font-mono text-xs text-ink" : "text-sm text-ink"}>{children}</dd>
    </div>
  );
}

/**
 * Admin > Usage > one call from the debug log: who and what it was for, the other calls of the same request the log
 * kept (a sampled request keeps all of them; an error alone may be the only one), and its payload in readable sections.
 * A call the log never kept, or has purged (USAGE_CALL_LOG_DAYS), is a 404.
 */
export async function CallPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const call = await usageCall(id);
  if (!call) notFound();
  const siblings = await requestCalls(call.requestId);
  const requestCost = siblings.reduce((s, r) => s + r.inputCost + r.outputCost, 0);
  const requestTokens = siblings.reduce((s, r) => s + r.inputTokens + r.outputTokens, 0);

  return (
    <div className="space-y-6">
      <Link href="/admin/usage" className="text-sm text-ink-2 hover:text-ink">
        ← Usage
      </Link>

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-normal tracking-tight text-ink">
            {FLOW_LABEL[call.flow]} <span className="text-ink-3">·</span> <span className="font-mono text-base">{call.step}</span>
          </h2>
          {call.status === "ok" ? <Chip tone="ok">ok</Chip> : <Chip tone="bad">error</Chip>}
        </div>
        {call.error && <p className="mb-4 rounded-[var(--radius-sm)] bg-bad/10 p-3 font-mono text-xs break-words whitespace-pre-wrap text-bad">{call.error}</p>}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          <Field label="When">{formatDateTime(call.at)}</Field>
          <Field label="User">{userLabel(call)}</Field>
          <Field label="Model" mono>
            {call.model}
          </Field>
          <Field label="Provider">{call.provider ?? "–"}</Field>
          <Field label="Tokens in / out">
            {tokens(call.inputTokens)} / {tokens(call.outputTokens)}
          </Field>
          <Field label="Cost (in + out)">
            {cost(call.inputCost + call.outputCost, call.currency)}{" "}
            <span className="text-xs text-ink-3">
              ({cost(call.inputCost, call.currency)} + {cost(call.outputCost, call.currency)})
            </span>
          </Field>
          <Field label="Time taken">{duration(call.durationMs)}</Field>
          <Field label="Call id" mono>
            #{call.id}
          </Field>
          <Field label="Request" mono>
            {call.requestId}
          </Field>
          <Field label="Tenant" mono>
            {call.tenantId ?? "–"}
          </Field>
        </dl>
      </Card>

      <Card>
        <CardTitle hint={`${siblings.length} logged call${siblings.length === 1 ? "" : "s"}, ${tokens(requestTokens)} tokens`}>
          This request (logged calls): {cost(requestCost, call.currency)}
        </CardTitle>
        <CallsTable rows={siblings} current={call.id} showUser={false} />
      </Card>

      <PayloadView payload={call.payload} />
    </div>
  );
}
