"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, TextFontIcon } from "@hugeicons/core-free-icons";
import { rowName } from "@/components/CaptureResult";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import { cx } from "@/components/ui";
import { GlassOrb } from "@/components/GlassOrb";
import { HeldCaptureDrawer } from "@/components/HeldCaptureDrawer";
import { CAPTURE_CHANGED, captureQueue, NEEDS_NOTICE, type CaptureCard, type CaptureChangedDetail } from "@/lib/audio/capture-queue";
import { stepLabel, unsavedOf, type Unsaved } from "@/lib/audio/capture-stage";
import { repeatsHold } from "@/lib/held-reason";
import { MAX_TEXT_CHARS } from "@/lib/ingest/upload";
import type { Field } from "@/lib/db/schema";
import type { CaptureDTO } from "@storelah/shared/domain/dto";
import { releaseMicrophone, startRecording, type Recorder } from "@/lib/audio/recorder";
import { MIC_UNAVAILABLE, micProblem } from "@/lib/audio/mic-error";

/**
 * A stop tap this soon after the start tap is ignored: it is a double tap or a bounce, not a finished entry.
 * 300 ms is past a quick double tap, yet shorter than anyone takes to say something.
 */
const DOUBLE_TAP_MS = 300;
/** A forgotten recording is sent on its own after this long, so the microphone cannot stay open for ever. */
const MAX_RECORDING_MS = 120_000;
/** How often a recording keeps the connections to the server, and the server's to speech-to-text, warm. */
const WARM_EVERY_MS = 3_000;

/** Keeps the upload's and the transcription's connections open while someone speaks (POST /api/capture/warm). */
function warmCapture() {
  void fetch("/api/capture/warm", { method: "POST", keepalive: true }).catch(() => {});
}
/**
 * How long the recording veil takes to fade in (s). It starts on the tap itself, and the waveform and "Tap to send"
 * wait this long before fading in on top, so the words never show over the unblurred page.
 */
const VEIL_IN_S = 0.12;
/** How much the button grows while it is recording. */
const ARMED_SCALE = 1.25;
/** Bars in the waveform; one level sample per animation frame, so ~0.8 s of voice at 60 fps. */
const WAVE_BARS = 48;
/** How long the ticked card rests before it flies to its app (FLY_S), and how long a failure stays up. */
const FILED_REST_MS = 350;
const FLY_S = 0.45;
const FAILED_STAY_MS = 8000;
/**
 * The colour of a card's mark once it ended without a save (unsavedOf), as its Notifications row has it: amber while it
 * waits on the person, quiet for a discard, red only for a real failure.
 */
const UNSAVED_COLOR: Record<Unsaved["state"], string> = {
  needs: "var(--color-warn)",
  discarded: "var(--color-ink-3)",
  failed: "var(--color-bad)",
  // The mic only adds: it meant to change something, so nothing was; a warning, never a failure.
  refused: "var(--color-warn)",
};

/**
 * One capture on its way (src/lib/audio/capture-queue.ts): sending -> thinking -> filed (ticked, then binned into its
 * app), or -> failed. A capture held for confirmation (not sure which app) opens a drawer that settles it by voice
 * (HeldCaptureDrawer); once settled its card is filed and bins like any other, or, discarded, quietly says so. Swiped
 * away, it points to Notifications.
 */
type Job = CaptureCard;

type Phase = "idle" | "recording";

/**
 * The floating record button, used on the apps grid and inside every app.
 *
 *  - `appId` given: the entry is routed among that app's tables.
 *  - no `appId` (the apps grid): the decision model picks the app as well.
 *
 * It is a large round microphone that is TAPPED: one tap starts recording, the next tap sends. The page blurs, the
 * button grows and a waveform shows the voice on touch-down, before the microphone has even opened, so it feels
 * instant; no words are shown until the speech-to-text model has returned them. A second tap within DOUBLE_TAP_MS is
 * ignored; Escape throws the recording away; a recording is sent on its own after MAX_RECORDING_MS or when the page is
 * hidden. Privacy: the microphone opens only on that explicit tap (or Space/Enter), never on hover or focus, and closes
 * the moment the recording ends. Sending puts the audio in the outbox (IndexedDB) and hands it to the
 * capture queue, and the page comes back at once, so the user can carry on or record the next entry. The server
 * acknowledges as soon as it has stored the entry and processes it in the background, so closing the tab does not
 * lose it; unsent entries are sent again on the next open (or by the service worker's Background Sync), and entries
 * that finished while the person was away get their card on the next open. Each
 * capture shows a small status card stacked just above the button, out of the way. Its status row (LatticeLoader)
 * names the capture job's real step in words, as the server reports it (captures.stage: "Working out what you said",
 * "Understanding what you want", "Choosing where to save", "Filling in the details", "Saving to Expenses"); when it is
 * filed the card is ticked and flies into its app (any element with a matching `data-bin-target="<app slug>"`). That
 * happens only once the entry is saved: routed to a confident table, it still says what the job is doing ("Saving to
 * Money", "Filling in the details"); the page data is refreshed when the save lands (a `capture:changed` with
 * `final`), and an entry that could not be filled in, or is held to ask, never says saved: it ends as a quiet "Add
 * details" card, waiting in Notifications.
 *
 * It is drawn as a luminous blue glass orb with voice bars that follow the voice (GlassOrb).
 *
 * It is rendered once, by the layout (DockHost in DockSlot.tsx), and sits in the middle of the floating tab bar
 * (TabBar) on every page and every screen size.
 */
export function CaptureDock({ appId, userId }: { appId?: string; /** The signed-in member: only their outbox entries are sent and shown. */ userId: string }) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [phase, setPhaseState] = useState<Phase>("idle");
  const jobs = useSyncExternalStore(captureQueue.subscribe, captureQueue.snapshot, captureQueue.serverSnapshot);
  const [note, setNote] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");

  const phaseRef = useRef<Phase>("idle");
  const recorder = useRef<Recorder | null>(null);
  const opening = useRef<Promise<Recorder> | null>(null);
  /** The last second or so of input levels, for the waveform. */
  const levels = useRef<number[]>([]);
  /** A recording is in progress, from the start tap (the microphone may still be opening) to the end. */
  const active = useRef(false);
  const startedAt = useRef(0);
  const frame = useRef(0);
  const capTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const warmTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  // The button swells a little with the voice; set straight from the audio loop, no re-renders.
  const pulse = useMotionValue(1);

  const recording = phase === "recording";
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

  /** Tap to start: the page flips into recording at once, and the microphone opens (only now). */
  async function start() {
    if (active.current) return;
    active.current = true;
    setPhase("recording");
    setNote(null);
    startedAt.current = performance.now();
    warmCapture();
    const open = startRecording();
    opening.current = open;
    let rec: Recorder;
    try {
      rec = await open;
    } catch (e) {
      if (opening.current === open) {
        active.current = false;
        opening.current = null;
        setPhase("idle");
        console.warn("[capture] microphone did not open:", e);
        setNote(`${micProblem(e) ?? MIC_UNAVAILABLE} You can type instead.`);
      }
      return;
    }
    // Stopped or thrown away while the microphone was still opening: close it again.
    if (!active.current || opening.current !== open) {
      rec.cancel();
      return;
    }
    recorder.current = rec;
    capTimer.current = setTimeout(() => void latest.current.finish(true), MAX_RECORDING_MS);
    warmTimer.current = setInterval(warmCapture, WARM_EVERY_MS);
    navigator.vibrate?.(14);
    tick();
  }

  /** Ends the recording and closes the microphone: `send` puts it in the capture queue, otherwise it is thrown away. */
  async function finish(send: boolean) {
    if (!active.current) return;
    active.current = false;
    clearTimeout(capTimer.current);
    clearInterval(warmTimer.current);
    setPhase("idle");
    stopLoop();
    const rec = recorder.current;
    recorder.current = null;
    opening.current = null; // start() closes a recorder that opens after this

    if (!send) {
      rec?.cancel();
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
      console.warn("[capture] recording could not be saved:", e);
      setNote("Couldn't save that recording. Try again.");
      return;
    }
    void captureQueue.submit({ kind: "voice", audio: blob, appId });
  }

  /** A tap (or Space/Enter): starts a recording, or stops and sends the one in progress. */
  function toggle() {
    if (!active.current) return void start();
    if (performance.now() - startedAt.current < DOUBLE_TAP_MS) return;
    void finish(true);
  }

  // Timers and window listeners call the current finish(), with the current appId.
  const latest = useRef({ finish });
  useEffect(() => {
    latest.current = { finish };
  });

  // The microphone is open only while recording. Hiding the page sends what was said (which closes it); leaving closes it.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== "hidden") return;
      if (phaseRef.current === "recording") void latest.current.finish(true);
      else releaseMicrophone();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      // Gone mid-recording (or while the microphone was opening): throw it away, never send it.
      void latest.current.finish(false);
      releaseMicrophone();
    };
  }, []);

  // Escape while recording throws the recording away; nothing is sent.
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      void latest.current.finish(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [recording]);

  // This member's queue (another account's entries in this browser's outbox are left for them). Their unsent entries
  // from an earlier visit go out now; captures that finished while away get their card.
  useEffect(() => {
    captureQueue.bind(userId);
    void captureQueue.resume();
  }, [userId]);

  // A capture reached its outcome (saved, held, failed): cards, charts and tables pick it up.
  useEffect(() => {
    const onChanged = (e: Event) => (e as CustomEvent<CaptureChangedDetail>).detail?.final && router.refresh();
    window.addEventListener(CAPTURE_CHANGED, onChanged);
    return () => window.removeEventListener(CAPTURE_CHANGED, onChanged);
  }, [router]);

  const dockDemo = useDockDemo();

  function sendText(e: FormEvent) {
    e.preventDefault();
    const typed = text.trim();
    if (!typed) return;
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
  // One column, owned here, anchored just above the button: the capture cards, and while recording the waveform.
  // Nothing in it is positioned on its own, so nothing can cover anything else.
  const cards = dockDemo?.cards ?? jobs;

  // A capture held because the app was unclear, or to ask before it counts twice, opens the drawer, once, while the person
  // is here (not one reported later).
  // The card is kept here as it was when the drawer opened: the drawer must not depend on the card staying in the queue.
  const [settling, setSettling] = useState<Job | null>(null);
  const [offered, setOffered] = useState<string[]>([]);
  /** `?dock-demo=held`: swiped away, the demo drawer stays closed until the page reloads. */
  const [demoHeldClosed, setDemoHeldClosed] = useState(false);
  const unsettled = jobs.find(
    (j) => (j.held || (j.needs === "details" && !!j.result && repeatsHold(j.result.capture))) && !j.late && !offered.includes(j.key),
  );
  if (unsettled && !settling) {
    setOffered([...offered, unsettled.key]);
    setSettling(unsettled);
  }

  return (
    <>
    <div
      className={cx(
        "pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4",
        // Just above the tab bar (4rem tall, lifted by the home-indicator inset or 12px) and its record orb.
        "bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+4.75rem)]",
      )}
    >
      <div
        className={cx(
          "flex w-[min(22rem,100%)] flex-col justify-end gap-3",
          // Never taller than the screen above it.
          "max-h-[calc(100dvh-max(0.75rem,env(safe-area-inset-bottom))-5.75rem-env(safe-area-inset-top))]",
        )}
      >
        {/* Captures being worked on, newest nearest the button: shown while there is one, and not while recording. */}
        <div
          className={cx(
            "hidden shrink-0 flex-col gap-3",
            !recording && "has-[[data-capture-card]]:flex",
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
                  onBinned={() => captureQueue.dismiss(job.key)}
                  onDismiss={() => captureQueue.dismiss(job.key)}
                  // Being settled in the drawer: it stays until that ends.
                  settling={job.key === settling?.key}
                />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        <AnimatePresence mode="popLayout">
          {recording && (
            // The voice as it is heard: a waveform from the microphone level. No words are shown here, because the
            // only transcript that counts is the one the speech-to-text model returns after it is sent.
            // It follows the veil in (VEIL_IN_S), so the words never sit on the unblurred page.
            <motion.div
              key="wave"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.18, delay: VEIL_IN_S } }}
              exit={{ opacity: 0, y: 8, transition: { duration: 0.1 } }}
              className="flex shrink-0 flex-col items-center gap-4 pb-2"
            >
              <Waveform levels={levels} reduce={!!reduce} />
              <p className="text-sm text-ink-2">Tap to send</p>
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
    <HeldCaptureDrawer
      card={dockDemo?.held && !demoHeldClosed ? dockDemo.held : settling}
      onClose={() => (dockDemo?.held ? setDemoHeldClosed(true) : setSettling(null))}
      onSettled={() => {
        const key = settling?.key;
        setSettling(null);
        // Saved, the card turns filed and flies into its app (JobCard), which refreshes the page; discarded, it says so.
        if (key) void captureQueue.recheck(key);
      }}
    />
    {/* display: contents, so a parent's spacing utilities (space-y-*) cannot put margins on the fixed layers below. */}
    <div className="contents">

      <AnimatePresence>
        {/* While recording: the page blurs and steps back, at once, so the waveform and its words always land on it. */}
        {recording && (
          <motion.div
            key="veil"
            aria-hidden
            className="fixed inset-0 z-40 overflow-hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.15, delay: 0 } }}
            transition={{ duration: VEIL_IN_S, ease: "easeOut" }}
          >
            <div className="absolute inset-0 bg-bg/70 backdrop-blur-xl" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* The orb sits in the middle slot of the floating tab bar (TabBar: 4rem tall, lifted by the home-indicator inset
          or 12px), 2px above its bottom edge so it is centred in it. Everything that belongs above it is in the stack
          above. */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+2px)] z-50 flex flex-col items-center px-4">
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
                  maxLength={MAX_TEXT_CHARS}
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
                  aria-label={recording ? "Stop and send" : "Record"}
                  aria-pressed={recording}
                  // On touch-down, not on click, so the recording interface is up before the finger lifts.
                  onPointerDown={(e) => {
                    if (e.button === 0) toggle();
                  }}
                  onKeyDown={(e) => {
                    if ((e.key === " " || e.key === "Enter") && !e.repeat) {
                      e.preventDefault();
                      toggle();
                    }
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  // Recording: springs up at once. Sent: springs back.
                  animate={{ scale: pressed && !reduce ? ARMED_SCALE : 1 }}
                  transition={{ type: "spring", stiffness: 420, damping: 26 }}
                  className="relative block h-15 w-15 touch-none select-none rounded-full outline-none focus-visible:ring-4 focus-visible:ring-line-strong"
                  style={{ WebkitTouchCallout: "none" }}
                >
                  <span className="absolute inset-0">
                    <GlassOrb level={pulse} live={recording} className="h-full w-full" />
                  </span>
                </motion.button>
              </motion.div>
            )}
          </AnimatePresence>

          <button
            type="button"
            onClick={() => setTyping((v) => !v)}
            aria-label={typing ? "Back to voice" : "Type instead"}
            title={typing ? "Back to voice" : "Type instead"}
            // On a phone, beside the mic it is a small badge on its shoulder, clear of the tab bar's items; beside the
            // text field it sits at the field's right edge as on a computer.
            className={cx(
              "absolute left-full flex h-9 w-9 items-center justify-center rounded-full border border-line/70 bg-bg/80 text-ink-2 shadow-[0_6px_14px_-6px_rgb(0_0_0/0.25)] backdrop-blur-md transition hover:text-ink",
              typing ? "top-1/2 ml-2 -translate-y-1/2" : "-top-3 -ml-3",
              pressed && "pointer-events-none opacity-0",
            )}
          >
            <HugeiconsIcon icon={typing ? Cancel01Icon : TextFontIcon} size={20} strokeWidth={1.8} className="size-4" />
          </button>
        </div>
      </div>
    </div>
    </>
  );
}

const noSubscribe = () => () => {};
const DEMO_ENTRY = "Nasi lemak, five ringgit, cash";

type DockDemo = { cards: Job[]; held?: Job };

/**
 * Development only: `?dock-demo=<state>` renders the dock with one capture card in that state, with no capture, for
 * screenshots: `uploading`, `transcribing`, `understanding`, `filing`, `saving`, `routed` ("Saving to Money",
 * still working), `unfilled` (routed, then its details could not be filled in). `held` opens the held-entry drawer
 * (HeldCaptureDrawer) on a made-up entry with one place offered, `held-long` on one with two places and enough
 * columns to scroll, and `held-missing` on the voice agent's question about a missing amount; tapping an app, Save
 * and Discard there fail (the capture does not exist), which is fine for looking at it.
 */
function useDockDemo(): DockDemo | null {
  const search = useSyncExternalStore(
    noSubscribe,
    () => (process.env.NODE_ENV === "development" ? window.location.search : ""),
    () => "",
  );
  const mode = new URLSearchParams(search).get("dock-demo");
  if (!mode) return null;
  const detail = { table: "Expenses", app: "Money" };
  const card = (c: Partial<Job>): DockDemo => ({ cards: [{ key: "demo-c", kind: "voice", heard: DEMO_ENTRY, state: "thinking", createdAt: 0, ...c }] });
  switch (mode) {
    case "uploading":
      return card({ state: "sending", heard: "" });
    case "transcribing":
      return card({ stage: "transcribing", heard: "" });
    case "understanding":
      return card({ stage: "understanding" });
    case "filing":
      return card({ stage: "filing", stageDetail: detail });
    case "saving":
      return card({ stage: "saving", stageDetail: detail });
    case "routed":
      return card({ stage: "routed", stageDetail: { ...detail, appSlug: "money" } });
    case "unfilled":
      return card({ state: "failed", needs: "details", error: NEEDS_NOTICE });
    case "held":
    case "held-long":
    case "held-missing":
      return { cards: [], held: demoHeld(mode) };
    default:
      return null;
  }
}

/** A held capture for `?dock-demo=held` / `held-long` / `held-missing`, shaped like GET /api/captures/:id. */
function demoHeld(mode: "held" | "held-long" | "held-missing"): Job {
  const long = mode === "held-long";
  const heard = "Saved firing it on nasi lemak today.";
  const field = (key: string, label: string, type: Field["type"], options: Field["options"] = {}): Field => ({
    id: `demo-${key}`,
    tenantId: "demo",
    collectionId: "demo-expenses",
    key,
    label,
    type,
    required: false,
    options,
    description: "",
    position: 0,
  });
  const fields = [
    field("item", "Item", "text"),
    field("amount", "Amount", "currency", { currency: "MYR" }),
    field("category", "Category", "select", { choices: ["Food", "Transport", "Bills"].map((c) => ({ value: c, label: c })) }),
    field("note", "Note", "text"),
    ...(long
      ? [field("date", "Date", "date"), field("paid_with", "Paid with", "text"), field("shared", "Split with friends", "boolean"), field("place", "Place", "text"), field("tags", "Tags", "text")]
      : []),
  ];
  const entry: Record<string, unknown> = {
    item: "nasi lemak",
    amount: null,
    category: "Food",
    note: long ? "Saved firing it, and the sambal was extra spicy today so I asked for a second packet to take home for dinner later" : "Saved firing it",
    ...(long ? { date: "2026-10-13", paid_with: "cash", shared: false, place: "Kampung Baru stall", tags: null } : {}),
  };
  const suggestions = long
    ? [
        { collectionId: "demo-expenses", label: "Expenses", appName: "Money", probability: 0.55, entries: [entry] },
        { collectionId: "demo-meals", label: "Meals", appName: "Food diary", probability: 0.45, entries: [{ item: "nasi lemak", note: "Saved firing it" }] },
      ]
    : // One place the pipeline was unsure of, as most real held captures are.
      [{ collectionId: "demo-expenses", label: "Expenses", appName: "Money", probability: 0.4, entries: [entry] }];
  // The voice agent's hold on a known table, waiting on the amount (agent/db/write.ts recordClarification).
  const decision =
    mode === "held-missing"
      ? { agent: true, reason: "missing_fields", missing: ["amount"], question: "How much was it?", candidateKeys: ["t0"], alternatives: [{ collectionId: "demo-expenses", tableKey: "t0", table: "Expenses", app: "Money", probability: 0.92 }] }
      : { suggestions };
  // Every table of the person's apps ("Another app…"); Work has two, so they show under its name.
  const place = (collectionId: string, label: string, appName: string, appSlug: string, appIcon: string | null = null) => ({ collectionId, label, appId: `demo-${appSlug}`, appName, appSlug, appIcon, appIconColor: null });
  const places = [
    place("demo-expenses", "Expenses", "Money", "money"),
    place("demo-meals", "Meals", "Food diary", "food-diary"),
    place("demo-workouts", "Workouts", "Fitness", "fitness"),
    place("demo-tasks", "Tasks", "Work", "work"),
    place("demo-meetings", "Meetings", "Work", "work"),
    place("demo-reading", "Reading", "Reading", "reading"),
  ];
  const capture: CaptureDTO = {
    id: "demo-held",
    tenantId: "demo",
    kind: "voice",
    mediaKey: null,
    transcript: heard,
    decision,
    extraction: {},
    entries: [entry],
    confidence: 0.5,
    status: "needs_confirmation",
    stage: null,
    stageDetail: null,
    collectionId: "demo-expenses",
    recordIds: [],
    error: null,
    timings: {},
    clientKey: null,
    appId: null,
    userId: null,
    attempts: 0,
    updatedAt: new Date(0).toISOString(),
    createdAt: new Date(0).toISOString(),
  };
  return {
    key: "demo-held",
    kind: "voice",
    heard,
    state: "thinking",
    captureId: capture.id,
    held: true,
    createdAt: 0,
    result: {
      capture,
      collection: { id: "demo-expenses", key: "expenses", label: "Expenses", appSlug: "money", appName: "Money", fields },
      suggestionFields: { "demo-meals": [field("item", "Item", "text"), field("note", "Note", "text")] },
      places,
    },
  };
}

/**
 * A capture as a small card: what was heard, and one status row (LatticeLoader) that names
 * the step being worked on, then resolves into a tick. Once ticked it flies into its app and
 * calls `onBinned`.
 */
function JobCard({ job, reduce, onBinned, onDismiss, settling }: { job: Job; reduce: boolean; onBinned: () => void; onDismiss: () => void; settling: boolean }) {
  const card = useRef<HTMLDivElement>(null);
  // The step the server is really on, in words ("Understanding what you want", "Choosing where to save").
  const step = stepLabel(job.stage, job.stageDetail);
  const latest = useRef({ onBinned, onDismiss });
  useEffect(() => {
    latest.current = { onBinned, onDismiss };
  });

  const filed = job.state === "filed";
  const failed = job.state === "failed";
  const unsaved = unsavedOf(job);
  // Routed: the app is known from the step before the entry is saved (and before the result exists).
  const slug = job.result?.collection?.appSlug ?? job.stageDetail?.appSlug ?? undefined;
  // Still on its way to the server: kept in the outbox, so it is safe to close the tab.
  const sendingLabel =
    job.waiting === "offline" ? "Waiting for a connection" : job.waiting === "limited" ? "Waiting to send" : job.waiting === "signed-out" ? "Sign in to send it" : job.kind === "voice" ? "Uploading" : "Sending";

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
      void animate(el, { x: dx }, { duration: FLY_S, ease: [0.45, 0, 0.55, 1] });
      void animate(el, { y: dy }, { duration: FLY_S, ease: [0.3, 0, 0.15, 1] });
      void animate(el, { scale: 0.16, opacity: [1, 1, 0] }, { duration: FLY_S, ease: [0.5, 0, 0.8, 0.6] }).then(() => {
        target?.animate([{ transform: "scale(1)" }, { transform: "scale(1.035)" }, { transform: "scale(1)" }], { duration: 420, easing: "ease-out" });
        latest.current.onBinned();
      });
    }, FILED_REST_MS);
    return () => clearTimeout(timer);
  }, [filed, slug, reduce]);

  // Failures stay long enough to read, then clear themselves; not while the drawer is settling it (the clock restarts
  // when the drawer closes without settling it).
  useEffect(() => {
    if (!failed || settling) return;
    const timer = setTimeout(() => latest.current.onDismiss(), FAILED_STAY_MS);
    return () => clearTimeout(timer);
  }, [failed, settling]);

  const fields = job.result?.collection?.fields ?? [];
  const names = (job.result?.capture.entries ?? []).map((e) => rowName(fields, e));
  // Only once saved: the table it is in.
  const home = job.result?.collection?.label ?? null;
  const title = filed && names.length ? (names.length > 1 ? `${names.length} entries: ${names.join(", ")}` : names[0]) : job.heard ? `“${job.heard}”` : filed ? "Saved" : null;

  return (
    <div ref={card} data-capture-card className="pointer-events-auto flex w-full items-start gap-3 rounded-lg border border-line bg-bg px-5 py-4 shadow-[0_12px_32px_-20px_rgb(0_0_0/0.25)]">
      <div className="min-w-0 flex-1 space-y-2.5">
        {title && <p className="truncate text-sm text-ink">{title}</p>}
        <div className="overflow-hidden text-ink-2">
          <LatticeLoader
            status={filed ? "done" : failed ? "error" : "working"}
            label={job.state === "sending" ? sendingLabel : step}
            // A spoken change made (held-reason.ts `changed`) says which table it changed, not that something was added.
            doneLabel={job.result?.changed ? `Changed in ${job.result.changed.table}` : home ? `Saved to ${home}` : "Saved"}
            // Ended without a save, as its Notifications row says it (unsavedOf): what it waits on the person for
            // ("Choose where to save", in amber), "Discarded" (quiet), else "Couldn't save" (red).
            errorLabel={unsaved.text}
            showTimer={!filed && !failed}
            pattern="orbit"
            cellSize={4}
            gap={2}
            fontSize={13}
            // The loader sets its size through a class the Tailwind scanner misses (it abuts a template expression), so set it here too.
            className="text-[13px]"
            doneColor="var(--color-ok)"
            errorColor={UNSAVED_COLOR[unsaved.state]}
          />
        </div>
        {failed && job.error && job.error !== unsaved.text && <p className="text-xs leading-relaxed text-ink-2">{job.error}</p>}
        {job.late && (filed || failed) && <p className="text-xs text-ink-3">While you were away</p>}
        {/* Over the rate limit: the server's own words say how long (src/lib/rate-limit-core.ts). */}
        {job.waiting === "limited" && job.error && <p className="text-xs leading-relaxed text-ink-2">{job.error}</p>}
        {job.waiting && <p className="text-xs leading-relaxed text-ink-3">Kept on this device; it is sent as soon as it can be.</p>}
      </div>
      {(failed || job.waiting) && (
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
