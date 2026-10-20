"use client";

/**
 * When the record button could not tell where an entry goes (the capture came back needs_confirmation), this bottom
 * sheet (Vaul, like the Notifications drawer) settles it. It opens by itself, so it opens without the microphone, on the one-tap
 * picker (HeldConfirm): "Which app is this for?" over the apps it could go to, a tap saves it there. The small
 * microphone beside the heading opens a voice session on that capture from the tap: the agent asks "Expenses or
 * Workouts?" and keeps listening, so the person just answers. The heading (the question, then in grey what was heard)
 * and the actions stay put while the middle scrolls (the sheet is at most 85dvh). With the voice session open the sheet
 * shows, live:
 *
 *  - where it would go: the decision model's distribution over the candidate apps (the Notifications "Which app" bar),
 *    redrawn on every reply; a tap on an app in its legend picks it;
 *  - the entry as it would be saved, one line per column (EntryFields), a tap on a value edits it;
 *  - at the foot, the live microphone and what was last said, with Save.
 *
 * As soon as the agent is confident (a clear reply, or a tap on Save) it files the entry and confirms the capture; the
 * sheet closes and the dock's card flies into its app like any other capture. Swiped away, nothing changes: the entry
 * stays waiting in Notifications. Swiped away or settled, the voice session (and with it the microphone) closes; if it cannot
 * start (LiveKit not configured or unreachable) the sheet stays on the picker and says why.
 */
import { useEffect, useRef, useState } from "react";
import { Drawer } from "vaul";
import { HugeiconsIcon } from "@hugeicons/react";
import { Mic01Icon, MicOff01Icon } from "@hugeicons/core-free-icons";
import type { CaptureResponse } from "@/components/CaptureResult";
import { EntryFields } from "@/components/EntryFields";
import { HeldConfirm, HeldHeading } from "@/components/HeldConfirm";
import { Distribution, tableChoices } from "@/components/Distribution";
import { Button, cx } from "@/components/ui";
import { heldMissing } from "@/lib/held-reason";
import { useVoiceRoom } from "@/components/voice/useVoiceRoom";
import type { CaptureCard } from "@/lib/audio/capture-queue";
import { heldTurnId, reviseData, type IngestEvent } from "../../agent/contracts";
import { createEditPatch } from "@storelah/shared/voice/edit-patch";
import { skipLocate } from "@/lib/audio/device-location";
import type { TableOption } from "@storelah/shared/capture/distribution";
import { HELD_AGENT_STATE_LABEL, lastSaid, shownAgentState } from "@storelah/shared/voice/session";
import {
  changedValues,
  eventOptions,
  eventPlace,
  pickedPlace,
  settleEvent,
  settledBy,
  settleFromCapture,
  unsentEdits,
  type SettlePlace,
} from "@storelah/shared/voice/held-settle";

/** Edits are sent to the agent this long after the last keystroke. */
const SEND_EDITS_MS = 500;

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

function Settle({ captureId, kind, heard: heardNow, result, onSettled }: { captureId: string; kind: CaptureCard["kind"]; heard: string; result: CaptureResponse; onSettled: () => void }) {
  // The card's words, else the transcript the server kept (a card can reach here before it has the words).
  const heard = heardNow || result.capture.transcript;
  const title = (result.collection && heldMissing(result.capture, result.collection.fields)?.question) || "Which app is this for?";
  const { audioRef, ...v } = useVoiceRoom();
  const turnId = heldTurnId(captureId);
  const [initial] = useState(() => settleFromCapture(result));
  const [options, setOptions] = useState(initial.options);
  /** A table tapped, shown at once until the agent's answer for it arrives. */
  const [picked, setPicked] = useState<SettlePlace | null>(null);
  /** Values typed here and not yet echoed back by the agent: they show over its copy of the entry. */
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Unsent edits, per picked table (a pick starts a new generation: a failed send of the old table never comes back).
  const [patch] = useState(createEditPatch);
  /** Tables (by id) whose place the person set, changed or cleared in this drawer. */
  const placeTouched = useRef(new Set<string>());
  const sendTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ onSettled, revise: v.revise });
  useEffect(() => {
    latest.current = { onSettled, revise: v.revise };
  });

  // The agent's word on this entry (one event per turn id; each replaces the last).
  const event = settleEvent(v.events, captureId);
  const settled = settledBy(event);
  const settledIn = settled ? (event?.collection_id ?? null) : null;
  useEffect(() => {
    if (!settled) return;
    // Saved by voice or by Save into a table whose place the person touched here: the browser's position is never
    // attached (the agent marks the capture placeSet too).
    if (settledIn && placeTouched.current.has(settledIn)) skipLocate(captureId);
    latest.current.onSettled();
  }, [settled, settledIn, captureId]);

  // A new word from the agent: its ranking replaces the last one (a reply with no table vote keeps it), and a tap is
  // answered once it names a table.
  const [seen, setSeen] = useState<IngestEvent | null>(null);
  if (event !== seen) {
    setSeen(event);
    const ranked = eventOptions(event);
    if (ranked) setOptions(ranked);
    if (event?.collection_id) setPicked(null);
  }
  const named = eventPlace(event);
  const place = picked ?? named ?? initial.place;
  const draft = { ...(named ? event!.fields : initial.data), ...edits };

  useEffect(() => () => void (sendTimer.current && clearTimeout(sendTimer.current)), []);

  const ready = v.phase === "connected" && !!v.agent;

  function pick(o: TableOption) {
    if (!ready || o.collectionId === place?.collectionId) return;
    // At once on screen; the agent answers with the entry rebuilt for that table and its columns.
    setPicked(pickedPlace(result, o));
    // Values belong to a table: unsent edits for the old one are dropped.
    if (sendTimer.current) clearTimeout(sendTimer.current);
    patch.clear();
    setEdits({});
    setProblem(null);
    v.revise({ turn_id: turnId, collection_id: o.collectionId }).catch((e: Error) => setProblem(e.message));
  }

  function flushEdits(): Promise<void> {
    if (sendTimer.current) clearTimeout(sendTimer.current);
    sendTimer.current = null;
    const batch = patch.take();
    const { data } = batch;
    if (!Object.keys(data).length) return Promise.resolve();
    return patch.track(latest.current.revise({ turn_id: turnId, data: reviseData(data) })).then(
      // Echoed back in the agent's event now: drop what was sent unless it was typed over meanwhile.
      () => setEdits((cur) => unsentEdits(cur, data)),
      (e: unknown) => {
        // Refused or not sent: the edits stay pending (typed-over values win), so Save does not drop them; unless
        // another table was picked meanwhile, whose entry they do not belong to.
        patch.restore(batch);
        throw e;
      },
    );
  }

  function edit(next: Record<string, unknown>) {
    const changed = changedValues(next, draft);
    // A place set, changed or cleared here is the person's, in the table it was set in: decided at Save (placeTouched).
    if (place && Object.keys(changed).some((k) => place.columns.some((c) => c.key === k && c.type === "location"))) placeTouched.current.add(place.collectionId);
    patch.add(changed);
    setEdits((cur) => ({ ...cur, ...changed }));
    if (sendTimer.current) clearTimeout(sendTimer.current);
    sendTimer.current = setTimeout(() => void flushEdits().catch((e: Error) => setProblem(e.message)), SEND_EDITS_MS);
  }

  async function save() {
    setSaving(true);
    setProblem(null);
    try {
      // A send still on its way settles first: if it fails, its edits are pending again and go with this flush.
      await patch.idle();
      await flushEdits();
      // Saved to a table whose place the person touched: the browser's position is never attached (the agent marks it).
      if (place && placeTouched.current.has(place.collectionId)) skipLocate(captureId);
      await v.confirm(turnId);
    } catch (e) {
      setProblem((e as Error).message);
      setSaving(false);
    }
  }

  // No voice session (the default; the microphone stays closed): the one-tap picker, which saves over HTTP. The
  // microphone opens the session from the tap, and the agent joins already asking about this entry; the hook closes it
  // when the sheet unmounts.
  if (v.phase === "idle") {
    return (
      <HeldConfirm
        sheet
        result={result}
        heard={heard}
        kind={kind}
        title={Drawer.Title}
        onChange={(r) => r.capture.status !== "needs_confirmation" && onSettled()}
        aside={
          <button
            type="button"
            onClick={() => void v.connect({ captureId })}
            aria-label="Tap to talk"
            title="Tap to talk"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line text-ink-2 transition hover:text-ink active:scale-[0.95]"
          >
            <HugeiconsIcon icon={Mic01Icon} size={18} strokeWidth={1.8} />
          </button>
        }
        notice={v.error && <p className="mt-2 text-xs text-ink-3">Voice is unavailable ({v.error}). Pick the app instead.</p>}
      />
    );
  }

  const choices = tableChoices(options);
  const state = shownAgentState(v.agent?.state ?? null, v.speech.speaking);
  const said = lastSaid(v.lines);

  return (
    <>
      <div ref={audioRef} hidden />
      {/* Laid out like the picker: the heading, then the distribution and the entry (scrolling), then the controls. */}
      <HeldHeading sheet title={Drawer.Title} text={title} heard={heard} kind={kind} />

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
            <p className="text-xs text-ink-3">{ready ? (state ? HELD_AGENT_STATE_LABEL[state] : "Listening") : "Connecting…"}</p>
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
