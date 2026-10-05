/**
 * A logged call's payload, drawn as labelled sections instead of one JSON dump: the system prompt, the prompt, the
 * conversation, the response, the tool calls, and for Jev or speech-to-text their own fields. Long text folds
 * (a <details>, so no client code), JSON is pretty-printed, and every section has a copy button.
 */
import type { ReactNode } from "react";
import { Card, CardTitle, Chip } from "@/components/ui";
import { CopyButton } from "./CopyButton";

type Payload = Record<string, unknown>;

/** Text longer than this starts folded. */
const FOLD_AT = 1_200;

/** The sections in reading order; keys not listed here are shown under "Other fields". */
const TEXT_SECTIONS: [key: string, label: string][] = [
  ["system", "System"],
  ["prompt", "Prompt (last user message)"],
  ["state", "State (what Jev was given)"],
  ["response", "Response"],
];
const SCALARS: [key: string, label: string][] = [
  ["messageCount", "Messages"],
  ["temperature", "Temperature"],
  ["responseFormat", "Response format"],
  ["finishReason", "Finish reason"],
  ["servedBy", "Served by"],
];
const KNOWN = new Set([...TEXT_SECTIONS.map(([k]) => k), ...SCALARS.map(([k]) => k), "messages", "toolCalls", "tools", "questions", "answers", "audio", "usage"]);

/** A reply that is JSON (most are: JSON mode) reads better indented. */
function pretty(text: string): { text: string; json: boolean } {
  const trimmed = text.trim();
  if (/^[[{]/.test(trimmed)) {
    try {
      return { text: JSON.stringify(JSON.parse(trimmed), null, 2), json: true };
    } catch {
      // A clipped reply is no longer valid JSON; shown as it is.
    }
  }
  return { text, json: false };
}

function Section({ label, copy, children, meta }: { label: string; copy: string; children: ReactNode; meta?: ReactNode }) {
  return (
    <section className="border-t border-line pt-4 first:border-0 first:pt-0">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h4 className="flex items-center gap-2 text-sm font-medium text-ink">
          {label}
          {meta}
        </h4>
        <CopyButton text={copy} />
      </div>
      {children}
    </section>
  );
}

function Code({ text }: { text: string }) {
  return <pre className="max-h-[32rem] overflow-auto rounded-[var(--radius-sm)] bg-surface p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words text-ink">{text}</pre>;
}

function TextBlock({ label, value }: { label: string; value: string }) {
  const { text, json } = pretty(value);
  const meta = (
    <>
      <span className="text-xs font-normal text-ink-3">{value.length.toLocaleString("en-US")} chars</span>
      {json && <Chip>JSON</Chip>}
      {value.includes("chars cut]") && <Chip tone="warn">trimmed</Chip>}
    </>
  );
  return (
    <Section label={label} copy={text} meta={meta}>
      {text.length > FOLD_AT ? (
        // Folded: the first lines show, and the whole text opens below them. The preview hides once it is open.
        <div className="group/fold space-y-2">
          <div className="group-has-[[open]]/fold:hidden">
            <Code text={`${text.slice(0, 600)}\n…`} />
          </div>
          <details className="group">
            <summary className="cursor-pointer text-xs text-ink-2 select-none hover:text-ink">
              <span className="group-open:hidden">Show all ({text.split("\n").length} lines)</span>
              <span className="hidden group-open:inline">Hide</span>
            </summary>
            <div className="mt-2">
              <Code text={text} />
            </div>
          </details>
        </div>
      ) : (
        <Code text={text} />
      )}
    </Section>
  );
}

function JsonBlock({ label, value }: { label: string; value: unknown }) {
  const text = JSON.stringify(value, null, 2);
  return (
    <Section label={label} copy={text}>
      <Code text={text} />
    </Section>
  );
}

export function PayloadView({ payload }: { payload: Payload | null }) {
  if (!payload || Object.keys(payload).length === 0) {
    return (
      <Card>
        <CardTitle>Payload</CardTitle>
        <p className="text-sm text-ink-3">Nothing was recorded for this call.</p>
      </Card>
    );
  }
  const str = (k: string) => (typeof payload[k] === "string" ? (payload[k] as string) : null);
  const scalars = SCALARS.filter(([k]) => payload[k] !== undefined && payload[k] !== null);
  const messages = Array.isArray(payload.messages) ? (payload.messages as { role?: string; text?: string }[]) : [];
  const toolCalls = Array.isArray(payload.toolCalls) ? (payload.toolCalls as { name?: string; input?: string }[]) : [];
  const tools = Array.isArray(payload.tools) ? (payload.tools as string[]) : [];
  const rest = Object.fromEntries(Object.entries(payload).filter(([k]) => !KNOWN.has(k)));
  const raw = JSON.stringify(payload, null, 2);

  return (
    <Card>
      <CardTitle hint="Trimmed when logged: long texts keep their start and end">Payload</CardTitle>
      <div className="space-y-5">
        {(scalars.length > 0 || tools.length > 0) && (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            {scalars.map(([k, label]) => (
              <div key={k} className="min-w-0">
                <dt className="text-xs text-ink-3">{label}</dt>
                <dd className="truncate font-mono text-xs text-ink">{String(payload[k])}</dd>
              </div>
            ))}
            {tools.length > 0 && (
              <div className="col-span-full min-w-0">
                <dt className="text-xs text-ink-3">Tools offered</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {tools.map((t) => (
                    <Chip key={t} className="font-mono">
                      {t}
                    </Chip>
                  ))}
                </dd>
              </div>
            )}
          </dl>
        )}

        {TEXT_SECTIONS.slice(0, 3).map(([k, label]) => (str(k) ? <TextBlock key={k} label={label} value={str(k)!} /> : null))}

        {messages.length > 0 && (
          <Section label={`Conversation (last ${messages.length} turns, in brief)`} copy={JSON.stringify(messages, null, 2)}>
            <ol className="space-y-2">
              {messages.map((m, i) => (
                <li key={i} className="flex gap-3 text-xs">
                  <Chip tone={m.role === "assistant" ? "ink" : "neutral"} className="h-6 shrink-0 font-mono">
                    {m.role ?? "?"}
                  </Chip>
                  <span className="min-w-0 font-mono break-words whitespace-pre-wrap text-ink-2">{m.text}</span>
                </li>
              ))}
            </ol>
          </Section>
        )}

        {payload.questions !== undefined && <JsonBlock label="Questions" value={payload.questions} />}
        {payload.audio !== undefined && <JsonBlock label="Audio (never stored, only its size)" value={payload.audio} />}

        {str("response") && <TextBlock label="Response" value={str("response")!} />}

        {toolCalls.length > 0 && (
          <Section label="Tool calls" copy={JSON.stringify(toolCalls, null, 2)}>
            <div className="space-y-3">
              {toolCalls.map((c, i) => (
                <div key={i}>
                  <Chip tone="ink" className="font-mono">
                    {c.name ?? "tool"}
                  </Chip>
                  {c.input && (
                    <div className="mt-2">
                      <Code text={pretty(c.input).text} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Section>
        )}

        {payload.answers !== undefined && <JsonBlock label="Answers" value={payload.answers} />}
        {payload.usage !== undefined && <JsonBlock label="Provider usage" value={payload.usage} />}
        {Object.keys(rest).length > 0 && <JsonBlock label="Other fields" value={rest} />}

        <details className="border-t border-line pt-4">
          <summary className="cursor-pointer text-sm text-ink-2 select-none hover:text-ink">Raw payload (JSON, {raw.length.toLocaleString("en-US")} chars)</summary>
          <div className="mt-3 space-y-2">
            <div className="flex justify-end">
              <CopyButton text={raw} label="Copy JSON" />
            </div>
            <Code text={raw} />
          </div>
        </details>
      </div>
    </Card>
  );
}
