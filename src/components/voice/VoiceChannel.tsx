"use client";

/**
 * The record button's voice channel: the conversation with the voice agent that answers a capture which was not purely
 * an entry (a question, a correction, a chat; src/lib/audio/handoff.ts). It is the /voice session (useVoiceRoom) as a
 * full-screen conversation over the same blurred veil the page shows while recording: the activity ring at the top, the
 * agent's CURRENT reply as blue bubbles (streaming), the person's last words as a light bubble, End in the corner, and
 * the record button stays the control. With AGENT_TTS=browser the page speaks the agent's lines (useVoiceRoom does it).
 *
 * Push-to-talk: the agent heard itself through the loudspeaker and kept interrupting itself, so the mic is muted except
 * while the person HOLDS the record button (`talkStart` / `talkEnd`, from the dock): holding stops the agent and opens
 * the mic (`voice.turn_start`), letting go closes it after a short tail and the agent answers (`voice.turn_end`).
 *
 *  - `warm()` runs on the record button's press: it primes the browser voice from the gesture and fetches a token
 *    ahead (tokens are cheap: the agent is only dispatched when someone joins), so connecting later is quick.
 *  - `send(submission)` opens the channel (connecting if needed) and, as soon as the agent is in the room, sends the
 *    capture with `ingest.submit_text` { text, capture_id, intent, already_saved }; the agent acknowledges, then
 *    answers. An open channel is reused: the new capture is simply sent.
 *  - `say(text)`: a typed follow-up while it is open.
 *  - Nobody speaking either way for VOICE_IDLE_MS ends it, to save credits; it then shows "Ended" briefly.
 *
 * `onActivity` reports what the agent is doing for the record button's activity ring (src/lib/audio/activity.ts
 * voiceActivity): the agent's `agent.activity` events, else its `lk.agent.state`, plus the page's own speech; and
 * `settled` once the agent has replied to everything sent and gone quiet. `onShown` says whether the conversation is on
 * screen, so the dock keeps its veil up and hides its own stack meanwhile.
 */
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, VolumeHighIcon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";
import { voiceActivity, type ActivityView } from "@/lib/audio/activity";
import { idleExpired, VOICE_IDLE_MS } from "@/lib/audio/handoff";
import type { Intent } from "@/lib/ingest/intent";
import type { VoiceTokenResponse } from "@/app/api/livekit/token/route";
import type { IngestEvent } from "../../../agent/contracts";
import { IngestEventCard } from "./IngestEventCard";
import { AGENT_STATE, fetchVoiceToken, useVoiceRoom, type AgentState, type TranscriptLine } from "./useVoiceRoom";

/** One capture handed to the agent. */
export type HandoffSubmission = { id: string; text: string; captureId?: string; intent?: Intent; alreadySaved: boolean };

export type VoiceChannelHandle = {
  /** From the record button's press: prime the browser voice and fetch a token ahead. */
  warm: () => void;
  /** Open the channel (or reuse it) and send this capture to the agent once it has joined. */
  send: (s: HandoffSubmission) => void;
  /** Open the channel and start connecting, before the capture can be sent (its final status is not known yet). */
  prepare: () => void;
  /** The conversation is open: the record button talks to the agent instead of recording a capture. */
  live: () => boolean;
  /** Push-to-talk: the record button was pressed / let go. */
  talkStart: () => void;
  talkEnd: () => void;
  /** A typed follow-up. */
  say: (text: string) => void;
};

/** A token fetched ahead is used within this long (they live 15 minutes). */
const TOKEN_FRESH_MS = 10 * 60_000;
/** How long "Ended" stays before the conversation goes. */
const ENDED_STAY_MS = 3_000;

type Status = "closed" | "open" | "ended";

/** What the channel tells the activity ring. `open`: the conversation is up and live; `settled`: replied and quiet. */
export type VoiceReport = ActivityView & { open: boolean; settled: boolean };
export const VOICE_CLOSED: VoiceReport = { open: false, settled: false, active: [], label: "" };

/**
 * Layout inputs from the record button's dock: `question` is what the person asked (the handed-off capture's words, the
 * first "you" bubble), `ring` the activity ring (owned by the dock, which knows the capture too), and `onShown` whether
 * the conversation is on screen.
 */
type ChannelLayout = { question?: string | null; ring?: ReactNode; onShown?: (shown: boolean) => void };

export function VoiceChannel({ ref, onActivity, question, ring, onShown }: { ref?: Ref<VoiceChannelHandle>; onActivity?: (report: VoiceReport) => void } & ChannelLayout) {
  const { audioRef, ...v } = useVoiceRoom();
  const [status, setStatus] = useState<Status>("closed");
  const [ended, setEnded] = useState<"idle" | "you" | "agent" | null>(null);
  const [queue, setQueue] = useState<HandoffSubmission[]>([]);
  const sent = useRef(new Set<string>());
  /** Transcript lines from an earlier session in this page, left out of this one. */
  const [earlier, setEarlier] = useState<ReadonlySet<string>>(() => new Set());
  const [earlierEvents, setEarlierEvents] = useState<ReadonlySet<string>>(() => new Set());
  /** The person's last line when this hold began: a "you" line other than it is what they are saying now. */
  const [holdFrom, setHoldFrom] = useState<string | null>(null);
  /** A hold while the agent was not in the room yet: said so in the hint. */
  const [early, setEarly] = useState(false);
  const token = useRef<{ promise: Promise<VoiceTokenResponse>; at: number } | null>(null);
  /** Submissions sent in this session, and how many of them the agent had started replying to (for `settled`). */
  const sentCount = useRef(0);
  const repliedCount = useRef(0);
  const lastReport = useRef("");
  const lastActivity = useRef(0);
  const statusRef = useRef<Status>("closed");
  const latest = useRef(v);
  useEffect(() => {
    latest.current = v;
    statusRef.current = status;
  });

  function takeToken(): Promise<VoiceTokenResponse> | null {
    const t = token.current;
    token.current = null;
    return t && Date.now() - t.at < TOKEN_FRESH_MS ? t.promise : null;
  }

  function end(reason: "idle" | "you" | "agent") {
    void latest.current.disconnect();
    sent.current.clear();
    setQueue([]);
    setEnded(reason);
    // Ended by the person: gone at once. Otherwise "Ended" shows for a moment, so it does not just vanish.
    setStatus(reason === "you" ? "closed" : "ended");
  }

  function open() {
    lastActivity.current = Date.now();
    setEnded(null);
    setStatus("open");
    const room = latest.current;
    if (room.phase !== "idle") return;
    room.clearError();
    setEarlier(new Set(room.lines.map((l) => l.id)));
    setEarlierEvents(new Set(room.events.map(eventKey)));
    void room.connect({ token: takeToken(), mic: false, ptt: true, purpose: "capture_reply" });
  }

  useImperativeHandle(ref, () => ({
    warm() {
      latest.current.prime();
      const t = token.current;
      if (t && Date.now() - t.at < TOKEN_FRESH_MS) return;
      // "capture_reply": the agent does not greet, its first words are the acknowledgement of the capture.
      const promise = fetchVoiceToken("capture_reply");
      // A failed prefetch is forgotten; connect fetches again and reports its own error.
      promise.catch(() => {
        if (token.current?.promise === promise) token.current = null;
      });
      token.current = { promise, at: Date.now() };
    },
    send(s) {
      setQueue((q) => (q.some((x) => x.id === s.id) ? q : [...q, s]));
      open();
    },
    prepare: open,
    live: () => statusRef.current === "open",
    talkStart() {
      const r = latest.current;
      lastActivity.current = Date.now();
      setHoldFrom(r.lines.filter((l) => l.who === "you").at(-1)?.id ?? null);
      if (r.phase !== "connected" || !r.agent) {
        setEarly(true);
        return;
      }
      setEarly(false);
      void r.holdStart();
    },
    talkEnd() {
      lastActivity.current = Date.now();
      setEarly(false);
      latest.current.holdEnd();
    },
    say(text) {
      lastActivity.current = Date.now();
      latest.current.submitText(text).catch((e: unknown) => latest.current.reportError(e));
    },
  }));

  const connected = v.phase === "connected";
  const agentId = v.agent?.identity ?? null;

  // The agent is in the room: send what is waiting, once each.
  useEffect(() => {
    if (!connected || !agentId) return;
    for (const s of queue) {
      if (sent.current.has(s.id)) continue;
      sent.current.add(s.id);
      sentCount.current += 1;
      lastActivity.current = Date.now();
      latest.current.submitText(s.text, { capture_id: s.captureId, intent: s.intent, already_saved: s.alreadySaved }).catch((e: unknown) => latest.current.reportError(e));
    }
  }, [connected, agentId, queue]);

  // Anything said either way is activity.
  const lastLine = v.lines.at(-1);
  const agentState: AgentState | null = v.speech.speaking ? "speaking" : (v.agent?.state ?? null);
  useEffect(() => {
    lastActivity.current = Date.now();
  }, [lastLine?.id, lastLine?.text, agentState]);

  // Quiet for too long: end it. Holding the button, thinking or speaking (the agent's or the browser's voice) is activity.
  useEffect(() => {
    if (status !== "open" || !connected) return;
    const timer = setInterval(() => {
      const r = latest.current;
      const busy = r.holding || r.speech.speaking || r.agent?.state === "thinking" || r.agent?.state === "speaking";
      if (busy) lastActivity.current = Date.now();
      else if (idleExpired(lastActivity.current, Date.now(), VOICE_IDLE_MS)) end("idle");
    }, 1_000);
    return () => clearInterval(timer);
  }, [status, connected]);

  // The room went away on its own (the agent left, the connection dropped): show it ended.
  const wasConnected = useRef(false);
  useEffect(() => {
    if (connected) wasConnected.current = true;
    else if (wasConnected.current) {
      wasConnected.current = false;
      if (statusRef.current === "open") {
        sent.current.clear();
        setQueue([]);
        setEnded("agent");
        setStatus("ended");
      }
    }
  }, [connected]);

  useEffect(() => {
    if (status !== "ended") return;
    const timer = setTimeout(() => setStatus("closed"), ENDED_STAY_MS);
    return () => clearTimeout(timer);
  }, [status]);

  const failed = status === "open" && v.phase === "idle" && v.error != null;

  // The activity ring: what the agent is doing now, and whether it has answered everything and gone quiet.
  const live = status === "open" && !failed;
  const view = voiceActivity({
    connecting: v.phase !== "connected",
    agentJoined: v.agent != null,
    agentState,
    event: v.activity,
    browserSpeaking: v.speech.speaking,
  });
  useEffect(() => {
    if (view.active.includes("replying")) repliedCount.current = sentCount.current;
    const waiting = queue.some((s) => !sent.current.has(s.id));
    const settled = live && !waiting && sentCount.current > 0 && repliedCount.current === sentCount.current && view.active.length === 0;
    const report: VoiceReport = live ? { open: true, settled, active: view.active, label: view.label } : VOICE_CLOSED;
    const key = JSON.stringify(report);
    if (key === lastReport.current) return;
    lastReport.current = key;
    onActivity?.(report);
  });
  const label =
    status === "ended"
      ? ended === "idle"
        ? "Ended after a quiet spell"
        : "Ended"
      : failed
        ? "Could not connect"
        : v.phase === "connecting"
          ? "Connecting…"
          : !v.agent
            ? "Waiting for the assistant"
            : agentState
              ? AGENT_STATE[agentState]
              : "Joined";
  const lines = v.lines.filter((l) => !earlier.has(l.id));
  // Entries the agent saved, changed, moved or undid in this session (a correction's result), newest first.
  const events = v.events.filter((e) => !earlierEvents.has(eventKey(e)));
  const tables = new Map<string, string>();
  for (const e of events) {
    if (e.table_key && e.table) tables.set(e.table_key, e.table);
    for (const a of e.alternatives ?? []) tables.set(a.table_key, a.table);
  }
  const canAct = status === "open" && connected && v.agent != null;
  const act = (fn: () => Promise<void>) => fn().catch((e: unknown) => v.reportError(e));

  const shown = status !== "closed";
  useEffect(() => {
    onShown?.(shown);
  }, [shown, onShown]);

  // Escape ends it (from anywhere on the page).
  useEffect(() => {
    if (status === "closed") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (statusRef.current === "open") end("you");
      else setStatus("closed");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [status]);

  const { you, replies } = currentExchange(lines, question ?? null, v.holding ? holdFrom : undefined);
  const lastYou = lines.findLastIndex((l) => l.who === "you");
  const repliedSince = lines.slice(lastYou + 1).some((l) => l.who === "agent");
  const retry = status === "open" ? (v.canRetrySend ? v.retrySend : v.canRetryTurn ? v.retryTurn : undefined) : undefined;

  return (
    <>
      {/* The agent's voice: its audio track is attached here (none with AGENT_TTS=browser). Always mounted. */}
      <div ref={audioRef} hidden />
      <AnimatePresence>
        {status !== "closed" && (
          <ConversationView
            key="conversation"
            status={status}
            label={label}
            connecting={v.phase === "connecting" || (connected && !v.agent)}
            ring={ring}
            you={you}
            replies={replies}
            holding={v.holding || early}
            early={early}
            level={v.level}
            thinking={live && !v.holding && !repliedSince && (view.active.includes("thinking") || view.active.includes("reading"))}
            error={status === "open" ? v.error : null}
            onRetry={retry}
            audioBlocked={v.audioBlocked && status === "open"}
            onStartAudio={() => void v.startAudio()}
            onEnd={() => end("you")}
            onClose={() => setStatus("closed")}
          >
            {events.length > 0 && (
              <ul aria-label="Entries" className="space-y-2">
                {events.map((e) => (
                  <IngestEventCard
                    key={eventKey(e)}
                    event={e}
                    tables={[...tables].map(([key, label]) => ({ key, label }))}
                    disabled={!canAct}
                    onConfirm={(turnId) => act(() => v.confirm(turnId))}
                    onUndo={(recordId) => act(() => v.undo(recordId))}
                    onReassign={(recordId, table) => act(() => v.reassign(recordId, table))}
                  />
                ))}
              </ul>
            )}
          </ConversationView>
        )}
      </AnimatePresence>
    </>
  );
}

const eventKey = (e: IngestEvent) => `${e.turn_id}:${e.record_id ?? ""}`;

/** The person's bubble: what they said (`live`: still being said or transcribed), or that they are being listened to. */
export type YouBubble = { text: string; live: boolean } | { listening: true } | null;

/**
 * Only the current exchange is shown: the person's last words and the agent's lines since (its current reply; an
 * acknowledgement and an answer are two lines). `holdFrom` (while the button is held): the person's last line when the
 * hold began, so their new words replace it, and "Listening" shows until the first of them arrives.
 */
export function currentExchange(lines: readonly TranscriptLine[], question: string | null, holdFrom?: string | null): { you: YouBubble; replies: TranscriptLine[] } {
  const lastYou = lines.findLastIndex((l) => l.who === "you");
  const yourLine = lastYou >= 0 ? lines[lastYou] : null;
  if (holdFrom !== undefined) {
    const fresh = yourLine && yourLine.id !== holdFrom ? yourLine : null;
    return { you: fresh ? { text: fresh.text, live: true } : { listening: true }, replies: fresh ? [] : lines.slice(lastYou + 1).filter((l) => l.who === "agent").slice(-2) };
  }
  const you: YouBubble = yourLine ? { text: yourLine.text, live: !yourLine.final } : question ? { text: question, live: false } : null;
  return { you, replies: lines.slice(lastYou + 1).filter((l) => l.who === "agent").slice(-2) };
}

export type ConversationViewProps = {
  status: "open" | "ended";
  /** The connection in words ("Connecting…", "Speaking", "Ended after a quiet spell"). */
  label: string;
  connecting: boolean;
  /** The activity ring (the dock's), at the top. */
  ring?: ReactNode;
  you: YouBubble;
  /** The agent's current reply, as it streams. */
  replies: TranscriptLine[];
  /** The record button is held: the person is talking. */
  holding: boolean;
  /** Held before the assistant joined: nothing is heard yet. */
  early?: boolean;
  level: number;
  /** The agent is working on an answer and has not started it. */
  thinking: boolean;
  error: string | null;
  /** The error is a send that can be tried again (the hand-off, or what was said). */
  onRetry?: () => void;
  audioBlocked?: boolean;
  onStartAudio?: () => void;
  onEnd: () => void;
  onClose: () => void;
  /** Entries the agent saved or changed (IngestEventCard list). */
  children?: ReactNode;
};

/**
 * The conversation, drawn from props only (the dock's dev demo renders it without a room). It sits over the dock's veil
 * (z-40) and under the record button (z-50), and keeps clear of the button: the bottom inset is the tab bar's height on
 * a phone and the floating button's from sm up. Only its controls take pointer events.
 */
export function ConversationView({ status, label, connecting, ring, you, replies, holding, early, level, thinking, error, onRetry, audioBlocked, onStartAudio, onEnd, onClose, children }: ConversationViewProps) {
  const reduce = useReducedMotion();
  const open = status === "open";
  const body = useRef<HTMLDivElement>(null);
  // Follow the reply as it streams in.
  const tail = replies.at(-1);
  useEffect(() => {
    const el = body.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [tail?.id, tail?.text, error]);
  const fade = reduce ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } } : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -8 } };
  const hint = !open
    ? "Hold the mic to record a new entry"
    : early
      ? "One moment, the assistant is still joining"
      : holding
        ? "Listening. Let go when you're done"
        : connecting
          ? "Connecting to the assistant…"
          : "Hold the mic to reply";

  return (
    <motion.section
      aria-label="Conversation with the assistant"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.15 } }}
      transition={{ duration: reduce ? 0.1 : 0.2 }}
      className={cx(
        "pointer-events-none fixed inset-0 z-45 flex flex-col sm:left-(--sidebar-w,0px)",
        "pt-[max(0.75rem,env(safe-area-inset-top))]",
        // Clear of the raised record button in the tab bar (phone) or the floating one (sm up), held size included.
        "pb-[calc(max(0.75rem,env(safe-area-inset-bottom))+5.25rem)] sm:pb-[calc(9.5rem+env(safe-area-inset-bottom))]",
      )}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 px-4 sm:px-6">
        <p className="flex min-w-0 items-center gap-2 text-sm text-ink-2" aria-live="polite">
          <StateDot open={open} connecting={connecting} error={error != null} />
          <span className="truncate">{connecting || !open ? label : "Assistant"}</span>
        </p>
        {open ? (
          <button
            type="button"
            onClick={onEnd}
            className="pointer-events-auto h-10 shrink-0 rounded-pill border border-line bg-bg px-4 text-sm font-medium text-ink shadow-[0_4px_12px_-8px_rgb(0_0_0/0.3)] transition hover:bg-surface focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-line-strong"
          >
            End
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="pointer-events-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-bg text-ink-2 transition hover:text-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-line-strong"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
          </button>
        )}
      </header>

      {ring && <div className="flex shrink-0 justify-center pt-1">{ring}</div>}

      <div ref={body} className="pointer-events-auto min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto flex min-h-full w-full max-w-xl flex-col justify-end gap-3 px-4 pb-3 pt-4 sm:px-6">
          {audioBlocked && (
            <button type="button" onClick={onStartAudio} className="flex items-center justify-center gap-2 self-center rounded-pill bg-ink px-4 py-2.5 text-sm font-medium text-bg">
              <HugeiconsIcon icon={VolumeHighIcon} size={16} strokeWidth={1.9} />
              Tap to hear the answer
            </button>
          )}

          <AnimatePresence initial={false} mode="popLayout">
            {you && (
              <motion.div key={"listening" in you ? "you-listening" : "you"} {...fade} className="flex justify-end">
                <div className="max-w-[85%] rounded-lg rounded-br-md bg-bg/90 px-4 py-2.5 text-[15px] leading-snug text-ink shadow-[0_6px_18px_-12px_rgb(0_0_0/0.35)] ring-1 ring-line">
                  <span className="sr-only">You: </span>
                  {"listening" in you ? (
                    <span className="flex items-center gap-2.5 text-ink-2">
                      <LevelBars value={level} />
                      {early ? "Waiting…" : "Listening…"}
                    </span>
                  ) : (
                    <span className={cx("wrap-break-word", you.live && "text-ink-2")}>{you.text}</span>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* The agent's current reply only: a new one replaces the last. Read out as it streams. */}
          <div aria-live="polite" aria-atomic="false" className={cx("flex flex-col items-start gap-2 transition-opacity", holding && "opacity-40")}>
            <AnimatePresence initial={false} mode="popLayout">
              {replies.map((l) => (
                <motion.p
                  key={l.id}
                  {...fade}
                  className="max-w-[85%] wrap-break-word rounded-lg rounded-bl-md bg-data px-4 py-2.5 text-[15px] leading-snug text-data-ink shadow-[0_8px_20px_-12px_rgb(37_99_235/0.6)]"
                >
                  <span className="sr-only">Assistant: </span>
                  {l.text}
                </motion.p>
              ))}
              {thinking && replies.length === 0 && (
                <motion.p key="thinking" {...fade} className="flex items-center gap-1.5 rounded-lg rounded-bl-md bg-data px-4 py-3.5" aria-label="The assistant is thinking">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="h-1.5 w-1.5 rounded-full bg-data-ink/80 motion-safe:animate-pulse" style={{ animationDelay: `${i * 180}ms` }} />
                  ))}
                </motion.p>
              )}
            </AnimatePresence>
          </div>

          {children}

          {error && (
            <div role="alert" className="rounded-md border border-bad/30 bg-bg px-4 py-3 text-sm leading-relaxed text-ink">
              <p className="whitespace-pre-wrap wrap-break-word">{error}</p>
              {onRetry && (
                <button type="button" onClick={onRetry} className="mt-2 h-9 rounded-pill bg-ink px-4 text-sm font-medium text-bg transition hover:bg-ink-2">
                  Try again
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <p className={cx("shrink-0 px-4 text-center text-sm", holding ? "font-medium text-ink" : "text-ink-2")}>{hint}</p>
    </motion.section>
  );
}

/** The person's voice level, five bars. */
function LevelBars({ value }: { value: number }) {
  const v = Math.min(1, value * 4);
  return (
    <span role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={1} aria-valuenow={Number(v.toFixed(2))} className="flex h-4 items-center gap-0.75">
      {[0.2, 0.6, 1, 0.6, 0.2].map((w, i) => (
        <span key={i} className="w-0.75 rounded-full bg-ink transition-[height] duration-100" style={{ height: `${Math.max(3, Math.round(16 * Math.min(1, v * (0.5 + w))))}px` }} />
      ))}
    </span>
  );
}

/** A small dot: green live, amber connecting, red on an error, grey once ended. */
function StateDot({ open, connecting, error }: { open: boolean; connecting: boolean; error: boolean }) {
  const tone = !open ? "bg-line-strong" : error ? "bg-bad" : connecting ? "bg-warn" : "bg-ok";
  return (
    <span aria-hidden className="relative flex h-2 w-2 shrink-0">
      {open && connecting && <span className={cx("absolute inset-0 rounded-full opacity-60 motion-safe:animate-ping", tone)} />}
      <span className={cx("relative h-2 w-2 rounded-full", tone)} />
    </span>
  );
}
