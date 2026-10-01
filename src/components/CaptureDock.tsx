"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import ThoughtLine from "@/components/reactbits/ThoughtLine";
import VoicePill from "@/components/reactbits/VoicePill";
import type { CaptureResponse } from "@/components/CaptureResult";
import { Button } from "@/components/ui";
import { startRecording, type Recorder } from "@/lib/audio/recorder";

const STEPS = ["Transcribing", "Deciding which table", "Extracting fields", "Validating"];

/**
 * Floating capture control: centred at the bottom, hides while scrolling down,
 * returns on scroll up. Voice through the VoicePill (tap to start, tap to stop,
 * slide left to cancel); a keyboard toggle reveals a text field.
 */
export function CaptureDock({ appId, onResult }: { appId?: string; onResult: (r: CaptureResponse) => void }) {
  const [hidden, setHidden] = useState(false);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<Recorder | null>(null);
  const lastY = useRef(0);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastY.current;
      if (y < 24) setHidden(false);
      else if (delta > 6) setHidden(true);
      else if (delta < -6) setHidden(false);
      lastY.current = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  async function send(body: FormData | string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/capture", { method: "POST", headers: typeof body === "string" ? { "content-type": "application/json" } : undefined, body });
      const json = (await res.json()) as CaptureResponse & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "failed");
      onResult(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onStart() {
    setError(null);
    try {
      recorder.current = await startRecording();
    } catch (e) {
      setError(`Microphone unavailable: ${(e as Error).message}`);
    }
  }

  async function onStop({ reason, duration }: { reason: string; duration: number }) {
    const rec = recorder.current;
    recorder.current = null;
    if (!rec) return;
    const blob = await rec.stop();
    if (reason === "cancel" || reason === "escape" || duration < 400) return;
    const form = new FormData();
    form.append("audio", blob, "capture.wav");
    if (appId) form.append("appId", appId);
    await send(form);
  }

  async function sendText(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const t = text;
    setText("");
    await send(JSON.stringify({ text: t, appId }));
  }

  return (
    <motion.div
      className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-4"
      animate={{ y: hidden && !busy ? 120 : 0, opacity: hidden && !busy ? 0 : 1 }}
      transition={{ type: "spring", stiffness: 300, damping: 30 }}
    >
      <div className="pointer-events-auto flex w-full max-w-xl flex-col items-center gap-2">
        <AnimatePresence>
          {(busy || error) && (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} className="rounded-[var(--radius-pill)] border border-line bg-bg px-4 py-2 text-sm">
              {busy ? <ThoughtLine working label="Capturing" steps={STEPS} color="#52525b" glyph="sparkle" collapsible={false} /> : <span className="text-bad">{error}</span>}
            </motion.div>
          )}
        </AnimatePresence>
        <div className="flex w-full items-center justify-center gap-2 rounded-[var(--radius-pill)] border border-line bg-bg/95 p-2 backdrop-blur">
          <AnimatePresence initial={false}>
            {typing && (
              <motion.form key="text" onSubmit={sendText} initial={{ width: 0, opacity: 0 }} animate={{ width: "100%", opacity: 1 }} exit={{ width: 0, opacity: 0 }} className="flex items-center gap-2 overflow-hidden">
                <input autoFocus className="input rounded-[var(--radius-pill)]" placeholder="nasi lemak, five ringgit, cash" value={text} onChange={(e) => setText(e.target.value)} disabled={busy} />
                <Button type="submit" size="sm" disabled={busy || !text.trim()}>
                  Send
                </Button>
              </motion.form>
            )}
          </AnimatePresence>
          <VoicePill mode="toggle" reactive="mic" slideToCancel={false} size={26} shape="pill" accentColor="#0a0a0a" iconColor="#ffffff" background="#0a0a0a" disabled={busy} onStart={onStart} onStop={onStop} ariaLabel="Record an entry" />
          <Button type="button" variant="ghost" size="sm" onClick={() => setTyping((v) => !v)} aria-label="Type instead" title="Type instead">
            {typing ? "×" : "Aa"}
          </Button>
        </div>
      </div>
    </motion.div>
  );
}
