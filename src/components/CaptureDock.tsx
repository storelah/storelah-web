"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, Mic01Icon, TextFontIcon } from "@hugeicons/core-free-icons";
import { rowName, type CaptureResponse } from "@/components/CaptureResult";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import { cx } from "@/components/ui";
import { useGate } from "@/components/auth/AccessGate";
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

/**
 * One capture on its way: thinking -> filed (ticked, then binned into its app), or -> failed.
 * Nothing is ever held for confirmation.
 */
type Job = {
  id: number;
  kind: "voice" | "text";
  /** What was said, as the speech-to-text model heard it (empty until the server sends it). */
  heard: string;
  state: "thinking" | "filed" | "failed";
  result?: CaptureResponse;
  error?: string;
};

type Phase = "idle" | "recording";

/**
 * The floating record button, used on the apps grid and inside every app.
 *
 *  - `appId` given: the entry is routed among that app's tables.
 *  - no `appId` (the apps grid): the decision model picks the app as well.
 *
 * It is a large round microphone that has to be HELD. Recording starts on press; a press
 * released within a quarter of a second is a tap: its recording is discarded unsent and
 * the icon shakes. Past that the page blurs and a waveform shows the voice; no words are shown until the
 * speech-to-text model has returned them. Releasing hands the audio to the backend and the
 * page comes back at once, so the user can carry on or record the next entry. Each
 * capture shows a small status card (LatticeLoader) stacked at the right of the screen,
 * out of the way; when it is filed the card is ticked and flies
 * into its app (any element with a matching `data-bin-target="<app slug>"`), and the
 * page data is refreshed.
 *
 * It is rendered once, by the layout (DockHost in DockSlot.tsx). On a phone it is the raised button in the middle of
 * the tab bar on every page; from sm up it floats at the bottom centre of the content, and only when `desktop` is set
 * (a page asked for it with <DockSlot />).
 */
export function CaptureDock({ appId, desktop }: { appId?: string; desktop?: boolean }) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [phase, setPhaseState] = useState<Phase>("idle");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  // A visitor sees the button but is asked to sign in (and for the pre-release code) instead of recording (AccessGate).
  const gate = useGate();
  const [text, setText] = useState("");
  /** Bumped on every tap, to replay the icon's shake. */
  const [shake, setShake] = useState(0);

  const phaseRef = useRef<Phase>("idle");
  const recorder = useRef<Recorder | null>(null);
  const opening = useRef<Promise<Recorder> | null>(null);
  /** The last second or so of input levels, for the waveform. */
  const levels = useRef<number[]>([]);
  const held = useRef(false);
  const startedAt = useRef(0);
  const frame = useRef(0);
  const nextId = useRef(0);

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

  // The microphone is opened ahead of the press (hover, focus, after a recording) so recording starts at once.
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && releaseMicrophone();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      releaseMicrophone();
    };
  }, []);

  const patch = (id: number, next: Partial<Job>) => setJobs((all) => all.map((j) => (j.id === id ? { ...j, ...next } : j)));
  const drop = (id: number) => setJobs((all) => all.filter((j) => j.id !== id));

  /** Fire-and-forget upload: the UI never waits on it. The reply is a stream: the transcript first, then the result. */
  function submit(body: FormData | string, kind: Job["kind"], heard: string) {
    const id = ++nextId.current;
    setJobs((all) => [...all, { id, kind, heard, state: "thinking" }]);
    const finish = (json: CaptureResponse, said: string) => {
      if (json.capture.status === "saved") patch(id, { state: "filed", result: json, heard: said });
      else patch(id, { state: "failed", heard: said, error: json.capture.error ?? "This was not saved." });
    };
    (async () => {
      const res = await fetch("/api/capture", { method: "POST", headers: typeof body === "string" ? { "content-type": "application/json" } : undefined, body });
      if (!res.ok || !res.body) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error ?? "Something went wrong.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffered = "";
      let said = heard;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffered += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffered.indexOf("\n")) >= 0) {
          const line = buffered.slice(0, nl).trim();
          buffered = buffered.slice(nl + 1);
          if (!line) continue;
          const event = JSON.parse(line) as { type: string; text?: string; error?: string } & Partial<CaptureResponse>;
          if (event.type === "transcript") {
            said = event.text ?? "";
            patch(id, { heard: said });
          } else if (event.type === "result" && event.capture) {
            finish(event as CaptureResponse, event.capture.transcript || said);
          } else if (event.type === "error") {
            throw new Error(event.error ?? "Something went wrong.");
          }
        }
      }
    })().catch((e: Error) => patch(id, { state: "failed", error: e.message }));
  }

  /** Press: recording starts at once. Whether it is kept is decided on release. */
  async function press() {
    if (gate.locked) return gate.ask();
    if (held.current) return;
    held.current = true;
    setPhase("recording");
    setNote(null);
    startedAt.current = performance.now();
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
    const heldFor = performance.now() - startedAt.current;
    setPhase("idle");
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
    const form = new FormData();
    form.append("audio", blob, "capture.wav");
    if (appId) form.append("appId", appId);
    submit(form, "voice", "");
  }

  function sendText(e: FormEvent) {
    e.preventDefault();
    if (gate.locked) return gate.ask();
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
    // Not asked for on a computer screen: display none from sm up hides every layer, while the phone keeps its button.
    <div className={cx("contents", !desktop && "sm:hidden")}>

      <AnimatePresence>
        {/* While recording: the page blurs and steps back. Plain CSS, so it appears at once. */}
        {recording && (
          <motion.div
            key="veil"
            aria-hidden
            className="fixed inset-0 z-40 overflow-hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.15, delay: 0 } }}
            // Appears a beat after the press, so a tap never flashes it.
            transition={{ duration: 0.2, delay: TAP_MS / 1000 }}
          >
            <div className="absolute inset-0 bg-bg/70 backdrop-blur-xl" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Captures being worked on: stacked at the right, out of the way, so the page stays usable. */}
      {/* On a phone everything sits above the tab bar and its raised button (MobileTabBar). */}
      <div className="pointer-events-none fixed bottom-[calc(7.5rem+env(safe-area-inset-bottom))] right-4 z-50 flex flex-col items-end gap-3 sm:bottom-10 sm:right-6">
        <AnimatePresence mode="popLayout">
          {jobs.map((job) => (
              <motion.div key={job.id} layout initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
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
            ))}
        </AnimatePresence>
      </div>

      {/* Phone: the button sits in the middle slot of the floating tab bar (MobileTabBar: 4rem tall, lifted by the
          home-indicator inset or 12px), 4px above its bottom edge so it is centred in it. From sm up it centres on the
          content beside the sidebar (--sidebar-w, set by AppShell) and slides along when the sidebar opens or closes. */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+4px)] z-50 flex flex-col items-center gap-4 px-4 transition-[left] duration-300 ease-out sm:bottom-10 sm:left-[var(--sidebar-w,0px)] sm:pb-[env(safe-area-inset-bottom)]">
        <AnimatePresence mode="popLayout">
          {recording && (
            // The voice as it is heard: a waveform from the microphone level. No words are shown here, because the
            // only transcript that counts is the one the speech-to-text model returns after release.
            <motion.div key="wave" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} className="flex flex-col items-center gap-4 pb-6">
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
              <motion.div key="mic" className="relative" style={{ scale: pulse }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <motion.button
                  type="button"
                  aria-label="Hold to record"
                  aria-pressed={recording}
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
                  animate={{ scale: pressed && !reduce ? ARMED_SCALE : 1 }}
                  transition={{ type: "spring", stiffness: 420, damping: 26 }}
                  className="relative block h-14 w-14 touch-none select-none rounded-full outline-none focus-visible:ring-4 focus-visible:ring-line-strong sm:h-22 sm:w-22 sm:focus-visible:ring-surface-2"
                  style={{ WebkitTouchCallout: "none" }}
                >
                  {/* Phone: always the solid black disc in the middle of the tab bar, with a soft shadow. */}
                  <span
                    className={cx(
                      "absolute inset-0 flex items-center justify-center rounded-full border transition-colors max-sm:border-ink max-sm:bg-ink max-sm:text-bg max-sm:shadow-[0_6px_16px_-6px_rgb(0_0_0_/_0.4)]",
                      recording ? "border-ink bg-ink text-bg" : "border-line bg-bg text-ink",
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
              pressed && "pointer-events-none opacity-0",
            )}
          >
            <HugeiconsIcon icon={typing ? Cancel01Icon : TextFontIcon} size={20} strokeWidth={1.8} className="max-sm:size-4" />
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
    <div ref={card} data-capture-card className="pointer-events-auto flex w-[min(20rem,calc(100vw-2rem))] items-start gap-3 rounded-[var(--radius-lg)] border border-line bg-bg px-5 py-4">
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
