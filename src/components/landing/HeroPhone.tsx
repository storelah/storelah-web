"use client";

/**
 * The hero's phone, alive: the real apps screen, with one calm loop on top of it (anime.js timeline).
 *  1. The record button listens (it sits in the screen's empty corner and pulses).
 *  2. The Dynamic Island opens into "Saved to Spending", and the entry slides into the Spending app's first row.
 *  3. The screen scrolls a little and a new app (Meds) pops into the grid with its 3D icon, then scrolls back.
 * The capture's tab bar is clipped off, so there is one record button. Positions are in the screen's own units (the capture is the app at 390 × 844), so it lines up at any size.
 * Reduced motion: the screen is still.
 */
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { animate as animateMotion, useMotionValue } from "motion/react";
import { createTimeline } from "animejs";
import { GlassOrb } from "@/components/GlassOrb";
import { Phone } from "@/components/landing/Phone";
import { cx } from "@/components/ui";

export function HeroPhone({ className }: { className?: string }) {
  const level = useMotionValue(1);
  const [live, setLive] = useState(false);
  const root = useRef<HTMLDivElement>(null);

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
    const island = q("island");
    const islandText = q("island-text");
    const row = q("row");
    const scroller = q("scroller");
    const card = q("card");

    const tl = createTimeline({ loop: true, delay: 1400, loopDelay: 600, defaults: { ease: "outCubic" } });
    tl.call(() => setLive(true), 0)
      .call(() => setLive(false), 1700)
      // The island opens into the confirmation.
      .add(island, { width: ["31%", "88%"], height: ["4.2%", "8.4%"], top: ["1.35%", "1.1%"], duration: 520 }, 1750)
      .add(islandText, { opacity: [0, 1], duration: 300 }, 2050)
      // The entry lands in the Spending app.
      .add(row, { opacity: [0, 1], x: ["-12%", "0%"], duration: 600 }, 1950)
      .add(islandText, { opacity: 0, duration: 200 }, 3900)
      .add(island, { width: "31%", height: "4.2%", top: "1.35%", duration: 420, ease: "inOutCubic" }, 4000)
      // Scroll down a little; a new app arrives.
      .add(scroller, { y: ["0%", "-24%"], duration: 900, ease: "inOutCubic" }, 4500)
      .add(card, { opacity: [0, 1], scale: [0.86, 1], duration: 520, ease: "outBack(1.4)" }, 5300)
      // Back to the top, and reset for the next round.
      .add(scroller, { y: "0%", duration: 900, ease: "inOutCubic" }, 7600)
      .add(row, { opacity: 0, duration: 300 }, 8700)
      .add(card, { opacity: 0, duration: 1 }, 8700);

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
      <Phone sizes="(min-width: 1024px) 400px, 340px">
        <div data-part="scroller" className="absolute inset-0">
          <div className="relative aspect-[390/844] w-full">
            <Image
              src="/landing/phone-apps.png"
              alt="storelah on a phone: your apps (Spending, Gym, Car Maintenance Log, Freelance Invoice Tracker), each a small window"
              fill
              sizes="(min-width: 1024px) 400px, 340px"
              priority
              className="object-cover object-top [clip-path:inset(0_0_11.5%_0)]"
            />

            {/* The new entry, in the Spending app's first row. */}
            <div
              data-part="row"
              className="absolute left-[6.6%] top-[31.6%] flex h-[2.4%] w-[38.4%] items-center justify-between rounded-[1cqw] bg-[#eef2ff] px-[1.6cqw] text-[2.6cqw] font-semibold text-brand opacity-0"
            >
              <span>Nasi lemak</span>
              <span>RM 5.00</span>
            </div>

            {/* A new app pops into the grid. */}
            <div data-part="card" className="absolute left-[4.1%] top-[61.8%] w-[43.4%] opacity-0">
              <div className="relative overflow-visible rounded-[2.6cqw] border border-[#e4e4e7] bg-white">
                <div className="flex h-[5.6cqw] items-center gap-[1cqw] rounded-t-[2.6cqw] bg-[#f6f6f7] px-[2cqw]">
                  <span className="size-[1.6cqw] rounded-full bg-[#ff5f57]" />
                  <span className="size-[1.6cqw] rounded-full bg-[#febc2e]" />
                  <span className="size-[1.6cqw] rounded-full bg-[#28c840]" />
                  <span className="ml-[1cqw] flex h-[3.2cqw] flex-1 items-center justify-center rounded-full bg-white text-[1.9cqw] text-ink-3">/apps/meds</span>
                </div>
                <div className="px-[2.6cqw] pb-[2.4cqw] pt-[2cqw]">
                  <p className="text-[2.4cqw] text-ink">Doses</p>
                  <div className="mt-[1.6cqw] overflow-hidden rounded-[1.4cqw] border border-[#e4e4e7]">
                    <div className="flex h-[3.6cqw] items-center gap-[2cqw] bg-[#f6f6f7] px-[1.6cqw] text-[1.8cqw] text-ink-3">
                      <span>Medicine</span>
                      <span>Dose</span>
                      <span>Taken</span>
                    </div>
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="flex h-[3.2cqw] items-center gap-[4cqw] border-t border-[#ececee] px-[1.6cqw]">
                        <span className="h-[0.9cqw] w-[6cqw] rounded-full bg-[#ededef]" />
                        <span className="h-[0.9cqw] w-[6cqw] rounded-full bg-[#ededef]" />
                        <span className="h-[0.9cqw] w-[6cqw] rounded-full bg-[#ededef]" />
                      </div>
                    ))}
                  </div>
                </div>
                <Image src="/app-icons/heart.webp" alt="" width={64} height={64} className="absolute -right-[2.4cqw] -top-[3.4cqw] size-[9cqw]" />
              </div>
              <p className="mt-[2cqw] text-center text-[3.4cqw] font-medium text-ink">Meds</p>
            </div>
          </div>
        </div>

        {/* Content scrolls under the status bar, as on iOS. */}
        <div aria-hidden className="absolute inset-x-0 top-0 z-[5] h-[5.8%] bg-gradient-to-b from-white from-70% to-white/0" />

        {/* The record button, in the screen's empty corner (the capture's own tab bar is clipped off above). On a wide
            screen that corner is below the fold, so the button sits at the frame's edge instead (below). */}
        <div data-orb-anchor="hero" className="absolute right-[13%] top-[63%] z-10 lg:hidden">
          <GlassOrb level={level} live={live} className="size-[16cqw]" />
        </div>

        {/* The Dynamic Island, which opens into the confirmation. Drawn over the frame's own island. */}
        <div
          data-part="island"
          aria-hidden
          className="absolute left-1/2 top-[1.35%] z-30 flex h-[4.2%] w-[31%] -translate-x-1/2 items-center overflow-hidden rounded-[8cqw] bg-black"
        >
          <div data-part="island-text" className="flex w-full items-center gap-[2.4cqw] whitespace-nowrap px-[3.2cqw] opacity-0">
            <Image src="/app-icons/wallet.webp" alt="" width={40} height={40} className="size-[7.5cqw]" />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-[3.3cqw] font-semibold text-white">Saved to Spending</span>
              <span className="block text-[2.8cqw] text-white/60">Nasi lemak · RM 5.00 · Cash</span>
            </span>
            <span className="grid size-[5cqw] place-items-center rounded-full bg-brand text-white">
              <svg viewBox="0 0 16 16" className="size-[3cqw]" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="m3.5 8.5 3 3 6-7" />
              </svg>
            </span>
          </div>
        </div>
      </Phone>
      <div aria-hidden data-orb-anchor="hero" className="absolute left-[95%] top-[47%] z-10 hidden lg:block">
        <GlassOrb level={level} live={live} className="size-[76px]" />
      </div>
    </div>
  );
}
