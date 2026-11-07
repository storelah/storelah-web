"use client";

/**
 * The hero's phone, alive: the app's Home (the v6 flow: the day, the selected app's glance on the light sheet, the
 * switcher and its Recent list on the dark band, the floating bar with the orb), with one calm loop on top of it
 * (anime.js timeline), drawn the way Home draws a capture (apps/mobile features/home):
 *  1. The orb becomes the stop button and Home listens: the switcher's row says "Listening" with a light sweeping
 *     through it and the time so far, and the Recent list gives way to the listening card, the voice drawn as heard.
 *  2. Stopped, the capture is a row at the top of Recent (TodayCard's JobRow): a ring, what was heard and the step the
 *     server is on, then a tick and "Saved to Exercise"; it flies into the app's name and leaves the entry in its place.
 *  3. The sheet's glance catches up: today's circle fills and the week's count ticks to 1 of 4.
 * The hero often cuts the phone off above its band (always on a wide screen, and on most phones), so the screen then
 * pans to the band for steps 1 and 2 and back up for 3; on a wide screen the orb at the frame's edge (below) gives way
 * meanwhile to the one in the screen's bar.
 * The capture's status bar and orb are painted out: the frame draws the status bar, and the orb here is live (and is
 * where the travelling orb starts, `data-orb-anchor="hero"`). Positions are in the screen's own units (the capture is
 * the app at 390 × 844; `u` turns units into container width), so it lines up at any size. Reduced motion: still.
 */
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { animate as animateMotion, useMotionValue } from "motion/react";
import { createTimeline } from "animejs";
import { GlassOrb } from "@/components/GlassOrb";
import { Phone } from "@/components/landing/Phone";
import { cx } from "@/components/ui";

const SRC = "/landing/phone-home-v6.png";
const SIZES = "(min-width: 1024px) 400px, 340px";

/** Screen units (the app's 390-wide screen) as a length that scales with the screen. */
const u = (n: number) => `${(n / 3.9).toFixed(3)}cqw`;

/** The Recent list's first row: its top line, and the pitch from one row's line to the next. */
const ROW_TOP = 588;
const ROW = 51.3;
/** The orb in the floating bar: its centre and the glass disc's width. */
const ORB = { x: 194.8, y: 797.3, size: 52.7 };

/** The listening card's waveform: 48 bars (WAVE_BARS), resting heights in a voice-like rise and fall. */
const BARS = Array.from({ length: 48 }, (_, i) => 0.18 + 0.82 * Math.abs(Math.sin(i * 0.53) * Math.sin(i * 0.21 + 0.6)));

/**
 * `onCapture`: told when the loop's capture is saved (with where its row is on screen, so something beside the phone
 * can stand level with it) and when the loop clears it again. It changes nothing the phone shows.
 */
export function HeroPhone({ className, onCapture }: { className?: string; onCapture?: (state: "saved" | "reset", row?: DOMRect) => void }) {
  const level = useMotionValue(1);
  const [live, setLive] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const capture = useRef(onCapture);
  useEffect(() => {
    capture.current = onCapture;
  });

  // The orb's bars follow a voice-like pulse while it listens.
  useEffect(() => {
    if (!live) {
      level.set(1);
      return;
    }
    const pulse = animateMotion(level, [1, 1.05, 1.02, 1.07, 1.01, 1.04, 1], { duration: 1.3, repeat: Infinity, ease: "easeInOut" });
    return () => pulse.stop();
  }, [live, level]);

  useEffect(() => {
    const el = root.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const q = (s: string) => el.querySelector<HTMLElement>(`[data-part="${s}"]`)!;
    // The bar's orb is drawn twice (a phone's, which starts the flight, and a wide screen's): both change.
    const stop = el.querySelectorAll<HTMLElement>('[data-part="stop"]');
    const badge = el.querySelectorAll<HTMLElement>('[data-part="badge"]');
    const timer = q("timer");
    const scroller = q("scroller");
    const wide = window.matchMedia("(min-width: 1024px)").matches;
    // Where the hero cuts the phone off: the band and its bar are often below it. Then pan the screen up to them first
    // (just far enough that the bar shows, as a share of the screen), and back before the glance updates. Layout
    // offsets, not boxes, so the page's entrance transforms do not count.
    const hero = el.closest("section");
    let top = 0;
    for (let n: HTMLElement | null = scroller; n && n !== hero; n = n.offsetParent as HTMLElement | null) top += n.offsetTop;
    const fold = Math.min(hero?.clientHeight ?? window.innerHeight, window.innerHeight);
    const pan = Math.min(0.42, Math.max(0, (top + scroller.offsetHeight * 0.995 - fold) / scroller.offsetHeight));
    const panning = pan > 0.02;
    const shift = `-${(pan * 100).toFixed(1)}%`;
    const L = panning ? 1100 : 0;
    const W = L + (panning ? 7300 : 6300);

    const tl = createTimeline({ loop: true, delay: 1200, loopDelay: 600, defaults: { ease: "outCubic" } });
    if (panning) tl.add(scroller, { y: ["0%", shift], duration: 900, ease: "inOutCubic" }, 0);
    // The orb at the frame's edge steps back while the bar's own orb is in view, so one orb shows at a time.
    if (panning && wide) tl.add(q("edge-orb"), { opacity: [1, 0], duration: 300 }, 0);
    // 1. Listening: the stop button, the "Listening" row and the listening card.
    tl.call(() => setLive(true), L)
      .call(() => (timer.textContent = "0:00"), L)
      .call(() => (timer.textContent = "0:01"), L + 1000)
      .call(() => (timer.textContent = "0:02"), L + 2000)
      .add(stop, { opacity: [0, 1], duration: 200 }, L)
      .add(badge, { opacity: [1, 0.4], duration: 200 }, L)
      .add([q("listen-head"), q("listen-card")], { opacity: [0, 1], duration: 250 }, L + 50)
      // 2. Sent: the card goes, the rows make room and the capture's row arrives on top.
      .call(() => setLive(false), L + 2600)
      .add(stop, { opacity: [1, 0], duration: 200 }, L + 2600)
      .add(badge, { opacity: [0.4, 1], duration: 200 }, L + 2600)
      .add([q("listen-head"), q("listen-card")], { opacity: [1, 0], duration: 250 }, L + 2600)
      .add(q("rows"), { y: [u(0), u(ROW)], duration: 350, ease: "inOutCubic" }, L + 2650)
      .add(q("job"), { opacity: [0, 1], duration: 200 }, L + 2750)
      .add(q("step-1"), { opacity: [1, 0], duration: 200 }, L + 3700)
      .add(q("step-2"), { opacity: [0, 1], duration: 200 }, L + 3700)
      // Saved: the tick, the entry's name, where it went.
      .add([q("step-2"), q("ring"), q("heard")], { opacity: [1, 0], duration: 200 }, L + 4700)
      .add([q("step-3"), q("named")], { opacity: [0, 1], duration: 200 }, L + 4700)
      .add(q("tick"), { opacity: [0, 1], scale: [0.6, 1], duration: 320, ease: "outBack(2)" }, L + 4700)
      .call(() => capture.current?.("saved", q("job").getBoundingClientRect()), L + 4700)
      // It flies into the app's name in the switcher, leaving the entry in its place.
      .add(q("job"), { x: [u(0), u(-102)], y: [u(0), u(-88)], scale: [1, 0.25], opacity: [1, 0], duration: 450, ease: "inCubic" }, L + 5500)
      .add(q("entry"), { opacity: [0, 1], duration: 300 }, L + 5850);
    if (panning) tl.add(scroller, { y: [shift, "0%"], duration: 900, ease: "inOutCubic" }, L + 6300);
    if (panning && wide) tl.add(q("edge-orb"), { opacity: [0, 1], duration: 300 }, L + 6900);
    // 3. The glance: today's circle fills, the count ticks up.
    tl.add(q("day"), { opacity: [0, 1], scale: [0.6, 1], duration: 380, ease: "outBack(1.8)" }, W)
      .add(q("count"), { opacity: [0, 1], duration: 250 }, W + 120)
      // Back to how it was, for the next round.
      .add([q("entry"), q("day"), q("count")], { opacity: 0, duration: 400 }, W + 2800)
      .call(() => capture.current?.("reset"), W + 2800)
      .add(q("rows"), { y: u(0), duration: 450, ease: "inOutCubic" }, W + 2850)
      .add([q("step-1"), q("ring"), q("heard")], { opacity: 1, duration: 1 }, W + 3300)
      .add([q("step-3"), q("named"), q("tick")], { opacity: 0, duration: 1 }, W + 3300)
      .add(q("job"), { x: u(0), y: u(0), scale: 1, duration: 1 }, W + 3300);

    // Only run while the hero is on screen.
    const io = new IntersectionObserver(([e]) => (e.isIntersecting ? tl.play() : tl.pause()));
    io.observe(el);
    return () => {
      io.disconnect();
      tl.revert();
    };
  }, []);

  return (
    <div ref={root} className={cx("relative", className)}>
      <Phone sizes={SIZES}>
        <div data-part="scroller" className="absolute inset-0">
          <div data-hero-screen className="@container relative aspect-[390/844] w-full font-[family-name:var(--font-geist-sans)]">
            <Image
              src={SRC}
              alt="storelah on a phone: Home on Thursday 29 October, with this week's workouts (0 of 4), six months of training as a heatmap, and the Exercise app's recent entries: Push day, Core and arms, Morning run"
              fill
              sizes={SIZES}
              priority
              className="object-cover object-top"
            />

            {/* The glance: today's circle, filled, and the count, 1 of 4. */}
            <span
              data-part="day"
              aria-hidden
              className="absolute grid place-items-center rounded-full bg-[#0a0a0a] opacity-0"
              style={{ left: u(194.6 - 13.6), top: u(222.8 - 13.6), width: u(27.2), height: u(27.2) }}
            >
              <svg viewBox="0 0 16 16" style={{ width: u(15.5) }} fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="m3.5 8.5 3 3 6-7" />
              </svg>
            </span>
            <span
              data-part="count"
              aria-hidden
              className="absolute flex items-center justify-center bg-[#f6f6f7] font-semibold text-[#0a0a0a] tabular-nums opacity-0"
              style={{ left: u(30.5), top: u(168), width: u(21), height: u(30), fontSize: u(29.1), letterSpacing: u(-0.6) }}
            >
              1
            </span>

            {/* The Recent rows, a copy of the capture's own, moved down a row to make room for the capture. */}
            <div className="absolute inset-x-0 overflow-hidden bg-[#0a0a0a]" style={{ top: u(ROW_TOP), height: u(ROW * 3 + 0.3) }}>
              <div data-part="rows" className="absolute inset-x-0" style={{ top: u(-ROW_TOP), height: u(844) }}>
                <Image src={SRC} alt="" fill sizes={SIZES} className="object-cover object-top" />
              </div>
            </div>

            {/* The entry it saved, once the capture's row has gone. */}
            <Row part="entry" title="Leg day" meta="Legs · 2 exercises" value="45 min" />

            {/* The capture on its way, as Home draws it: ring or tick, what was heard (then the entry), the step. */}
            <Row
              part="job"
              lead={
                <span className="relative block" style={{ width: u(19.4), height: u(19.4) }}>
                  <svg data-part="ring" viewBox="0 0 20 20" className="absolute inset-0 size-full animate-[spin_0.9s_linear_infinite]" fill="none" strokeWidth="2">
                    <circle cx="10" cy="10" r="9" stroke="#8b8b94" />
                    <circle cx="10" cy="10" r="9" stroke="#5aa2f6" strokeLinecap="round" strokeDasharray="12.44 56.55" transform="rotate(-90 10 10)" />
                  </svg>
                  <svg data-part="tick" viewBox="0 0 24 24" className="absolute inset-0 size-full opacity-0" fill="none" stroke="#4ade80" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <path d="m8 12.5 2.8 2.8L16.2 9.6" />
                  </svg>
                </span>
              }
              title={
                <span className="relative block">
                  <span data-part="heard" className="block truncate">“Leg day, squats and lunges, 45 minutes”</span>
                  <span data-part="named" className="absolute inset-0 block truncate opacity-0">Leg day</span>
                </span>
              }
              meta={
                <span className="relative block">
                  <span data-part="step-1" className="block">Understanding what you want</span>
                  <span data-part="step-2" className="absolute inset-0 block opacity-0">Choosing where to save</span>
                  <span data-part="step-3" className="absolute inset-0 block opacity-0">Saved to Exercise</span>
                </span>
              }
            />

            {/* Listening: the switcher's row and the listening card in place of the list. */}
            <div
              data-part="listen-head"
              aria-hidden
              className="absolute inset-x-0 flex items-center justify-between bg-[#0a0a0a] opacity-0"
              style={{ top: u(497), height: u(56), paddingInline: u(15.5) }}
            >
              <span className="hero-shiny font-semibold" style={{ fontSize: u(23.3), lineHeight: u(29), letterSpacing: u(-0.47) }}>
                Listening
              </span>
              <span data-part="timer" className="tabular-nums text-[#8b8b94]" style={{ fontSize: u(15.5), paddingTop: u(5.8) }}>
                0:00
              </span>
            </div>
            <div data-part="listen-card" aria-hidden className="absolute inset-x-0 bg-[#0a0a0a] opacity-0" style={{ top: u(550), height: u(225) }}>
              <div
                className="flex flex-col items-center bg-[#1c1c1e]"
                style={{ marginInline: u(15.5), marginTop: u(9), height: u(188), borderRadius: u(19.4), paddingTop: u(46.6), paddingInline: u(15.5) }}
              >
                <div className="flex w-full items-center justify-between" style={{ height: u(62) }}>
                  {BARS.map((h, i) => (
                    <span
                      key={i}
                      className="hero-wave-bar rounded-full bg-white/90"
                      style={{ width: u(1.94), height: u(Math.max(6.2, h * 62)), animationDelay: `${-((i * 97) % 1100)}ms` }}
                    />
                  ))}
                </div>
                <p className="text-center text-[#a1a1aa]" style={{ marginTop: u(11.6), fontSize: u(15.5), lineHeight: u(21.3) }}>
                  Tap the button to send
                </p>
              </div>
            </div>

            {/* The orb in the floating bar, with its "Aa" badge (typing instead); the travelling orb starts here on a
                phone. On a wide screen it is drawn too, but the orb that starts the flight is the one at the frame's edge. */}
            <div data-orb-anchor="hero" className="absolute lg:hidden" style={orbBox}>
              <Orb level={level} live={live} />
            </div>
            <div aria-hidden className="absolute hidden lg:block" style={orbBox}>
              <Orb level={level} live={live} />
            </div>
          </div>
        </div>

        {/* Content scrolls under the status bar, as on iOS. */}
        <div aria-hidden className="absolute inset-x-0 top-0 z-[5] h-[5.8%] bg-gradient-to-b from-white from-70% to-white/0" />
      </Phone>
      <div aria-hidden data-orb-anchor="hero" data-part="edge-orb" className="absolute left-[95%] top-[47%] z-10 hidden lg:block">
        <GlassOrb level={level} live={live} className="size-[76px]" />
      </div>
    </div>
  );
}

const orbBox = { left: u(ORB.x - ORB.size / 2), top: u(ORB.y - ORB.size / 2), width: u(ORB.size), height: u(ORB.size) };

/** The orb as the floating bar draws it: the glass, a ring of the band's black where it crosses the bar's edge, the stop
 *  button it becomes while Home listens (dark glass, a white square, the rim kept), and its "Aa" badge, dimmed then. */
function Orb({ level, live }: { level: ReturnType<typeof useMotionValue<number>>; live: boolean }) {
  return (
    <>
      <GlassOrb
        level={level}
        live={live}
        className="size-full shadow-[0_0_0_0.8cqw_#0a0a0a,0_0_0_0.95cqw_rgb(150_220_255/0.25),0_2cqw_4cqw_-1cqw_rgb(70_150_255/0.45)]!"
      />
      <span
        data-part="stop"
        className="absolute inset-0 grid place-items-center rounded-full bg-[radial-gradient(circle,#2c2c2e,#1c1c1e)] opacity-0 shadow-[inset_0_0_0_0.385cqw_#8fdcffb3]"
      >
        <span className="rounded-[1.4cqw] bg-white" style={{ width: u(ORB.size * (20 / 70)), height: u(ORB.size * (20 / 70)) }} />
      </span>
      <span
        data-part="badge"
        className="absolute grid place-items-center rounded-full border border-white/10 bg-[#2c2c2e] text-white"
        style={{ left: u(214.1 - ORB.x + ORB.size / 2 - 12.8), top: u(777.7 - ORB.y + ORB.size / 2 - 12.8), width: u(25.6), height: u(25.6), fontSize: u(13.5) }}
      >
        Aa
      </span>
    </>
  );
}

/** A row of the Recent list on the dark band (EntryRow at the band's size): its 1 pt top line, the lead (a capture's
 *  ring or tick), the title over its meta, and the value on the right. */
function Row({ part, lead, title, meta, value }: { part: string; lead?: React.ReactNode; title: React.ReactNode; meta: React.ReactNode; value?: string }) {
  return (
    <div
      data-part={part}
      aria-hidden
      className="absolute flex items-center border-t border-white/10 bg-[#0a0a0a] opacity-0"
      style={{ left: u(15.5), right: u(15.5), top: u(ROW_TOP), height: u(ROW), gap: u(7.8), borderTopWidth: u(1) }}
    >
      {lead}
      <span className="min-w-0 flex-1">
        <span className="block text-white" style={{ fontSize: u(15.5), lineHeight: u(21.3) }}>
          {title}
        </span>
        <span className="block text-[#8b8b94]" style={{ fontSize: u(12.1), lineHeight: u(15.5) }}>
          {meta}
        </span>
      </span>
      {value && (
        <span className="text-white" style={{ fontSize: u(15.5) }}>
          {value}
        </span>
      )}
    </div>
  );
}
