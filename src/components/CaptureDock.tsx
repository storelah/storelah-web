"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, Mic01Icon, TextFontIcon } from "@hugeicons/core-free-icons";
import { rowName } from "@/components/CaptureResult";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import { cx } from "@/components/ui";
import { useGate } from "@/components/auth/AccessGate";
import { ActivityRing, type RingVariant } from "@/components/ActivityRing";
import { ConversationView, currentExchange, VOICE_CLOSED, VoiceChannel, type ConversationViewProps, type VoiceChannelHandle, type VoiceReport } from "@/components/voice/VoiceChannel";
import type { TranscriptLine } from "@/components/voice/useVoiceRoom";
import { ACTIVITIES, activityLabel, captureActivity, RING_LINGER_MS, ringView, type Activity, type CaptureLike, type RingView } from "@/lib/audio/activity";
import { captureQueue, type CaptureCard } from "@/lib/audio/capture-queue";
import { handoffPlan, wantsHandoff } from "@/lib/audio/handoff";
import type { CaptureIntent, Intent } from "@/lib/ingest/intent";
import { releaseMicrophone, startRecording, warmMicrophone, type Recorder } from "@/lib/audio/recorder";

/**
 * Recording starts the moment the button is pressed, so nothing is lost and nothing feels late.
 * A press released within TAP_MS is a tap: the recording is thrown away unsent, the icon shakes.
 * 250 ms is past the length of a tap (under ~150 ms) and a scroll touch, yet short enough
 * that a hold never feels gated.
 */
const TAP_MS = 250;
/** How much the button grows while it is held. */
const ARMED_SCALE = 1.25;
/** Bars in the waveform; one level sample per animation frame, so ~0.8 s of voice at 60 fps. */
const WAVE_BARS = 48;
/** How long the ticked card rests before it flies to its app, and how long a failure stays up. */
const FILED_REST_MS = 900;
const FAILED_STAY_MS = 8000;
/** A capture handed to the voice channel: its card stays this long (the conversation carries on over the veil). */
const HANDED_STAY_MS = 2500;

/** The capture's server status as the hand-off rules read it. */
function statusOf(job: Job): string {
  if (job.state === "handed_off") return "handed_off";
  return job.result?.capture.status ?? "processing";
}

/**
 * One capture on its way (src/lib/audio/capture-queue.ts): sending -> thinking -> filed (ticked, then binned into its
 * app), or -> failed. Nothing is ever held for confirmation.
 */
type Job = CaptureCard;

/** `talking`: held during a conversation with the voice agent (push-to-talk; nothing is recorded or uploaded). */
type Phase = "idle" | "recording" | "talking";

/**
 * The floating record button, used on the apps grid and inside every app.
 *
 *  - `appId` given: the entry is routed among that app's tables.
 *  - no `appId` (the apps grid): the decision model picks the app as well.
 *
 * It is a large round microphone that has to be HELD. Recording starts on press; a press
 * released within a quarter of a second is a tap: its recording is discarded unsent and
 * the icon shakes. Past that the page blurs and a waveform shows the voice; no words are shown until the
 * speech-to-text model has returned them. Releasing puts the audio in the outbox (IndexedDB) and hands it to the
 * capture queue, and the page comes back at once, so the user can carry on or record the next entry. The server
 * acknowledges as soon as it has stored the entry and processes it in the background, so closing the tab does not
 * lose it; unsent entries are sent again on the next open (or by the service worker's Background Sync), and entries
 * that finished while the person was away get their card on the next open. Each
 * capture shows a small status card (LatticeLoader) stacked at the right of the screen,
 * out of the way; when it is filed the card is ticked and flies
 * into its app (any element with a matching `data-bin-target="<app slug>"`), and the
 * page data is refreshed.
 *
 * When the intent model says a capture is not purely an entry (a question, a correction, a chat, or an entry plus a
 * question; src/lib/audio/handoff.ts), the voice channel (VoiceChannel) opens at once, with nothing to pick: the same
 * blurred veil as while recording comes up and stays, and becomes the conversation (the ring at the top, the agent's
 * current reply in blue, End in the corner) until End or a quiet spell. Meanwhile this button is push-to-talk: holding it
 * talks to the agent (the mic is muted otherwise, so the agent cannot hear itself from the loudspeaker), it records no
 * capture. Pressing the button already primes that channel (browser voice, a token fetched ahead), so it connects
 * quickly.
 *
 * Above the button, the activity ring (ActivityRing, the Animate UI radial menu as a read-only status display) shows
 * what is happening, for transparency, never for clicking: Listening while recording, then the capture job's real step
 * in words (captures.stage: "Working out what you said", "Understanding what you want", "Filing in Expenses", "Filling
 * in the details", "Saving to Expenses"), "Saved to Expenses" for a moment, then it fades. For a hand-off it follows the
 * voice agent's own activity (`agent.activity`: Thinking, Reading your data, Saving, Fixing, Replying, several at once).
 * It is always shown for a capture (after the tap threshold, like the veil): one consistent place to see what the agent
 * is doing, and it never delays anything (it only reads state the capture already has).
 *
 * It is rendered once, by the layout (DockHost in DockSlot.tsx). On a phone it is the raised button in the middle of
 * the tab bar on every page; from sm up it floats at the bottom centre of the content, and only when `desktop` is set
 * (a page asked for it with <DockSlot />).
 */
export function CaptureDock({ appId, desktop: asked }: { appId?: string; desktop?: boolean }) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [phase, setPhaseState] = useState<Phase>("idle");
  const jobs = useSyncExternalStore(captureQueue.subscribe, captureQueue.snapshot, captureQueue.serverSnapshot);
  const [note, setNote] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  // A visitor sees the button but is asked to sign in (and for the pre-release code) instead of recording (AccessGate).
  const gate = useGate();
  const [text, setText] = useState("");
  /** Bumped on every tap, to replay the icon's shake. */
  const [shake, setShake] = useState(0);
  /** What the hand-off did, for screen readers (the ring announces the agent's activity itself). */
  const [said, setSaid] = useState("");
  const channel = useRef<VoiceChannelHandle>(null);
  /** Listening: recording for longer than a tap (so a tap never flashes the ring). */
  const [listening, setListening] = useState(false);
  const listenTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** What the voice channel says the agent is doing, and the capture it is answering (null: no hand-off on the ring). */
  const [voice, setVoice] = useState<VoiceReport>(VOICE_CLOSED);
  const [voiceKey, setVoiceKey] = useState<string | null>(null);
  /** That capture as the ring reads it, kept for its caption after its card has gone (the reply carries on). */
  const [voiceCapture, setVoiceCapture] = useState<CaptureLike | null>(null);
  const voiceKeyRef = useRef<string | null>(null);
  /** What the person asked in the capture the voice channel is answering: the conversation's first bubble. */
  const [voiceQuestion, setVoiceQuestion] = useState<string | null>(null);
  /** The conversation is on screen (open, or showing "Ended" for a moment): the veil stays up. */
  const [voiceShown, setVoiceShown] = useState(false);
  const viewportHeight = useViewportHeight();
  /** Captures whose ring has finished (shown its last state and faded): never shown again. */
  const [ringDone, setRingDone] = useState<ReadonlySet<string>>(() => new Set());

  const phaseRef = useRef<Phase>("idle");
  const recorder = useRef<Recorder | null>(null);
  const opening = useRef<Promise<Recorder> | null>(null);
  /** The last second or so of input levels, for the waveform. */
  const levels = useRef<number[]>([]);
  const held = useRef(false);
  const startedAt = useRef(0);
  const frame = useRef(0);

  // The button swells a little with the voice; set straight from the audio loop, no re-renders.
  const pulse = useMotionValue(1);

  const recording = phase === "recording";
  const talking = phase === "talking";
  const pressed = phase !== "idle";

  function setPhase(next: Phase) {
    phaseRef.current = next;
    setPhaseState(next);
  }

  function tick() {
    const rec = recorder.current;
    if (!rec) return;
    const l = rec.level();
    pulse.set(1 + l * 0.07);
    levels.current.push(l);
    if (levels.current.length > WAVE_BARS) levels.current.shift();
    frame.current = requestAnimationFrame(tick);
  }

  function stopLoop() {
    cancelAnimationFrame(frame.current);
    pulse.set(1);
    levels.current = [];
  }

  // The microphone is opened ahead of the press (hover, focus, after a recording) so recording starts at once.
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && releaseMicrophone();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      releaseMicrophone();
    };
  }, []);

  // Unsent entries from an earlier visit go out now; captures that finished while away get their card.
  useEffect(() => {
    void captureQueue.resume();
  }, []);

  /** Captures handed to the voice channel that wait for their final status before they are sent (see handOff). */
  const awaiting = useRef(new Map<string, { text: string; intent: Intent; captureId?: string }>());
  useEffect(() => {
    for (const [key, a] of awaiting.current) {
      const job = jobs.find((j) => j.key === key);
      if (job && job.state !== "filed" && job.state !== "failed") continue;
      awaiting.current.delete(key);
      const status = job?.result?.capture.status;
      channel.current?.send({ id: key, text: job?.heard || a.text, captureId: job?.captureId ?? a.captureId, intent: a.intent, alreadySaved: status === "saved" || status === "confirmed" });
    }
  }, [jobs]);

  /**
   * Hands a capture to the voice agent: no countdown and nothing to pick. A capture still being saved (an entry plus a
   * question) connects the channel now and is sent once its final status says whether it was saved.
   */
  function handOff(key: string) {
    const job = captureQueue.snapshot().find((j) => j.key === key);
    const text = job?.heard || job?.result?.capture.transcript || "";
    if (!job?.intent || job.voiced || !text) return;
    const plan = handoffPlan(job.intent, statusOf(job));
    if (!plan.voice) return;
    captureQueue.markVoiced(key);
    voiceKeyRef.current = key;
    setVoiceKey(key);
    setVoiceCapture({ state: "handed_off", intent: job.intent });
    setVoiceQuestion(text);
    if (plan.waitForFinal) {
      awaiting.current.set(key, { text, intent: job.intent.choice, captureId: job.captureId });
      channel.current?.prepare();
    } else {
      channel.current?.send({ id: key, text, captureId: job.captureId, intent: job.intent.choice, alreadySaved: plan.alreadySaved });
    }
    setSaid("Answering by voice.");
  }

  // A capture whose intent asks for a hand-off goes to the voice channel as soon as a poll brings the intent (the queue's
  // change, not a render). Captures reported on a later visit are not (their card offers a voice answer instead).
  const handOffRef = useRef(handOff);
  useEffect(() => {
    handOffRef.current = handOff;
  });
  useEffect(() => {
    const off = captureQueue.subscribe(() => {
      for (const j of captureQueue.snapshot()) {
        if (wantsHandoff(j.intent) && !j.voiced && !j.late && j.state !== "failed" && j.state !== "sending") handOffRef.current(j.key);
      }
    });
    return () => void off();
  }, []);

  /** The voice channel's report: a hand-off's ring ends when the channel closes (ended by the person, idle or the agent). */
  function onVoice(report: VoiceReport) {
    setVoice(report);
    if (!report.open && voiceKeyRef.current && voice.open) finishVoice();
  }
  function finishVoice() {
    const key = voiceKeyRef.current;
    voiceKeyRef.current = null;
    setVoiceKey(null);
    if (key) setRingDone((d) => new Set(d).add(key));
  }

  // ----- The activity ring -----
  // The capture it follows: the one handed to the voice agent, else the newest live one whose ring has not finished.
  const current = voiceKey ? (jobs.find((j) => j.key === voiceKey) ?? null) : ([...jobs].reverse().find((j) => !j.late && !ringDone.has(j.key)) ?? null);
  const capture = current ? captureLike(current) : voiceKey ? voiceCapture : null;
  // The voice part: during a hand-off, and for a follow-up the person asks in the open channel while it is busy.
  const voiceOn = voice.open && (voiceKey != null || voice.active.length > 0);
  const dockDemo = useDockDemo();
  // The dev demo shows the button on a computer screen too, on any page.
  const desktop = asked || dockDemo != null;
  const ringDemo = useActivityDemo();
  const demo = dockDemo != null || ringDemo != null;
  const convoUp = dockDemo ? dockDemo.convo != null : voiceShown;
  const liveRing = ringView({ recording: listening || talking, capture, voice: voiceOn ? voice : null });
  // In the conversation the ring stays up between replies: quiet is the person's turn.
  const convoRing: RingView = liveRing && liveRing.label ? liveRing : { active: talking ? ["listening"] : [], label: talking ? "Listening" : "Your turn", caption: liveRing?.caption ?? null };
  const ring: RingView | null = dockDemo ? dockDemo.ring : (ringDemo ?? (voiceShown ? convoRing : liveRing));

  // A finished capture ("Saved to Expenses", "Not saved") holds a moment, then fades.
  const finished = !demo && !listening && !voiceKey && liveRing?.done ? current?.key : null;
  useEffect(() => {
    if (!finished) return;
    const timer = setTimeout(() => setRingDone((d) => new Set(d).add(finished)), RING_LINGER_MS);
    return () => clearTimeout(timer);
  }, [finished]);
  // A hand-off: once the agent has replied and gone quiet, the same.
  const settled = !demo && voiceKey != null && voice.settled;
  useEffect(() => {
    if (!settled) return;
    const timer = setTimeout(finishVoice, RING_LINGER_MS);
    return () => clearTimeout(timer);
  }, [settled]);

  /** Press: recording starts at once. Whether it is kept is decided on release. */
  async function press() {
    if (gate.locked) return gate.ask();
    if (held.current) return;
    // In a conversation with the voice agent: push-to-talk, nothing is recorded here.
    if (channel.current?.live()) {
      held.current = true;
      startedAt.current = performance.now();
      setNote(null);
      setPhase("talking");
      navigator.vibrate?.(14);
      channel.current.talkStart();
      return;
    }
    // From the press itself: unlock the browser voice and fetch a voice token ahead, in case this is a question.
    channel.current?.warm();
    held.current = true;
    setPhase("recording");
    setNote(null);
    startedAt.current = performance.now();
    // The ring says "Listening" once this is past a tap.
    if (listenTimer.current) clearTimeout(listenTimer.current);
    listenTimer.current = setTimeout(() => setListening(phaseRef.current === "recording"), TAP_MS);
    const open = startRecording();
    opening.current = open;
    let rec: Recorder;
    try {
      rec = await open;
    } catch (e) {
      if (opening.current === open) {
        held.current = false;
        setPhase("idle");
        setNote(`Microphone unavailable: ${(e as Error).message}`);
      }
      return;
    }
    // Let go while the microphone was still opening: throw it away.
    if (!held.current || opening.current !== open) {
      rec.cancel();
      return;
    }
    recorder.current = rec;
    navigator.vibrate?.(14);
    tick();
  }

  async function release() {
    if (!held.current) return;
    held.current = false;
    if (phaseRef.current === "talking") {
      setPhase("idle");
      navigator.vibrate?.([8, 40, 8]);
      // A tap still ends the turn: it stopped the agent talking, which is what a tap in a conversation is for.
      channel.current?.talkEnd();
      return;
    }
    const heldFor = performance.now() - startedAt.current;
    setPhase("idle");
    if (listenTimer.current) clearTimeout(listenTimer.current);
    setListening(false);
    stopLoop();
    const rec = recorder.current;
    recorder.current = null;
    opening.current = null; // press() discards a recorder that opens after this

    // A tap: the recording is thrown away, nothing is sent. The icon shakes to ask for a hold.
    if (heldFor < TAP_MS) {
      rec?.cancel();
      setShake((n) => n + 1);
      navigator.vibrate?.(20);
      setNote("Hold to talk");
      return;
    }
    if (!rec) {
      setNote("The microphone was still opening. Try again.");
      return;
    }
    navigator.vibrate?.([8, 40, 8]);
    let blob: Blob;
    try {
      blob = await rec.stop();
    } catch (e) {
      setNote(`Not saved: ${(e as Error).message}`);
      return;
    }
    void captureQueue.submit({ kind: "voice", audio: blob, appId });
  }

  function sendText(e: FormEvent) {
    e.preventDefault();
    if (gate.locked) return gate.ask();
    const typed = text.trim();
    if (!typed) return;
    // In a conversation: a typed follow-up goes to the agent, not into a new capture.
    if (channel.current?.live()) {
      channel.current.say(typed);
      setText("");
      return;
    }
    channel.current?.warm();
    void captureQueue.submit({ kind: "text", text: typed, appId });
    setText("");
  }

  // Hints clear themselves.
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 3500);
    return () => clearTimeout(timer);
  }, [note]);

  // ----- The stack above the button -----
  // One column, owned here, anchored just above the button: the activity ring, the capture cards, and while recording
  // the waveform. Nothing in it is positioned on its own, so nothing can cover anything else. During a conversation the
  // ring moves into it (over the veil) and the stack steps aside.
  const ringVariant: RingVariant = viewportHeight >= 640 ? "full" : "compact";
  const convoRingVariant: RingVariant = viewportHeight >= 720 ? "full" : viewportHeight >= 520 ? "compact" : "inline";
  const cards = dockDemo?.cards ?? jobs;
  const veil = recording || convoUp;

  return (
    <>
    <div
      className={cx(
        "pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4 transition-[left] duration-300 ease-out sm:left-[var(--sidebar-w,0px)]",
        // Phone: just above the tab bar (4rem tall, lifted by the home-indicator inset or 12px) and its raised button.
        "bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+4.75rem)]",
        desktop ? "sm:bottom-[calc(10rem+env(safe-area-inset-bottom))]" : "sm:bottom-10",
      )}
    >
      <div
        className={cx(
          "flex w-[min(22rem,100%)] flex-col justify-end gap-3",
          // Never taller than the screen above it.
          "max-h-[calc(100dvh-max(0.75rem,env(safe-area-inset-bottom))-5.75rem-env(safe-area-inset-top))]",
          desktop ? "sm:max-h-[calc(100dvh-11rem-env(safe-area-inset-bottom))]" : "sm:max-h-[calc(100dvh-3.5rem)]",
        )}
      >
        {!convoUp && <ActivityRing view={ring} variant={ringVariant} className="shrink-0 self-center" />}

        {/* Captures being worked on, newest nearest the button. Not asked for on a computer screen without a DockSlot. */}
        <div
          className={cx(
            "hidden shrink-0 flex-col gap-3",
            !recording && !convoUp && (desktop ? "has-[[data-capture-card]]:flex" : "max-sm:has-[[data-capture-card]]:flex"),
          )}
        >
          <AnimatePresence mode="popLayout">
            {cards.map((job) => (
              <motion.div
                key={job.key}
                layout={!reduce}
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
              >
                <JobCard
                  job={job}
                  reduce={!!reduce}
                  onBinned={() => {
                    captureQueue.dismiss(job.key);
                    router.refresh(); // cards, charts and tables pick up the new entry
                  }}
                  onDismiss={() => captureQueue.dismiss(job.key)}
                  onAnswer={() => handOff(job.key)}
                />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        <AnimatePresence mode="popLayout">
          {recording && (
            // The voice as it is heard: a waveform from the microphone level. No words are shown here, because the
            // only transcript that counts is the one the speech-to-text model returns after release.
            <motion.div key="wave" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} className="flex shrink-0 flex-col items-center gap-4 pb-2">
              <Waveform levels={levels} reduce={!!reduce} />
              <p className="text-sm text-ink-2">Release to send</p>
            </motion.div>
          )}
          {!pressed && note && (
            <motion.div
              key="note"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              className="shrink-0 self-center rounded-pill border border-line bg-bg px-4 py-2 text-sm text-ink-2"
              aria-live="polite"
            >
              {note}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
    <p className="sr-only" role="status">
      {said}
    </p>
    {/* display: contents, so a parent's spacing utilities (space-y-*) cannot put margins on the fixed layers below.
        Not asked for on a computer screen: display none from sm up hides every layer, while the phone keeps its button. */}
    <div className={cx("contents", !desktop && "sm:hidden")}>

      <AnimatePresence>
        {/* While recording, and for the whole conversation with the voice agent: the page blurs and steps back. One
            element, so going from recording into a conversation never flashes it. */}
        {veil && (
          <motion.div
            key="veil"
            aria-hidden
            className="fixed inset-0 z-40 overflow-hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.15, delay: 0 } }}
            // Appears a beat after a press, so a tap never flashes it; a conversation brings it up at once.
            transition={{ duration: 0.2, delay: recording ? TAP_MS / 1000 : 0 }}
          >
            <div className="absolute inset-0 bg-bg/70 backdrop-blur-xl" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* The conversation over the veil, under the button. The channel stays mounted (its room, its audio). */}
      <VoiceChannel
        ref={channel}
        onActivity={onVoice}
        onShown={setVoiceShown}
        question={voiceQuestion}
        ring={<ActivityRing view={ring} variant={convoRingVariant} />}
      />
      <AnimatePresence>{dockDemo?.convo && <ConversationView key="demo" {...dockDemo.convo} ring={<ActivityRing view={ring} variant={convoRingVariant} />} />}</AnimatePresence>

      {/* Phone: the button sits in the middle slot of the floating tab bar (MobileTabBar: 4rem tall, lifted by the
          home-indicator inset or 12px), 4px above its bottom edge so it is centred in it. From sm up it centres on the
          content beside the sidebar (--sidebar-w, set by AppShell) and slides along when the sidebar opens or closes.
          Everything that belongs above it is in the stack above. */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+4px)] z-50 flex flex-col items-center px-4 transition-[left] duration-300 ease-out sm:bottom-10 sm:left-[var(--sidebar-w,0px)] sm:pb-[env(safe-area-inset-bottom)]">
        {/* The button stays centred; the type/voice toggle hangs off its right edge. */}
        <div className="pointer-events-auto relative flex items-center">
          <AnimatePresence initial={false} mode="popLayout">
            {typing ? (
              <motion.form
                key="text"
                onSubmit={sendText}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                className="flex w-[min(28rem,calc(100vw-9rem))] items-center gap-2 rounded-[var(--radius-pill)] border border-line bg-bg p-2"
              >
                <input
                  autoFocus
                  className="min-w-0 flex-1 bg-transparent px-4 py-2 text-sm text-ink outline-none placeholder:text-ink-3"
                  placeholder="nasi lemak, five ringgit, cash"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <button
                  type="submit"
                  disabled={!text.trim()}
                  className="h-10 rounded-[var(--radius-pill)] bg-accent px-5 text-sm font-medium text-accent-ink transition hover:bg-accent-hover disabled:opacity-40"
                >
                  Send
                </button>
              </motion.form>
            ) : (
              <motion.div key="mic" className="relative" style={{ scale: pulse }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <motion.button
                  type="button"
                  aria-label={convoUp ? "Hold to talk to the assistant" : "Hold to record"}
                  aria-pressed={recording || talking}
                  // Not for a visitor: warming asks for the microphone, which they cannot use yet.
                  onPointerEnter={() => !gate.locked && void warmMicrophone().catch(() => undefined)}
                  onFocus={() => !gate.locked && void warmMicrophone().catch(() => undefined)}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    void press();
                  }}
                  onPointerUp={() => void release()}
                  onPointerCancel={() => void release()}
                  onKeyDown={(e) => {
                    if ((e.key === " " || e.key === "Enter") && !e.repeat) {
                      e.preventDefault();
                      void press();
                    }
                  }}
                  onKeyUp={(e) => {
                    if (e.key === " " || e.key === "Enter") void release();
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  // Held: springs up at once. Let go: springs back.
                  animate={{ scale: (pressed || dockDemo?.holding) && !reduce ? ARMED_SCALE : 1 }}
                  transition={{ type: "spring", stiffness: 420, damping: 26 }}
                  className="relative block h-14 w-14 touch-none select-none rounded-full outline-none focus-visible:ring-4 focus-visible:ring-line-strong sm:h-22 sm:w-22 sm:focus-visible:ring-surface-2"
                  style={{ WebkitTouchCallout: "none" }}
                >
                  {/* Phone: always the solid black disc in the middle of the tab bar, with a soft shadow. */}
                  <span
                    className={cx(
                      "absolute inset-0 flex items-center justify-center rounded-full border transition-colors max-sm:border-ink max-sm:bg-ink max-sm:text-bg max-sm:shadow-[0_6px_16px_-6px_rgb(0_0_0_/_0.4)]",
                      recording || talking || convoUp ? "border-ink bg-ink text-bg" : "border-line bg-bg text-ink",
                    )}
                  >
                    {/* A tap shakes the icon: the button felt the tap and is asking for a hold. */}
                    <motion.span key={shake} className="flex" animate={shake && !reduce ? { x: [0, -7, 7, -5, 5, -2, 0] } : undefined} transition={{ duration: 0.4, ease: "easeOut" }}>
                      <HugeiconsIcon icon={Mic01Icon} size={32} strokeWidth={1.6} className="max-sm:size-6" />
                    </motion.span>
                  </span>
                </motion.button>
              </motion.div>
            )}
          </AnimatePresence>

          <button
            type="button"
            onClick={() => (gate.locked ? gate.ask() : setTyping((v) => !v))}
            aria-label={typing ? "Back to voice" : "Type instead"}
            title={typing ? "Back to voice" : "Type instead"}
            // On a phone, beside the mic it is a small badge on its shoulder, clear of the tab bar's items; beside the
            // text field it sits at the field's right edge as on a computer.
            className={cx(
              "absolute left-full flex h-12 w-12 items-center justify-center rounded-full border border-line bg-bg text-ink-2 transition hover:text-ink max-sm:h-9 max-sm:w-9",
              typing ? "top-1/2 ml-4 -translate-y-1/2 max-sm:ml-2" : "top-1/2 ml-4 -translate-y-1/2 max-sm:-top-2 max-sm:-ml-5 max-sm:translate-y-0",
              (pressed || dockDemo?.holding) && "pointer-events-none opacity-0",
            )}
          >
            <HugeiconsIcon icon={typing ? Cancel01Icon : TextFontIcon} size={20} strokeWidth={1.8} className="max-sm:size-4" />
          </button>
        </div>
      </div>
    </div>
    </>
  );
}

/** A capture card as the activity ring reads it. */
function captureLike(job: Job): CaptureLike {
  return { state: job.state, kind: job.kind, stage: job.stage ?? null, stageDetail: job.stageDetail ?? null, intent: job.intent ?? null, savedTo: job.result?.collection?.label ?? null };
}

const noSubscribe = () => () => {};
const DEMO_CAPTION = "Question 82% · Entry 14%";
const DEMO_STEPS: Activity[][] = [["listening"], ["thinking"], ["thinking", "reading"], ["saving"], ["replying"], ["fixing", "saving"], []];
const DEMO_DETAILS = { reading: "Expenses", saving: "Expenses" };

/**
 * Development only: `?activity-demo` cycles the ring through every activity (Listening, Thinking, Thinking + Reading,
 * Saving, Replying, Fixing + Saving), and `?activity-demo=thinking,reading` (any activities, comma-separated) holds one
 * state, so it can be looked at and screenshotted without a capture or the voice agent.
 */
function useActivityDemo(): RingView | null {
  const search = useSyncExternalStore(
    noSubscribe,
    () => (process.env.NODE_ENV === "development" ? window.location.search : ""),
    () => "",
  );
  const params = new URLSearchParams(search);
  const on = params.has("activity-demo");
  const fixed = params.get("activity-demo") ?? "";
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!on || fixed) return;
    const timer = setInterval(() => setStep((n) => (n + 1) % DEMO_STEPS.length), 1600);
    return () => clearInterval(timer);
  }, [on, fixed]);
  if (!on) return null;
  const active = fixed ? ACTIVITIES.filter((a) => fixed.split(",").includes(a)) : DEMO_STEPS[step];
  const done = active.length === 0;
  return {
    active: done ? ["saving"] : active,
    label: done ? `Saved to ${DEMO_DETAILS.saving}` : activityLabel(active, DEMO_DETAILS),
    caption: active.includes("listening") ? null : DEMO_CAPTION,
    done,
  };
}

/** The visible height (the visual viewport, so an open keyboard counts), for sizing the stack above the button. */
function useViewportHeight(): number {
  return useSyncExternalStore(
    (onChange) => {
      const vv = window.visualViewport;
      vv?.addEventListener("resize", onChange);
      window.addEventListener("resize", onChange);
      return () => {
        vv?.removeEventListener("resize", onChange);
        window.removeEventListener("resize", onChange);
      };
    },
    () => Math.round(window.visualViewport?.height ?? window.innerHeight),
    () => 800,
  );
}

type DockDemo = { ring: RingView | null; convo: Omit<ConversationViewProps, "ring"> | null; cards: Job[]; holding?: boolean };
const DEMO_QUESTION = "What did I spend on food this week?";
const DEMO_ACK = "Let me check your expenses.";
const DEMO_REPLY =
  "You spent RM 214 on food this week, mostly lunches near the office. The biggest was RM 38 at Nando's on Tuesday. That is about RM 30 a day, a little under last week.";
const DEMO_FOLLOW_UP = "And how much of that was lunch";
const DEMO_ERROR = "Couldn't reach the assistant with what you said.";
const DEMO_ENTRY = "Nasi lemak, five ringgit, cash";
const noop = () => {};
const line = (id: string, who: TranscriptLine["who"], text: string, final = true): TranscriptLine => ({ id, who, text, final });

/**
 * Development only: `?dock-demo=<state>` renders the dock in one state, with no capture and no voice agent, for
 * screenshots. A capture on its way (its card and the ring): `uploading`, `transcribing`, `understanding`, `filing`,
 * `saving`. The conversation over the veil: `handoff` (the agent's reply streaming in blue), `thinking` (the agent
 * reading the data), `holding` (the person holding the mic, their words coming in), `error` (what was said did not
 * reach the agent, with a retry), `ended`.
 */
function useDockDemo(): DockDemo | null {
  const search = useSyncExternalStore(
    noSubscribe,
    () => (process.env.NODE_ENV === "development" ? window.location.search : ""),
    () => "",
  );
  const mode = new URLSearchParams(search).get("dock-demo");
  const [tick, setTick] = useState(0);
  const total = DEMO_REPLY.split(" ").length;
  useEffect(() => {
    // Ticks for every state: the streaming reply and the voice level move, and a screenshot tool waits for the page to settle.
    if (!mode) return;
    const timer = setInterval(() => setTick((n) => n + 1), 140);
    return () => clearInterval(timer);
  }, [mode]);
  if (!mode) return null;
  const now = 0;
  const intent: CaptureIntent = { choice: "query", handoff: true, confidence: 0.98, probabilities: { ingest: 0, query: 0.98, ingest_and_query: 0, correction: 0, other: 0.02 } };
  const entryIntent: CaptureIntent = { choice: "ingest", handoff: false, confidence: 0.96, probabilities: { ingest: 0.96, query: 0.04, ingest_and_query: 0, correction: 0, other: 0 } };
  const detail = { table: "Expenses", app: "Money" };
  const card = (c: Partial<Job>): DockDemo => {
    const job: Job = { key: "demo-c", kind: "voice", heard: DEMO_ENTRY, state: "thinking", createdAt: now, ...c };
    return { ring: ringView({ recording: false, capture: captureLike(job), voice: null }), convo: null, cards: [job] };
  };
  const convo = (p: Partial<Omit<ConversationViewProps, "ring">>): Omit<ConversationViewProps, "ring"> => ({
    status: "open",
    label: "Speaking",
    connecting: false,
    you: { text: DEMO_QUESTION, live: false },
    replies: [],
    holding: false,
    level: 0,
    thinking: false,
    error: null,
    onEnd: noop,
    onClose: noop,
    ...p,
  });
  const caption = ringView({ recording: false, capture: { state: "handed_off", intent }, voice: null })?.caption ?? null;
  const words = (n: number) => DEMO_REPLY.split(" ").slice(0, n).join(" ");
  switch (mode) {
    case "uploading":
      return card({ state: "sending", heard: "" });
    case "transcribing":
      return card({ stage: "transcribing", heard: "" });
    case "understanding":
      return card({ stage: "understanding" });
    case "filing":
      return card({ stage: "filing", stageDetail: detail, intent: entryIntent });
    case "saving":
      return card({ stage: "saving", stageDetail: detail, intent: entryIntent });
    case "handoff": {
      const n = Math.max(3, Math.min(tick % (total + 14), total));
      return {
        ring: { active: ["replying"], label: "Replying", caption },
        convo: convo({ replies: [line("a1", "agent", DEMO_ACK), line("a2", "agent", words(n), n >= total)] }),
        cards: [],
      };
    }
    case "thinking":
      return {
        ring: { active: ["thinking", "reading"], label: "Reading Expenses…", caption },
        convo: convo({ label: "Thinking", thinking: true }),
        cards: [],
      };
    case "holding": {
      const said = DEMO_FOLLOW_UP.split(" ");
      const n = Math.floor(tick / 5) % (said.length + 4);
      const level = 0.08 + 0.07 * Math.abs(Math.sin(tick * 0.9));
      const lines = [line("y1", "you", DEMO_QUESTION), line("a2", "agent", DEMO_REPLY), ...(n > 0 ? [line("y2", "you", said.slice(0, n).join(" "), false)] : [])];
      return {
        ring: { active: ["listening"], label: "Listening", caption: null },
        convo: convo({ label: "Listening", holding: true, level, ...currentExchange(lines, null, "y1") }),
        cards: [],
        holding: true,
      };
    }
    case "error":
      return {
        ring: { active: [], label: "Your turn", caption },
        convo: convo({ replies: [line("a2", "agent", DEMO_REPLY)], you: { text: "And how much of that was lunch?", live: false }, error: DEMO_ERROR, onRetry: noop }),
        cards: [],
      };
    case "ended":
      return {
        ring: { active: [], label: "Ended", caption: null, done: true },
        convo: convo({ status: "ended", label: "Ended after a quiet spell", replies: [line("a2", "agent", DEMO_REPLY)] }),
        cards: [],
      };
    default:
      return null;
  }
}

/**
 * A capture as a small card: what was heard, and one status row (LatticeLoader) that names
 * the step being worked on, then resolves into a tick. Once ticked it flies into its app and
 * calls `onBinned`.
 */
function JobCard({
  job,
  reduce,
  onBinned,
  onDismiss,
  onAnswer,
}: {
  job: Job;
  reduce: boolean;
  onBinned: () => void;
  onDismiss: () => void;
  /** A handed-off capture reported on a later visit: answer it by voice now. */
  onAnswer: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  // The step the server is really on, in words ("Understanding what you want", "Filing in Expenses").
  const step = captureActivity(captureLike(job)).label;
  const latest = useRef({ onBinned, onDismiss });
  useEffect(() => {
    latest.current = { onBinned, onDismiss };
  });

  const filed = job.state === "filed";
  const failed = job.state === "failed";
  // Handed to the voice agent (nothing saved): the voice channel answers. One that finished while the person was away
  // was not handed over on its own; its card offers a voice answer.
  const handed = job.state === "handed_off";
  const toVoice = !!job.voiced;
  const undecided = handed && !job.voiced;
  const slug = job.result?.collection?.appSlug;
  // Still on its way to the server: kept in the outbox, so it is safe to close the tab.
  const sendingLabel = job.waiting === "offline" ? "Waiting for a connection" : job.waiting === "signed-out" ? "Sign in to send it" : job.kind === "voice" ? "Uploading" : "Sending";

  // Filed: rest a moment so the tick can be read, then fly to the app and shrink into it.
  useEffect(() => {
    if (!filed) return;
    const timer = setTimeout(() => {
      const el = card.current;
      if (!el) return latest.current.onBinned();
      if (reduce) {
        void animate(el, { opacity: 0 }, { duration: 0.2 }).then(() => latest.current.onBinned());
        return;
      }
      const target = slug ? document.querySelector<HTMLElement>(`[data-bin-target="${CSS.escape(slug)}"]`) : null;
      const from = el.getBoundingClientRect();
      // No visible home for it on this page: it simply lifts away.
      let dx = 0;
      let dy = -200;
      if (target) {
        const to = target.getBoundingClientRect();
        const clamp = (v: number, max: number) => Math.min(Math.max(v, 24), max - 24);
        dx = clamp(to.left + to.width / 2, window.innerWidth) - (from.left + from.width / 2);
        dy = clamp(to.top + to.height / 2, window.innerHeight) - (from.top + from.height / 2);
      }
      // Different easings on each axis bend the path into an arc.
      void animate(el, { x: dx }, { duration: 0.7, ease: [0.45, 0, 0.55, 1] });
      void animate(el, { y: dy }, { duration: 0.7, ease: [0.3, 0, 0.15, 1] });
      void animate(el, { scale: 0.16, opacity: [1, 1, 0] }, { duration: 0.7, ease: [0.5, 0, 0.8, 0.6] }).then(() => {
        target?.animate([{ transform: "scale(1)" }, { transform: "scale(1.035)" }, { transform: "scale(1)" }], { duration: 420, easing: "ease-out" });
        latest.current.onBinned();
      });
    }, FILED_REST_MS);
    return () => clearTimeout(timer);
  }, [filed, slug, reduce]);

  // Failures (and a cancelled hand-off) stay long enough to read, then clear themselves; a capture handed to the voice
  // channel goes sooner, as the channel's panel carries on.
  const stay = failed || (handed && toVoice) ? (toVoice ? HANDED_STAY_MS : FAILED_STAY_MS) : null;
  useEffect(() => {
    if (stay == null) return;
    const timer = setTimeout(() => latest.current.onDismiss(), stay);
    return () => clearTimeout(timer);
  }, [stay]);

  const fields = job.result?.collection?.fields ?? [];
  const names = (job.result?.capture.entries ?? []).map((e) => rowName(fields, e));
  const home = job.result?.collection?.label ?? null;
  const title = filed ? (names.length > 1 ? `${names.length} entries: ${names.join(", ")}` : (names[0] ?? "Saved")) : job.heard ? `“${job.heard}”` : null;
  const handedLabel = toVoice ? "The assistant is answering" : "Sounds like a question";

  return (
    <div ref={card} data-capture-card className="pointer-events-auto flex w-full items-start gap-3 rounded-lg border border-line bg-bg px-5 py-4 shadow-[0_12px_32px_-20px_rgb(0_0_0/0.25)]">
      <div className="min-w-0 flex-1 space-y-2.5">
        {title && <p className="truncate text-sm text-ink">{title}</p>}
        <div className="overflow-hidden text-ink-2">
          <LatticeLoader
            status={filed || handed ? "done" : failed ? "error" : "working"}
            label={job.state === "sending" ? sendingLabel : toVoice ? "Handing over to the assistant" : step}
            doneLabel={handed ? handedLabel : home ? `Saved to ${home}` : "Saved"}
            errorLabel={handed ? handedLabel : "Not saved"}
            showTimer={!filed && !failed && !handed}
            pattern="orbit"
            cellSize={4}
            gap={2}
            fontSize={13}
            // The loader sets its size through a class the Tailwind scanner misses (it abuts a template expression), so set it here too.
            className="text-[13px]"
            doneColor="var(--color-ok)"
            errorColor="var(--color-bad)"
          />
        </div>
        {failed && job.error && <p className="text-xs leading-relaxed text-ink-2">{job.error}</p>}
        {undecided && (
          <div className="flex flex-wrap gap-2 pt-0.5">
            <button type="button" onClick={onAnswer} className="h-8 rounded-[var(--radius-pill)] bg-ink px-3.5 text-xs font-medium text-bg transition hover:bg-ink-2">
              Answer by voice
            </button>
          </div>
        )}
        {job.late && (filed || failed) && <p className="text-xs text-ink-3">While you were away</p>}
        {job.waiting && <p className="text-xs leading-relaxed text-ink-3">Kept on this device; it is sent as soon as it can be.</p>}
      </div>
      {(failed || job.waiting || undecided) && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="-mr-1.5 -mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-3 transition hover:bg-surface hover:text-ink">
          <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={2} />
        </button>
      )}
    </div>
  );
}

/** A row of bars drawn from the recent microphone levels (newest at the right), redrawn every frame. */
function Waveform({ levels, reduce }: { levels: React.RefObject<number[]>; reduce: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 320;
    const h = 72;
    el.width = w * dpr;
    el.height = h * dpr;
    ctx.scale(dpr, dpr);
    const ink = getComputedStyle(document.documentElement).getPropertyValue("--color-ink").trim() || "#0a0a0a";
    let raf = 0;
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const gap = 3;
      const bar = (w - gap * (WAVE_BARS - 1)) / WAVE_BARS;
      const data = levels.current ?? [];
      for (let i = 0; i < WAVE_BARS; i++) {
        const l = data[data.length - WAVE_BARS + i] ?? 0;
        const height = Math.max(3, l * h);
        const x = i * (bar + gap);
        ctx.fillStyle = ink;
        ctx.globalAlpha = 0.25 + l * 0.75;
        ctx.beginPath();
        ctx.roundRect(x, (h - height) / 2, bar, height, bar / 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (!reduce) raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [levels, reduce]);
  return <canvas ref={canvas} style={{ width: 320, height: 72 }} aria-label="Microphone level" role="img" />;
}
