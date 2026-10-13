"use client";

/**
 * When the record button could not tell where an entry goes (the capture came back needs_confirmation), this bottom
 * sheet (Vaul, like the Logs drawer) settles it. It opens by itself, so it opens without the microphone: the Logs
 * confirm card (pick the table, Save or Discard, over HTTP). "Tap to talk" opens a voice session on that capture from
 * the tap: the agent asks "Expenses or Workouts?" and keeps listening, so the person just answers. Both views lead with
 * what to do ("Please confirm these details"), under it why the entry is held in one plain line (heldReason: "Not sure
 * which app this belongs to"), then in grey what was heard; the heading and the actions stay
 * put while the middle scrolls (the sheet is at most 85dvh). With the voice session open the sheet shows, live:
 *
 *  - where it would go: the decision model's distribution over the candidate apps (the Logs "Which app" bar),
 *    redrawn on every reply; a tap on an app in its legend picks it;
 *  - the entry as it would be saved, one line per column (EntryFields), a tap on a value edits it;
 *  - at the foot, the live microphone and what was last said, with Save.
 *
 * As soon as the agent is confident (a clear reply, or a tap on Save) it files the entry and confirms the capture; the
 * sheet closes and the dock's card flies into its app like any other capture. Swiped away, nothing changes: the entry
 * stays waiting in Logs. Swiped away or settled, the voice session (and with it the microphone) closes; if it cannot
 * start (LiveKit not configured or unreachable) the sheet stays on the confirm card and says why.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Drawer } from "vaul";
import { HugeiconsIcon } from "@hugeicons/react";
import { Mic01Icon, MicOff01Icon } from "@hugeicons/core-free-icons";
import { CaptureResult, type CaptureResponse } from "@/components/CaptureResult";
import { EntryFields } from "@/components/EntryFields";
import { Distribution, tableChoices } from "@/components/Distribution";
import { Button, cx } from "@/components/ui";
import { heldReason } from "@/lib/held-reason";
import { useVoiceRoom, type AgentState } from "@/components/voice/useVoiceRoom";
import type { CaptureCard } from "@/lib/audio/capture-queue";
import { heldTurnId, type IngestColumn, type IngestEvent } from "../../agent/contracts";

/** A table the entry could go to, with the decision model's probability for it. */
type Option = { collectionId: string; table: string; app: string; p: number };
/** The table the entry would be saved to now, and its columns. */
type Place = { collectionId: string; table: string; app: string; columns: IngestColumn[] };

/** Edits are sent to the agent this long after the last keystroke. */
const SEND_EDITS_MS = 500;

const AGENT_STATE: Record<AgentState, string> = {
  initializing: "Starting",
  idle: "Listening",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};

export function HeldCaptureDrawer({ card, onSettled, onClose }: { card: CaptureCard | null; onSettled: () => void; onClose: () => void }) {
  const open = !!card?.captureId && !!card.result;
  return (
    <Drawer.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Portal>
        {/* Above the record button (z-50). */}
        <Drawer.Overlay className="fixed inset-0 z-[80] bg-ink/25 backdrop-blur-[2px]" />
        <Drawer.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-[80] mx-auto flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-[var(--radius-xl)] border border-b-0 border-line bg-bg outline-none"
        >
          <Drawer.Handle className="mt-3 shrink-0 bg-surface-2!" />
          {/* Keyed, so each held capture gets its own voice session (if the person taps to talk), closed when the sheet unmounts it. */}
          {open && <Settle key={card.key} captureId={card.captureId!} kind={card.kind} heard={card.heard} result={card.result!} onSettled={onSettled} />}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

/** The held capture as the pipeline left it: its suggested tables, its own table, and the entry built for it. */
function fromCapture(result: CaptureResponse): { options: Option[]; place: Place | null; data: Record<string, unknown> } {
  const suggestions = (result.capture.decision as { suggestions?: { collectionId: string; label: string; appName: string; probability: number }[] } | null)?.suggestions ?? [];
  const c = result.collection;
  return {
    options: suggestions.map((s) => ({ collectionId: s.collectionId, table: s.label, app: s.appName, p: s.probability })),
    place: c ? { collectionId: c.id, table: c.label, app: c.appName, columns: c.fields } : null,
    data: result.capture.entries?.[0] ?? {},
  };
}

/**
 * The sheet's heading: what to do, under it why (`why`, ink-2), and under that, smaller and grey, what was heard (or
 * typed), so the transcript reads as the evidence rather than as a statement. `aside` sits on the heading's line (the
 * "Tap to talk" pill).
 */
function Heading({ kind, heard, why, aside, children }: { kind: CaptureCard["kind"]; heard: string; why: string; aside?: ReactNode; children?: ReactNode }) {
  return (
    <div className="shrink-0 px-5 pt-4 pb-4">
      <div className="flex items-center justify-between gap-3">
        <Drawer.Title className="text-base leading-snug font-medium tracking-tight text-ink">Please confirm these details</Drawer.Title>
        {aside}
      </div>
      <p className="mt-1 text-sm leading-snug text-ink-2">{why}</p>
      {heard && (
        <p className="mt-1 text-sm leading-snug text-ink-3">
          {kind === "text" ? "You typed" : "You said"} “{heard}”
        </p>
      )}
      {children}
    </div>
  );
}

function Settle({ captureId, kind, heard: heardNow, result, onSettled }: { captureId: string; kind: CaptureCard["kind"]; heard: string; result: CaptureResponse; onSettled: () => void }) {
  // The card's words, else the transcript the server kept (a card can reach here before it has the words).
  const heard = heardNow || result.capture.transcript;
  const why = heldReason(result.capture, result.collection?.fields).line;
  const { audioRef, ...v } = useVoiceRoom();
  const turnId = heldTurnId(captureId);
  const [initial] = useState(() => fromCapture(result));
  const [options, setOptions] = useState(initial.options);
  /** A table tapped, shown at once until the agent's answer for it arrives. */
  const [picked, setPicked] = useState<Place | null>(null);
  /** Values typed here and not yet echoed back by the agent: they show over its copy of the entry. */
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const patch = useRef<Record<string, unknown>>({});
  const sendTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ onSettled, revise: v.revise });
  useEffect(() => {
    latest.current = { onSettled, revise: v.revise };
  });

  // The agent's word on this entry (one event per turn id; each replaces the last).
  const event = v.events.find((e) => e.turn_id === turnId) ?? null;
  const settled = event?.status === "saved" || event?.status === "confirmed";
  useEffect(() => {
    if (settled) latest.current.onSettled();
  }, [settled]);

  // A new word from the agent: its ranking replaces the last one (a reply with no table vote keeps it), and a tap is
  // answered once it names a table.
  const [seen, setSeen] = useState<IngestEvent | null>(null);
  if (event !== seen) {
    setSeen(event);
    if (event?.alternatives.length) setOptions(event.alternatives.map((a) => ({ collectionId: a.collection_id, table: a.table, app: a.app, p: a.probability })));
    if (event?.collection_id) setPicked(null);
  }
  const named = event?.collection_id && event.table ? { collectionId: event.collection_id, table: event.table, app: event.app ?? "", columns: event.columns } : null;
  const place = picked ?? named ?? initial.place;
  const draft = { ...(named ? event!.fields : initial.data), ...edits };

  useEffect(() => () => void (sendTimer.current && clearTimeout(sendTimer.current)), []);

  const ready = v.phase === "connected" && !!v.agent;

  function pick(o: Option) {
    if (!ready || o.collectionId === place?.collectionId) return;
    // At once on screen; the agent answers with the entry rebuilt for that table and its columns.
    setPicked({ collectionId: o.collectionId, table: o.table, app: o.app, columns: result.suggestionFields?.[o.collectionId] ?? [] });
    // Values belong to a table: unsent edits for the old one are dropped.
    if (sendTimer.current) clearTimeout(sendTimer.current);
    patch.current = {};
    setEdits({});
    setProblem(null);
    v.revise({ turn_id: turnId, collection_id: o.collectionId }).catch((e: Error) => setProblem(e.message));
  }

  function flushEdits(): Promise<void> {
    if (sendTimer.current) clearTimeout(sendTimer.current);
    sendTimer.current = null;
    const data = patch.current;
    patch.current = {};
    if (!Object.keys(data).length) return Promise.resolve();
    return latest.current.revise({ turn_id: turnId, data: data as Record<string, string | number | boolean | null> }).then(() =>
      // Echoed back in the agent's event now: drop what was sent unless it was typed over meanwhile.
      setEdits((cur) => Object.fromEntries(Object.entries(cur).filter(([k, val]) => !(k in data) || data[k] !== val))),
    );
  }

  function edit(next: Record<string, unknown>) {
    const changed = Object.fromEntries(Object.entries(next).filter(([k, val]) => val !== draft[k]));
    Object.assign(patch.current, changed);
    setEdits((cur) => ({ ...cur, ...changed }));
    if (sendTimer.current) clearTimeout(sendTimer.current);
    sendTimer.current = setTimeout(() => void flushEdits().catch((e: Error) => setProblem(e.message)), SEND_EDITS_MS);
  }

  async function save() {
    setSaving(true);
    setProblem(null);
    try {
      await flushEdits();
      await v.confirm(turnId);
    } catch (e) {
      setProblem((e as Error).message);
      setSaving(false);
    }
  }

  // No voice session (the default; the microphone stays closed): the confirm card from Logs, which saves over HTTP.
  // "Tap to talk" opens the session from the tap, and the agent joins already asking about this entry; the hook closes
  // it when the sheet unmounts.
  if (v.phase === "idle") {
    return (
      <>
        <Heading
          kind={kind}
          heard={heard}
          why={why}
          aside={
            <button
              type="button"
              onClick={() => void v.connect({ captureId })}
              className="flex shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] border border-line px-3 py-1.5 text-sm text-ink-2 transition hover:text-ink active:scale-[0.97]"
            >
              <HugeiconsIcon icon={Mic01Icon} size={16} strokeWidth={1.8} />
              Tap to talk
            </button>
          }
        >
          {v.error && <p className="mt-2 text-xs text-ink-3">Voice is unavailable ({v.error}). Pick the table and save.</p>}
        </Heading>
        {/* Fills the rest of the sheet: the choices and fields scroll, Save / Discard stay at the foot. */}
        <CaptureResult result={result} embedded sheet reason={false} onChange={(r) => r.capture.status !== "needs_confirmation" && onSettled()} />
      </>
    );
  }

  const choices = tableChoices(options);
  const state: AgentState | null = v.speech.speaking ? "speaking" : (v.agent?.state ?? null);
  const lastAgent = [...v.lines].reverse().find((l) => l.who === "agent");
  const lastYou = [...v.lines].reverse().find((l) => l.who === "you");
  const said = lastYou && (!lastAgent || v.lines.indexOf(lastYou) > v.lines.indexOf(lastAgent)) ? lastYou : lastAgent;

  return (
    <>
      <div ref={audioRef} hidden />
      {/* Laid out like the confirm card: the heading, then the distribution and the entry (scrolling), then the controls. */}
      <Heading kind={kind} heard={heard} why={why} />

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pt-1 pb-4">
        <Distribution
          title="Which app should this go to?"
          probabilities={choices.probabilities}
          chosen={choices.label(place?.collectionId)}
          disabled={!ready || saving}
          onPick={(label) => {
            const o = options.find((x) => x.collectionId === choices.idOf(label));
            if (o) pick(o);
          }}
        />

        {place && place.columns.length > 0 && <EntryFields fields={place.columns} rows={[draft]} editable={ready && !saving} onChange={([row]) => edit(row)} />}
      </div>

      {/* The live conversation, in thumb reach: the microphone, what was last said, and Save. */}
      <div className="shrink-0 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void v.toggleMic()}
            disabled={!ready}
            aria-label={v.micOn ? "Mute" : "Unmute"}
            className={cx(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface transition hover:bg-surface-2 disabled:opacity-40",
              v.micOn ? "text-ink" : "text-ink-3",
            )}
          >
            <HugeiconsIcon icon={v.micOn ? Mic01Icon : MicOff01Icon} size={20} strokeWidth={1.8} />
          </button>
          <Level level={v.micOn ? v.level : 0} />
          <div className="min-w-0 flex-1" aria-live="polite">
            <p className="text-xs text-ink-3">{ready ? (state ? AGENT_STATE[state] : "Listening") : "Connecting…"}</p>
            <p className="truncate text-sm text-ink">{said ? (said.who === "you" ? `“${said.text}”` : said.text) : " "}</p>
          </div>
        </div>
        {v.audioBlocked && (
          <button type="button" onClick={() => void v.unblockAudio()} className="mt-3 w-full rounded-[var(--radius-pill)] border border-line px-4 py-2 text-sm text-ink-2 transition hover:text-ink">
            Tap to hear the reply
          </button>
        )}
        {problem && <p className="mt-2 text-xs text-bad">{problem}</p>}
        <Button className="mt-3 w-full" onClick={() => void save()} disabled={!ready || !place || saving}>
          {saving ? "Saving…" : place ? `Save to ${place.app || place.table}` : "Save"}
        </Button>
      </div>
    </>
  );
}

/** Five bars driven by the microphone level (0..1), the middle one tallest. */
function Level({ level }: { level: number }) {
  const shape = [0.45, 0.75, 1, 0.75, 0.45];
  const l = Math.min(1, level * 4);
  return (
    <span aria-hidden className="flex h-6 shrink-0 items-center gap-[3px]">
      {shape.map((s, i) => (
        <span key={i} className="w-[3px] rounded-full bg-ink-3 transition-[height] duration-100" style={{ height: `${Math.max(4, 24 * s * l)}px`, opacity: 0.35 + 0.65 * l }} />
      ))}
    </span>
  );
}
