"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, Mic01Icon, TextFontIcon } from "@hugeicons/core-free-icons";
import { CaptureResult, rowName, type CaptureResponse } from "@/components/CaptureResult";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import { cx } from "@/components/ui";
import { startLiveTranscript, type LiveTranscript } from "@/lib/audio/live-transcript";
import { startRecording, type Recorder } from "@/lib/audio/recorder";

/** The WebGL mesh gradient (Paper Shaders). Loaded on its own so it never weighs on the first paint. */
const loadMesh = () => import("@paper-design/shaders-react").then((m) => m.MeshGradient);
const MeshGradient = dynamic(loadMesh, { ssr: false });

/** Colour spots of the recording backdrop: the ring's own colours, softened. The same in every app. */
const MESH = ["#ffd3da", "#ffe6bd", "#c4f5db", "#bfe9ff", "#d9d0ff", "#ffffff"];
/** The button must be held this long, and grow to its full size, before recording starts. A tap does nothing. */
const ARM_MS = 500;
/** The microphone is opened this far into the hold, so it is ready by the time recording starts but a tap never touches it. */
const WARM_MS = 180;
/** How much the button grows while it is held. */
const ARMED_SCALE = 1.45;
/** Recordings shorter than this (after arming) are discarded as a slip. */
const MIN_SPEECH_MS = 300;
/** Glow opacity at rest. */
const IDLE_GLOW = 0.25;
const RING = "conic-gradient(from var(--ring-angle), #ff5f6d, #ffc371, #47e891, #2ec5ff, #8f6bff, #ff5f6d)";
/** How long the ticked card rests before it flies to its app, and how long a failure stays up. */
const FILED_REST_MS = 900;
const FAILED_STAY_MS = 8000;

/**
 * One capture on its way: thinking -> filed (ticked, then binned into its app),
 * or -> confirm (the user checks the fields first), or -> failed.
 */
type Job = {
  id: number;
  kind: "voice" | "text";
  /** What was said: the live preview at first, the server's transcript once it is known. */
  heard: string;
  state: "thinking" | "confirm" | "filed" | "failed";
  result?: CaptureResponse;
  error?: string;
};

type Phase = "idle" | "arming" | "recording";

/**
 * The floating record button, used on the apps grid and inside every app.
 *
 *  - `appId` given: the entry is routed among that app's tables.
 *  - no `appId` (the apps grid): the decision model picks the app as well.
 *
 * It is a large round microphone that has to be HELD: on press it grows for half a
 * second, and only when it has reached full size does recording start. A tap just
 * springs back. While recording, the page blurs behind a mesh gradient and the words
 * appear live. Releasing hands the audio to the backend and the page comes back at
 * once, so the next entry can be recorded straight away. Each capture then shows a
 * small status card above the button; when it is filed the card is ticked and flies
 * into its app (any element with a matching `data-bin-target="<app slug>"`), and the
 * page data is refreshed.
 */
export function CaptureDock({ appId }: { appId?: string }) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [phase, setPhaseState] = useState<Phase>("idle");
  const [live, setLive] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");

  const phaseRef = useRef<Phase>("idle");
  const recorder = useRef<Recorder | null>(null);
  const warming = useRef<Promise<Recorder> | null>(null);
  const transcript = useRef<LiveTranscript | null>(null);
  const liveText = useRef("");
  const held = useRef(false);
  const startedAt = useRef(0);
  const frame = useRef(0);
  const warmTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const armTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const nextId = useRef(0);

  // Glow behind the ring and the mesh behind the page follow the voice; set straight from the audio loop, no re-renders.
  const glowOpacity = useMotionValue(IDLE_GLOW);
  const glowScale = useMotionValue(1);
  const meshScale = useMotionValue(1);

  const recording = phase === "recording";
  const pressed = phase !== "idle";
  const confirming = jobs.some((j) => j.state === "confirm");

  // Fetch the gradient code ahead of the first hold.
  useEffect(() => {
    void loadMesh();
  }, []);

  function setPhase(next: Phase) {
    phaseRef.current = next;
    setPhaseState(next);
  }

  function tick() {
    const rec = recorder.current;
    if (!rec) return;
    const l = rec.level();
    glowOpacity.set(0.4 + l * 0.55);
    glowScale.set(1 + l * 0.2);
    meshScale.set(1.04 + l * 0.08);
    frame.current = requestAnimationFrame(tick);
  }

  function stopLoop() {
    cancelAnimationFrame(frame.current);
    glowOpacity.set(IDLE_GLOW);
    glowScale.set(1);
    meshScale.set(1);
  }

  const patch = (id: number, next: Partial<Job>) => setJobs((all) => all.map((j) => (j.id === id ? { ...j, ...next } : j)));
  const drop = (id: number) => setJobs((all) => all.filter((j) => j.id !== id));

  /** Fire-and-forget upload: the UI never waits on it. */
  function submit(body: FormData | string, kind: Job["kind"], heard: string) {
    const id = ++nextId.current;
    setJobs((all) => [...all, { id, kind, heard, state: "thinking" }]);
    fetch("/api/capture", { method: "POST", headers: typeof body === "string" ? { "content-type": "application/json" } : undefined, body })
      .then(async (res) => {
        const json = (await res.json()) as CaptureResponse & { error?: string };
        if (!res.ok) throw new Error(json.error ?? "Something went wrong.");
        const said = json.capture.transcript || heard;
        if (json.capture.status === "saved") patch(id, { state: "filed", result: json, heard: said });
        else if (json.capture.status === "needs_confirmation") patch(id, { state: "confirm", result: json, heard: said });
        else patch(id, { state: "failed", heard: said, error: json.capture.error ?? "This was not saved." });
      })
      .catch((e: Error) => patch(id, { state: "failed", error: e.message }));
  }

  /** Press: the button starts to grow. Nothing is recorded yet. */
  function press() {
    if (held.current) return;
    held.current = true;
    setPhase("arming");
    setNote(null);
    setLive("");
    liveText.current = "";
    warming.current = null;
    warmTimer.current = setTimeout(() => {
      warming.current = startRecording();
      warming.current.catch(() => undefined); // surfaced in arm()
    }, WARM_MS);
    armTimer.current = setTimeout(() => void arm(), ARM_MS);
  }

  /** The hold has lasted and the button is at full size: recording starts. */
  async function arm() {
    if (!held.current) return;
    setPhase("recording");
    navigator.vibrate?.(14);
    let rec: Recorder;
    try {
      rec = await (warming.current ?? startRecording());
    } catch (e) {
      held.current = false;
      setPhase("idle");
      setNote(`Microphone unavailable: ${(e as Error).message}`);
      return;
    }
    // Let go while the microphone was still opening: throw it away.
    if (!held.current) {
      rec.cancel();
      return;
    }
    recorder.current = rec;
    transcript.current = startLiveTranscript((words) => {
      liveText.current = words;
      setLive(words);
    });
    startedAt.current = performance.now();
    tick();
  }

  async function release() {
    if (!held.current) return;
    held.current = false;
    clearTimeout(warmTimer.current);
    clearTimeout(armTimer.current);

    // Let go before the button finished growing: a tap. Nothing happens, bar a hint.
    if (phaseRef.current === "arming") {
      void warming.current?.then((r) => r.cancel()).catch(() => undefined);
      warming.current = null;
      setPhase("idle");
      setNote("Hold to talk");
      return;
    }

    setPhase("idle");
    stopLoop();
    transcript.current?.stop();
    transcript.current = null;
    const rec = recorder.current;
    recorder.current = null;
    const heard = liveText.current;
    setLive("");
    if (!rec) return; // the microphone never opened in time; arm() discards it when it does
    navigator.vibrate?.([8, 40, 8]);
    if (performance.now() - startedAt.current < MIN_SPEECH_MS) {
      rec.cancel();
      setNote("Keep holding while you talk");
      return;
    }
    let blob: Blob;
    try {
      blob = await rec.stop();
    } catch (e) {
      setNote(`Not saved: ${(e as Error).message}`);
      return;
    }
    const form = new FormData();
    form.append("audio", blob, "capture.wav");
    if (appId) form.append("appId", appId);
    submit(form, "voice", heard);
  }

  function sendText(e: FormEvent) {
    e.preventDefault();
    const said = text.trim();
    if (!said) return;
    submit(JSON.stringify({ text: said, appId }), "text", said);
    setText("");
  }

  // Hints clear themselves.
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 3500);
    return () => clearTimeout(timer);
  }, [note]);

  return (
    // display: contents, so a parent's spacing utilities (space-y-*) cannot put margins on the fixed layers below.
    <div className="contents">
      {/* Keeps the end of the page clear of the floating button. */}
      <div aria-hidden className="h-52" />

      <AnimatePresence>
        {/* While recording: the page blurs, and a mesh gradient flows over it. */}
        {recording && (
          <motion.div
            key="veil"
            aria-hidden
            className="fixed inset-0 z-40 overflow-hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            <div className="absolute inset-0 bg-bg/40 backdrop-blur-xl" />
            <motion.div className="absolute inset-0 opacity-85" style={{ scale: meshScale }}>
              <MeshGradient colors={MESH} distortion={0.85} swirl={0.3} speed={reduce ? 0 : 0.55} grainOverlay={0.03} width="100%" height="100%" />
            </motion.div>
          </motion.div>
        )}
        {/* While an entry waits for the user's check, the page steps back so the fields have the focus. */}
        {confirming && !recording && (
          <motion.div key="dim" aria-hidden className="fixed inset-0 z-40 bg-bg/70 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
        )}
      </AnimatePresence>

      <div className="pointer-events-none fixed inset-x-0 bottom-10 z-50 flex flex-col items-center gap-4 px-4 pb-[env(safe-area-inset-bottom)]">
        <AnimatePresence mode="popLayout">
          {recording ? (
            // The words as they are spoken. Anchored to the bottom of a fixed area so long speech scrolls up and fades out.
            <motion.div
              key="live"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              className="flex h-[42vh] w-full max-w-2xl flex-col justify-end gap-4 overflow-hidden pb-10 [mask-image:linear-gradient(to_bottom,transparent,black_28%)]"
              aria-live="polite"
            >
              <p className="text-center text-2xl leading-snug tracking-tight text-ink text-balance sm:text-4xl sm:leading-tight">
                {live || <span className="text-ink-3">Listening…</span>}
              </p>
              <p className="text-center text-sm text-ink-2">Release to save</p>
            </motion.div>
          ) : (
            jobs.map((job) =>
              job.state === "confirm" && job.result ? (
                <motion.div
                  key={job.id}
                  layout
                  initial={{ opacity: 0, y: 16, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="pointer-events-auto max-h-[min(64vh,38rem)] w-[min(44rem,calc(100vw-2rem))] overflow-y-auto rounded-[var(--radius-lg)]"
                >
                  <CaptureResult
                    result={job.result}
                    onChange={(r) => (r.capture.status === "confirmed" ? patch(job.id, { state: "filed", result: r }) : drop(job.id))}
                    onClose={() => drop(job.id)}
                  />
                </motion.div>
              ) : (
                <motion.div key={job.id} layout initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
                  <JobCard
                    job={job}
                    scope={appId ? "table" : "app"}
                    reduce={!!reduce}
                    onBinned={() => {
                      drop(job.id);
                      router.refresh(); // cards, charts and tables pick up the new entry
                    }}
                    onDismiss={() => drop(job.id)}
                  />
                </motion.div>
              ),
            )
          )}
          {!pressed && note && (
            <motion.div
              key="note"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              className="rounded-[var(--radius-pill)] border border-line bg-bg px-4 py-2 text-sm text-ink-2"
              aria-live="polite"
            >
              {note}
            </motion.div>
          )}
        </AnimatePresence>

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
              <motion.div key="mic" className="relative" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}>
                {/* Coloured glow behind the ring, swelling with the voice while recording. */}
                <motion.span
                  aria-hidden
                  className={cx("capture-ring absolute -inset-1 rounded-full blur-lg", recording && !reduce && "capture-ring-fast")}
                  style={{ background: RING, opacity: glowOpacity, scale: glowScale }}
                />
                <motion.button
                  type="button"
                  aria-label="Hold to record"
                  aria-pressed={recording}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    press();
                  }}
                  onPointerUp={() => void release()}
                  onPointerCancel={() => void release()}
                  onKeyDown={(e) => {
                    if ((e.key === " " || e.key === "Enter") && !e.repeat) {
                      e.preventDefault();
                      press();
                    }
                  }}
                  onKeyUp={(e) => {
                    if (e.key === " " || e.key === "Enter") void release();
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  // Held: grows steadily for exactly ARM_MS, so reaching full size and starting to record are the same moment.
                  // Let go: springs back.
                  animate={{ scale: pressed && !reduce ? ARMED_SCALE : 1 }}
                  transition={phase === "arming" ? { duration: ARM_MS / 1000, ease: [0.3, 0, 0.2, 1] } : { type: "spring", stiffness: 380, damping: 26 }}
                  className={cx(
                    "capture-ring relative block h-22 w-22 touch-none select-none rounded-full outline-none transition-[padding] duration-300 focus-visible:ring-4 focus-visible:ring-surface-2",
                    pressed ? "p-[3px]" : "p-[1.5px]",
                    recording && !reduce && "capture-ring-fast",
                  )}
                  style={{ background: RING, WebkitTouchCallout: "none" }}
                >
                  <span className={cx("flex h-full w-full items-center justify-center rounded-full bg-bg text-ink transition-colors duration-300", !pressed && "hover:bg-surface")}>
                    <HugeiconsIcon icon={Mic01Icon} size={32} strokeWidth={1.6} />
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
            className={cx(
              "absolute left-full top-1/2 ml-4 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-bg text-ink-2 transition hover:text-ink",
              pressed && "pointer-events-none opacity-0",
            )}
          >
            <HugeiconsIcon icon={typing ? Cancel01Icon : TextFontIcon} size={20} strokeWidth={1.8} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** The steps shown while a capture is being worked on, revealed on a rough schedule (it is a single request). */
function useThoughtSteps(job: Job, scope: "app" | "table") {
  const all = [
    ...(job.kind === "voice" ? [{ at: 0, text: "Listening back to what you said" }] : []),
    { at: job.kind === "voice" ? 700 : 0, text: scope === "app" ? "Deciding which app it belongs to" : "Deciding which table it belongs to" },
    { at: job.kind === "voice" ? 3000 : 2300, text: "Filling in the details" },
    { at: job.kind === "voice" ? 4600 : 3900, text: "Checking it" },
  ];
  const [shown, setShown] = useState(1);
  const count = all.length;
  const thinking = job.state === "thinking";
  useEffect(() => {
    if (!thinking) return;
    const timers = all.slice(1).map((s, i) => setTimeout(() => setShown((n) => Math.max(n, i + 2)), s.at));
    return () => timers.forEach(clearTimeout);
    // The schedule depends only on the kind of capture, fixed for the life of the job.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thinking, count]);
  return all.slice(0, shown).map((s) => s.text);
}

/**
 * A capture as a small card: what was heard, and one status row (LatticeLoader) that names
 * the step being worked on, then resolves into a tick. Once ticked it flies into its app and
 * calls `onBinned`.
 */
function JobCard({ job, scope, reduce, onBinned, onDismiss }: { job: Job; scope: "app" | "table"; reduce: boolean; onBinned: () => void; onDismiss: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const steps = useThoughtSteps(job, scope);
  const latest = useRef({ onBinned, onDismiss });
  useEffect(() => {
    latest.current = { onBinned, onDismiss };
  });

  const filed = job.state === "filed";
  const failed = job.state === "failed";
  const slug = job.result?.collection?.appSlug;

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

  // Failures stay long enough to read, then clear themselves.
  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => latest.current.onDismiss(), FAILED_STAY_MS);
    return () => clearTimeout(timer);
  }, [failed]);

  const fields = job.result?.collection?.fields ?? [];
  const names = (job.result?.capture.entries ?? []).map((e) => rowName(fields, e));
  const home = job.result?.collection ? `${job.result.collection.appName} › ${job.result.collection.label}` : null;
  const title = filed ? (names.length > 1 ? `${names.length} entries: ${names.join(", ")}` : (names[0] ?? "Saved")) : job.heard ? `“${job.heard}”` : null;

  return (
    <div ref={card} data-capture-card className="pointer-events-auto flex w-[min(24rem,calc(100vw-2rem))] items-start gap-3 rounded-[var(--radius-lg)] border border-line bg-bg px-5 py-4">
      <div className="min-w-0 flex-1 space-y-2.5">
        {title && <p className="truncate text-sm text-ink">{title}</p>}
        <div className="overflow-hidden text-ink-2">
          <LatticeLoader
            status={filed ? "done" : failed ? "error" : "working"}
            label={steps[steps.length - 1]}
            doneLabel={home ? `Filed in ${home}` : "Saved"}
            errorLabel="Not saved"
            showTimer={!filed && !failed}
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
      </div>
      {failed && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="-mr-1.5 -mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-3 transition hover:bg-surface hover:text-ink">
          <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={2} />
        </button>
      )}
    </div>
  );
}
