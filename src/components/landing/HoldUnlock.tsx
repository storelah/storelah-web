"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import CodeSlots, { type CodeSlotsStatus } from "@/components/reactbits/CodeSlots";
import { authClient } from "@/lib/auth-client";
import { gateHref, nextOrApps } from "@/lib/next-path";
import { PRERELEASE_CODE_LENGTH } from "@/lib/prerelease";

/** How long the wordmark must be held before the code box opens. */
const HOLD_MS = 3000;
/** Where the sphere (the "o") sits in the wordmark: its centre as a share of the image (public/brand/storelah-wordmark.svg). */
const SPHERE = { x: "32.6%", y: "54.8%" };
const RING_R = 15;
const RING_C = 2 * Math.PI * RING_R;
const BRAND = "#2f5bea";
const SLOT_GAP = 8;

/**
 * The landing header's wordmark, with a hidden way past the waitlist for people who were given the pre-release code.
 * Press and hold it: a blue ring fills around the sphere and a glow blooms out of it; at 3 s the code box opens. Let go
 * earlier and it all settles back. Right code: Google sign-in, then straight into the app (src/lib/prerelease-pass.ts):
 * to the page that sent them here (`?next=`, from the app's gate, src/lib/next-path.ts), else their apps.
 *
 * It is a real button, not an image: a long press on iOS must not open the image callout, select the word or lift a
 * drag preview, so the button has no touch callout, no text selection and no double-tap zoom (touch-action:
 * manipulation), the image inside takes no pointer events and cannot be dragged, and the context menu is suppressed.
 * Holding Enter or Space works the same from a keyboard.
 */
export function HoldUnlock() {
  const [phase, setPhase] = useState<"idle" | "holding" | "open">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const hold = () => {
    stop();
    setPhase("holding");
    timer.current = setTimeout(() => {
      timer.current = null;
      navigator.vibrate?.(12);
      setPhase("open");
    }, HOLD_MS);
  };
  const cancel = () => {
    stop();
    setPhase((p) => (p === "holding" ? "idle" : p));
  };
  useEffect(() => stop, []);

  const holding = phase === "holding";
  const open = phase === "open";
  // Holding: everything moves over the full 3 s. Letting go: it settles back quickly.
  const slow = `${HOLD_MS}ms cubic-bezier(0.25, 0.6, 0.3, 1)`;
  const back = "280ms cubic-bezier(0.22, 1, 0.36, 1)";

  return (
    <>
      <button
        type="button"
        aria-label="storelah. Press and hold for early access"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="relative isolate inline-block cursor-default touch-manipulation select-none rounded-md outline-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none] [-webkit-user-select:none] focus-visible:ring-4 focus-visible:ring-[#2f5bea]/25"
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          hold();
        }}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
            e.preventDefault();
            hold();
          }
        }}
        onKeyUp={(e) => (e.key === "Enter" || e.key === " ") && cancel()}
        onBlur={cancel}
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
      >
        {/* The glow, blooming out of the sphere; on opening it flares once and fades. */}
        <span
          aria-hidden
          className="pointer-events-none absolute -z-10 size-[18px] rounded-full motion-reduce:hidden"
          style={{
            left: SPHERE.x,
            top: SPHERE.y,
            background: `radial-gradient(circle, ${BRAND}8c 0%, ${BRAND}33 45%, ${BRAND}00 70%)`,
            transform: `translate(-50%, -50%) scale(${open ? 14 : holding ? 7 : 0.5})`,
            opacity: open ? 0 : holding ? 1 : 0,
            transition: `transform ${open ? "600ms cubic-bezier(0.22, 1, 0.36, 1)" : holding ? slow : back}, opacity ${open ? "600ms ease-out" : holding ? slow : back}`,
          }}
        />
        {/* The progress ring around the sphere: full at 3 s. */}
        <svg
          aria-hidden
          width={RING_R * 2 + 4}
          height={RING_R * 2 + 4}
          className="pointer-events-none absolute -rotate-90"
          style={{ left: SPHERE.x, top: SPHERE.y, translate: "-50% -50%", opacity: holding ? 1 : 0, transition: `opacity ${holding ? "200ms" : "280ms"} ease-out` }}
        >
          <circle cx={RING_R + 2} cy={RING_R + 2} r={RING_R} fill="none" stroke={`${BRAND}26`} strokeWidth={2} />
          <circle
            cx={RING_R + 2}
            cy={RING_R + 2}
            r={RING_R}
            fill="none"
            stroke={BRAND}
            strokeWidth={2}
            strokeLinecap="round"
            strokeDasharray={RING_C}
            strokeDashoffset={holding ? 0 : RING_C}
            style={{ transition: `stroke-dashoffset ${holding ? `${HOLD_MS}ms linear` : back}` }}
          />
        </svg>
        {/* Named by the button; inert to the touch so iOS never treats a long press as one on an image. */}
        <Image
          src="/brand/storelah-wordmark.svg"
          alt=""
          width={101}
          height={20}
          priority
          draggable={false}
          className="pointer-events-none h-5 w-auto select-none [-webkit-touch-callout:none] [-webkit-user-select:none] motion-reduce:!transform-none"
          style={{ transform: `scale(${holding ? 0.94 : 1})`, transformOrigin: `${SPHERE.x} ${SPHERE.y}`, transition: `transform ${holding ? slow : back}` }}
        />
      </button>
      {open && <UnlockDialog onClose={() => setPhase("idle")} />}
    </>
  );
}

/** The code box: six digits; the right code goes on to Google sign-in (or straight in when already signed in). */
function UnlockDialog({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<CodeSlotsStatus>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  // Six slots must fit a 320px phone: the box is the screen less 16px gutters, less its own 20px padding.
  const [slot, setSlot] = useState(44);
  useEffect(() => {
    const fit = () => setSlot(Math.max(32, Math.min(44, Math.floor((window.innerWidth - 32 - 40 - 5 * SLOT_GAP) / PRERELEASE_CODE_LENGTH))));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  const router = useRouter();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function submit(value: string) {
    if (value.length !== PRERELEASE_CODE_LENGTH || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/prerelease/pass", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: value }) });
      const json = (await res.json().catch(() => ({}))) as { next?: string; error?: string };
      if (!res.ok) throw new Error(json.error ?? "That code isn't right.");
      setStatus("success");
      // Back to the page the app's gate sent them from, else their apps.
      const next = new URLSearchParams(window.location.search).get("next");
      const to = nextOrApps(next);
      if (json.next === "signin") {
        setMessage("Opening Google");
        // Resolves with an error instead of throwing when sign-in cannot start: shown, and the box can be used again.
        // Cancelled or failed at Google: back here, keeping `next`, with a plain message (SignInNotice).
        const { error } = await authClient.signIn.social({
          provider: "google",
          callbackURL: `/api/prerelease/claim?next=${encodeURIComponent(to)}`,
          errorCallbackURL: gateHref(next),
        });
        if (error) throw new Error(error.message || "Google sign-in could not start. Try again.");
      } else {
        setMessage("Opening storelah");
        router.push(to);
      }
    } catch (e) {
      setStatus("error");
      setMessage((e as Error).message);
      setCode("");
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 grid place-items-center bg-[#0a0a0a]/30 px-4 backdrop-blur-sm"
      onClick={() => !busy && onClose()}
    >
      <div
        className="enter w-full max-w-sm rounded-[28px] border border-[#e6e6e9] bg-white px-5 pb-7 pt-9 text-center shadow-[0_30px_80px_-30px_rgb(10_10_10/0.45)] sm:px-8"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="text-[1.75rem] font-bold leading-[1.05] tracking-[-0.045em] text-ink">
          Early access
        </h2>
        <p className="mt-2 text-[15px] text-ink-2">Enter your {PRERELEASE_CODE_LENGTH}-digit code.</p>
        <div className="mt-7 flex justify-center">
          <CodeSlots
            length={PRERELEASE_CODE_LENGTH}
            value={code}
            onChange={(v) => {
              setCode(v.replace(/\D/g, ""));
              if (status !== "idle") setStatus("idle");
            }}
            onComplete={submit}
            status={status}
            disabled={busy}
            autoFocus
            accentColor="#f6f6f7"
            inkColor="#0a0a0a"
            slotColor="#f6f6f7"
            digitColor="#0a0a0a"
            slotSize={slot}
            gap={SLOT_GAP}
            radius={14}
            ariaLabel="Early access code"
          />
        </div>
        <p role="status" className={`mt-5 min-h-5 text-[13px] ${status === "error" ? "text-[#b91c1c]" : "text-ink-3"}`}>
          {message}
        </p>
      </div>
    </div>
  );
}
