"use client";

/**
 * A phone running the app's design itself: public/landing/phone.html, a copy of docs/design/expenses-template/poc.html
 * (the approved design of Expenses and To-do) plus the landing's demo additions and Expenses' setup revision under
 * review, its demos at its end, in a frame at the app's own 393 × 852 and scaled to the phone's width. The frame's hash
 * names the demo ("hero", "visuals", "setup", "todostory"); this side and the frame talk with postMessage, every
 * message stamped `storelah: 1`:
 *  - to the frame: `play` (the phone is on screen), `visible` (the share of the screen not cut off by the fold, so the
 *    demo keeps what matters inside it) and `step` (a story's step, from the page's scroll);
 *  - from it: `state` ("ready", and the demo's own moments such as "listening" or "saved" with `y`) and `figures` it
 *    read off its own screens; `onMessage` gets each one.
 * The frame takes no input and is hidden from assistive technology: the page around it says what it shows. It runs
 * sandboxed (scripts only, an opaque origin), so it can reach nothing of the page; messages are checked both ways by
 * their source. With reduced motion the demo itself holds still.
 */
import { useEffect, useRef } from "react";
import { Phone } from "@/components/landing/Phone";

/** The app's own screen, in CSS pixels. */
const SCREEN_W = 393;

export type DemoMessage = { state?: string; y?: number; figures?: Record<string, unknown> };

function post(frame: HTMLIFrameElement | null, message: Record<string, unknown>) {
  try {
    frame?.contentWindow?.postMessage({ storelah: 1, ...message }, "*");
  } catch {
    // Not loaded yet; it asks for everything when it is ready.
  }
}

export function DemoPhone({
  demo,
  title,
  tags = [],
  lazy,
  visible = 1,
  step,
  onMessage,
  className,
}: {
  demo: string;
  /** What the frame shows, for anyone who reaches it. */
  title: string;
  /** Extra hash flags for the demo. */
  tags?: string[];
  /** Load the frame only once it nears the screen. */
  lazy?: boolean;
  visible?: number;
  step?: number;
  onMessage?: (message: DemoMessage) => void;
  className?: string;
}) {
  const screen = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const play = useRef(false);
  // The latest props, for the frame's "ready" (it may come at any time) and for each message it sends.
  const latest = useRef({ visible, step, onMessage });
  useEffect(() => {
    latest.current = { visible, step, onMessage };
  });

  useEffect(() => {
    const el = screen.current;
    const f = frame.current;
    if (!el || !f) return;
    const fit = () => el.style.setProperty("--s", String(el.clientWidth / SCREEN_W));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const io = new IntersectionObserver(
      ([e]) => {
        play.current = e.isIntersecting;
        post(f, { play: e.isIntersecting });
      },
      { threshold: 0.04 },
    );
    io.observe(el);
    // Its "ready" can come before this side listens: once it has loaded, ask for the handshake (and its figures) again.
    const ping = () => post(f, { ping: true });
    f.addEventListener("load", ping);
    const onWindowMessage = (e: MessageEvent) => {
      const d = e.data as (DemoMessage & { storelah?: number }) | null;
      if (!d || d.storelah !== 1 || e.source !== f.contentWindow) return;
      const { visible: v, step: s, onMessage: on } = latest.current;
      if (d.state === "ready") post(f, s === undefined ? { play: play.current, visible: v } : { play: play.current, visible: v, step: s });
      on?.(d);
    };
    window.addEventListener("message", onWindowMessage);
    return () => {
      ro.disconnect();
      io.disconnect();
      f.removeEventListener("load", ping);
      window.removeEventListener("message", onWindowMessage);
    };
  }, []);

  useEffect(() => post(frame.current, { visible }), [visible]);
  useEffect(() => {
    if (step !== undefined) post(frame.current, { step });
  }, [step]);

  const hash = ["embed", "plain", "light", `demo-${demo}`, ...tags].join(",");
  return (
    <Phone bare className={className}>
      <div ref={screen} className="absolute inset-0">
        <iframe
          ref={frame}
          src={`/landing/phone.html#${hash}`}
          title={title}
          aria-hidden
          tabIndex={-1}
          sandbox="allow-scripts"
          loading={lazy ? "lazy" : undefined}
          className="demo-frame pointer-events-none absolute left-0 top-0 h-[852px] w-[393px] origin-top-left border-0 bg-transparent"
        />
      </div>
    </Phone>
  );
}
