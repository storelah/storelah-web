"use client";

/**
 * The /voice page body: start a live session with the ingest agent, talk (or type), and watch each entry land with
 * its table and how sure the agent was. Visitors are asked to sign in first (useGate); a simulated account is
 * read-only, so the session cannot start.
 */
import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, Mic01Icon, MicOff01Icon, SentIcon } from "@hugeicons/core-free-icons";
import { useGate } from "@/components/auth/AccessGate";
import { Button, Chip, NothingYet, cx } from "@/components/ui";
import { BrowserVoicePanel } from "./BrowserVoicePanel";
import { IngestEventCard, type TableOption } from "./IngestEventCard";
import { useVoiceRoom, type AgentState } from "./useVoiceRoom";

const AGENT_STATE: Record<AgentState, string> = {
  initializing: "Starting",
  idle: "Ready",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};

export function VoiceSession({ readOnly }: { readOnly: boolean }) {
  const gate = useGate();
  const { audioRef, ...v } = useVoiceRoom();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const connected = v.phase === "connected";
  const canAct = connected && v.agent != null && !readOnly;

  // Every table seen this session (chosen or weighed), to move an entry to.
  const tables = new Map<string, string>();
  for (const e of v.events) {
    if (e.table_key && e.table) tables.set(e.table_key, e.table);
    for (const a of e.alternatives ?? []) tables.set(a.table_key, a.table);
  }
  const tableOptions: TableOption[] = [...tables].map(([key, label]) => ({ key, label }));

  /** Runs an agent action; its error lands in the banner instead of being thrown. */
  const act = (fn: () => Promise<void>) => async () => {
    try {
      await fn();
    } catch (e) {
      v.reportError(e);
    }
  };

  function start() {
    if (gate.locked) return gate.ask();
    void v.connect();
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const value = text.trim();
    if (!value || !canAct) return;
    setSending(true);
    await act(() => v.submitText(value))();
    setText("");
    setSending(false);
  }

  // In browser-voice mode the agent's own state leaves "speaking" as soon as its text is sent; the page knows better.
  const agentState: AgentState | null = v.speech.speaking ? "speaking" : (v.agent?.state ?? null);
  const status = !connected ? null : v.agent == null ? "Waiting for the agent" : agentState ? AGENT_STATE[agentState] : "Joined";

  return (
    <div className="space-y-6">
      <section aria-label="Session" className="surface space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-3">
          {connected ? (
            <Button variant="secondary" onClick={() => void v.disconnect()}>
              End session
            </Button>
          ) : (
            <Button onClick={start} disabled={readOnly || v.phase === "connecting"}>
              {v.phase === "connecting" ? "Connecting…" : "Start talking"}
            </Button>
          )}
          {connected && (
            <button
              type="button"
              onClick={() => void v.toggleMic()}
              aria-pressed={v.micOn}
              aria-label={v.micOn ? "Mute microphone" : "Unmute microphone"}
              title={v.micOn ? "Mute" : "Unmute"}
              className={cx(
                "flex h-11 w-11 items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-surface-2",
                v.micOn ? "bg-surface text-ink hover:bg-surface-2" : "bg-bad/10 text-bad",
              )}
            >
              <HugeiconsIcon icon={v.micOn ? Mic01Icon : MicOff01Icon} size={20} strokeWidth={1.9} />
            </button>
          )}
          {connected && v.micOn && <Level value={v.level} />}
          {status && (
            <Chip tone={agentState === "speaking" || agentState === "listening" ? "ok" : agentState === "thinking" ? "warn" : "neutral"} className="ml-auto" aria-live="polite">
              {status}
            </Chip>
          )}
        </div>

        {readOnly && <p className="text-sm text-ink-3">Read-only while simulating an account: a voice session would write to this workspace.</p>}
        {!connected && !readOnly && <p className="text-sm text-ink-2">Say an entry, like “forty ringgit petrol” or “ran 5 km this morning”. The agent files it and tells you where it went.</p>}

        {v.error && (
          <div role="alert" className="flex items-start gap-3 rounded-[var(--radius-md)] bg-bad/10 px-4 py-3 text-sm text-bad">
            <p className="min-w-0 flex-1">{v.error}</p>
            <button type="button" onClick={v.clearError} aria-label="Dismiss" className="shrink-0 rounded-full p-0.5 hover:bg-bad/10">
              <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
            </button>
          </div>
        )}

        {v.lines.length > 0 && (
          <ol aria-label="Transcript" aria-live="polite" className="max-h-56 space-y-1.5 overflow-y-auto rounded-[var(--radius-md)] bg-surface px-4 py-3 text-sm">
            {v.lines.map((l) => (
              <li key={l.id} className={cx(l.who === "you" ? "text-ink" : "text-ink-2", !l.final && "opacity-60")}>
                <strong className="mr-1.5 font-medium text-ink-3">{l.who === "you" ? "You" : "Agent"}</strong>
                {l.text}
              </li>
            ))}
          </ol>
        )}

        <form onSubmit={send} className="flex items-center gap-2">
          <label htmlFor="voice-text" className="sr-only">
            Type an entry
          </label>
          <input
            id="voice-text"
            className="input"
            placeholder={canAct ? "Or type an entry…" : "Start a session to type an entry"}
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={!canAct || sending}
            maxLength={2000}
            autoComplete="off"
          />
          <Button type="submit" variant="secondary" aria-label="Send" className="w-11 shrink-0 px-0" disabled={!canAct || sending || !text.trim()}>
            <HugeiconsIcon icon={SentIcon} size={18} strokeWidth={1.9} />
          </Button>
        </form>
        {connected && v.speech.active && (
          <BrowserVoicePanel
            voices={v.speech.voices}
            settings={v.speech.settings}
            samples={v.speech.samples}
            speaking={v.speech.speaking}
            onVoice={v.speech.setVoice}
            onEchoGuard={v.speech.setEchoGuard}
            onStop={v.speech.stop}
          />
        )}
        {/* The agent's voice: its audio track is attached here (none with AGENT_TTS=browser). */}
        <div ref={audioRef} hidden />
      </section>

      <section aria-labelledby="voice-entries" className="space-y-3">
        <h2 id="voice-entries" className="px-1 text-xs font-medium text-ink-3">
          This session
        </h2>
        {v.events.length === 0 ? (
          <NothingYet>Entries you say or type in this session appear here, with the table they went to.</NothingYet>
        ) : (
          <ul className="space-y-3">
            {v.events.map((e) => (
              <IngestEventCard
                key={`${e.turn_id}:${e.record_id ?? ""}`}
                event={e}
                tables={tableOptions}
                disabled={!canAct}
                onConfirm={(turnId) => act(() => v.confirm(turnId))()}
                onUndo={(recordId) => act(() => v.undo(recordId))()}
                onReassign={(recordId, table) => act(() => v.reassign(recordId, table))()}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Five bars that rise with the mic level, so the person sees they are being heard. */
function Level({ value }: { value: number }) {
  const v = Math.min(1, value * 4);
  return (
    <div role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={1} aria-valuenow={Number(v.toFixed(2))} className="flex h-6 items-center gap-1">
      {[0.2, 0.6, 1, 0.6, 0.2].map((w, i) => (
        <div key={i} className="w-1 rounded-full bg-ink transition-[height] duration-100" style={{ height: `${Math.max(4, Math.round(24 * Math.min(1, v * (0.5 + w))))}px` }} />
      ))}
    </div>
  );
}
