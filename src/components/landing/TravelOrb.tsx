"use client";

/**
 * The record button travels with the scroll from the hero to "You just speak." (a shared element). One fixed GlassOrb
 * follows scroll progress through the hero: from wherever the hero's orb is (at the phone's edge on a wide screen,
 * inside the phone's screen on a phone) along a gentle arc to the speak scene's centred orb, growing to its size. While
 * it flies, the two in-place orbs (`data-orb-anchor="hero"` / `"speak"`) are hidden; at either end it hands over to
 * them, also when scrolling back up. Reduced motion: no flight; both orbs simply stay where they are.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useMotionValue } from "motion/react";
import { GlassOrb } from "@/components/GlassOrb";

const REDUCE = "(prefers-reduced-motion: reduce)";
function subscribeReduced(onChange: () => void) {
  const mq = window.matchMedia(REDUCE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** The visible element among the anchors of one name (the hero has one for wide screens and one for phones). */
function anchor(name: string) {
  return [...document.querySelectorAll<HTMLElement>(`[data-orb-anchor="${name}"]`)].find((el) => el.offsetParent !== null) ?? null;
}

export function TravelOrb() {
  const reduced = useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCE).matches, () => false);
  const level = useMotionValue(1);
  const [flying, setFlying] = useState(false);
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reduced) return;
    let frame = 0;
    let wasFlying = false;
    const show = (el: HTMLElement | null, on: boolean) => el && (el.style.visibility = on ? "" : "hidden");

    const update = () => {
      frame = 0;
      const hero = document.querySelector<HTMLElement>("main > section");
      const from = anchor("hero");
      const to = anchor("speak");
      const orb = layer.current;
      if (!hero || !from || !to || !orb) return;
      const p = Math.min(1, Math.max(0, -hero.getBoundingClientRect().top / hero.offsetHeight));
      const flyingNow = p > 0.002 && p < 0.998;

      // Hand over at the ends.
      show(from, !flyingNow && p < 0.5);
      show(to, !flyingNow && p >= 0.5);
      orb.style.visibility = flyingNow ? "visible" : "hidden";
      if (flyingNow !== wasFlying) {
        wasFlying = flyingNow;
        setFlying(flyingNow);
      }
      if (!flyingNow) return;

      const a = from.getBoundingClientRect();
      const b = to.getBoundingClientRect();
      const ax = a.left + a.width / 2;
      const ay = a.top + a.height / 2;
      const bx = b.left + b.width / 2;
      const by = b.top + b.height / 2;
      // Ease the hand-off ends. Sideways movement lags and the path bows outward, so the orb comes down beside the
      // speak heading and swings in under it, rather than cutting through the words.
      const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const bow = Math.sin(Math.PI * e) * Math.min(200, window.innerWidth * 0.13);
      const x = ax + (bx - ax) * Math.pow(e, 4) + bow;
      const y = ay + (by - ay) * e;
      const size = a.width + (b.width - a.width) * e;
      orb.style.width = `${size}px`;
      orb.style.height = `${size}px`;
      orb.style.transform = `translate3d(${x - size / 2}px, ${y - size / 2}px, 0)`;
    };
    const request = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", request);
      window.removeEventListener("resize", request);
      show(anchor("hero"), true);
      show(anchor("speak"), true);
    };
  }, [reduced]);

  if (reduced) return null;
  return (
    <div ref={layer} aria-hidden className="pointer-events-none fixed left-0 top-0 z-40 will-change-transform" style={{ visibility: "hidden" }}>
      <GlassOrb level={level} live={flying} className="size-full" />
    </div>
  );
}
