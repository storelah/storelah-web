"use client";

/**
 * "Anything you track. On any device.", driven by scrolling. The scene is pinned (sticky, one screen tall) inside a
 * taller track; as the page scrolls through the track, the next thing people track becomes active: its word darkens and
 * the browser window shows its screen (Spending: that app's Overview; the others: the apps grid with that app's window
 * ringed), with a short anime.js transition. Then the page carries on to the next section. Clicking a word scrolls to
 * its step. On a phone a readable crop of the same screen replaces the window. Reduced motion: no pin, no tweening; the
 * four screens are simply listed one after another.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { animate } from "animejs";
import { Safari } from "@/components/magicui/Safari";
import { cx } from "@/components/ui";

type Item = {
  name: string;
  /** Where the app's window sits on the apps grid capture, in % of it: left, top, width, height. */
  box?: [number, number, number, number];
  crop: string;
  alt: string;
};

const ITEMS: Item[] = [
  { name: "Spending", crop: "/landing/desktop-spending-crop.png", alt: "The Spending app: a calendar of daily spend and a seven-day trend" },
  { name: "Workouts", box: [8.4, 11.6, 26.3, 26.4], crop: "/landing/crop-gym.png", alt: "The Gym app's window: workouts by date, muscle group, exercise and weight" },
  { name: "Car care", box: [36.7, 11.6, 26.3, 26.4], crop: "/landing/crop-car.png", alt: "The Car Maintenance Log's window: entry date, service type, cost and mileage" },
  { name: "Invoices", box: [64.9, 40.4, 26.3, 26.4], crop: "/landing/crop-invoices.png", alt: "The Freelance Invoice Tracker's window: client, project, amount and date sent" },
];
const N = ITEMS.length;
/** Height of the scroll track, in screens: the pinned screen plus a little under one screen of scrolling per step. */
const TRACK_SCREENS = N + 0.5;

const REDUCE = "(prefers-reduced-motion: reduce)";
function subscribeReduced(onChange: () => void) {
  const mq = window.matchMedia(REDUCE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function DeviceScene({ heading }: { heading: React.ReactNode }) {
  const reduced = useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCE).matches, () => false);
  const [active, setActive] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  // Move to the active screen.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const d = first.current ? 0 : 1;
    first.current = false;
    const item = ITEMS[active];
    const apps = !!item.box;
    el.querySelectorAll<HTMLElement>("[data-layer='spending']").forEach((n) =>
      animate(n, { opacity: apps ? 0 : 1, duration: 500 * d, ease: "outCubic" }),
    );
    el.querySelectorAll<HTMLElement>("[data-layer='apps']").forEach((n) =>
      animate(n, { opacity: apps ? 1 : 0, scale: apps ? 1 : 1.03, duration: 500 * d, ease: "outCubic" }),
    );
    const ring = el.querySelector<HTMLElement>("[data-part='ring']");
    if (ring && item.box) {
      const [left, top, width, height] = item.box;
      animate(ring, { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%`, opacity: 1, duration: 650 * d, ease: "inOutCubic" });
    }
    el.querySelectorAll<HTMLElement>("[data-crop]").forEach((n) =>
      animate(n, { opacity: Number(n.dataset.crop) === active ? 1 : 0, duration: 450 * d, ease: "outCubic" }),
    );
  }, [active]);

  // Scroll position through the track picks the step.
  useEffect(() => {
    const el = track.current;
    if (!el || reduced) return;
    let frame = 0;
    const read = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const total = el.offsetHeight - window.innerHeight;
        const p = Math.min(1, Math.max(0, -el.getBoundingClientRect().top / Math.max(1, total)));
        setActive(Math.min(N - 1, Math.floor(p * N)));
      });
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
    };
  }, [reduced]);

  // A word scrolls the page to the middle of its step.
  const pick = useCallback((i: number) => {
    const el = track.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const total = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + (total * (i + 0.5)) / N, behavior: "smooth" });
  }, []);

  const words = (className: string) => (
    <ul className={className}>
      {ITEMS.map((it, i) => (
        <li key={it.name}>
          <button
            type="button"
            aria-pressed={i === active}
            onClick={() => pick(i)}
            className={cx(
              "rounded-md text-left font-bold tracking-[-0.045em] transition-colors duration-500 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand",
              i === active ? "text-ink" : "text-[#c5c6ca] hover:text-ink-3",
            )}
          >
            {it.name}
          </button>
        </li>
      ))}
    </ul>
  );

  if (reduced) {
    return (
      <section className="bg-paper px-4 py-20 sm:px-8">
        <div className="mx-auto w-full max-w-3xl">
          <h2 className="text-balance text-[2.5rem] font-bold leading-[1.02] tracking-[-0.045em] text-ink sm:text-6xl">{heading}</h2>
          <ul className="mt-12 grid gap-12">
            {ITEMS.map((it) => (
              <li key={it.name}>
                <p className="text-[1.75rem] font-bold tracking-[-0.045em] text-ink">{it.name}</p>
                <div className="relative mt-4 aspect-[1.2] w-full max-w-xl overflow-hidden rounded-[18px] border border-[#e6e6e9] bg-white">
                  <Image src={it.crop} alt={it.alt} fill sizes="(min-width: 640px) 576px, 100vw" className="object-cover" />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  }

  return (
    <section ref={track} className="relative bg-paper" style={{ height: `${TRACK_SCREENS * 100}svh` }}>
      <div className="sticky top-0 flex h-svh flex-col justify-center overflow-hidden px-4 sm:px-8">
        <div className="mx-auto w-full max-w-6xl">
          <h2 className="text-balance text-center text-[2.5rem] font-bold leading-[1.02] tracking-[-0.045em] text-ink sm:text-6xl lg:text-left">{heading}</h2>
    <div ref={root} className="mt-10 grid w-full items-center gap-8 sm:mt-12 lg:grid-cols-[13rem_1fr] lg:gap-14">
      {/* The words: a column on a wide screen, a row on a phone. */}
      {words("hidden flex-col gap-1 text-[3.25rem] leading-[1.06] lg:flex")}
      {words("flex flex-wrap justify-center gap-x-4 gap-y-1 text-[1.6rem] leading-tight lg:hidden")}

      {/* Wide screens: the browser window. */}
      <div className="mx-auto w-full max-w-[min(100%,calc((100svh-19rem)*1.6))] max-sm:hidden">
        <Safari url="storelah.com/apps" className="drop-shadow-[0_18px_40px_rgb(10_10_10/0.08)]">
          <div data-layer="spending" className="absolute inset-0">
            <div className="relative aspect-[2368/1800] w-full">
              <Image src="/landing/screen-spending.png" alt={ITEMS[0].alt} fill sizes="(min-width: 1024px) 1000px, 100vw" className="object-cover object-top" />
            </div>
          </div>
          <div data-layer="apps" className="absolute inset-0 opacity-0">
            <div className="relative aspect-[2369/1800] w-full">
              <Image src="/landing/screen-apps.png" alt="Your apps: Gym, Car Maintenance Log, Savings Jars, Freelance Invoice Tracker and more, each a small window" fill sizes="(min-width: 1024px) 1000px, 100vw" className="object-cover object-top" />
              <span data-part="ring" aria-hidden className="absolute rounded-[1.6%/2.2%] opacity-0 shadow-[0_0_0_2px_#2f5bea,0_0_0_8px_rgb(47_91_234/0.14)]" />
            </div>
          </div>
        </Safari>
      </div>

      {/* Phones: a readable crop of the same screen. */}
      <div className="relative mx-auto aspect-[1.2] w-full overflow-hidden rounded-[18px] border border-[#e6e6e9] bg-white sm:hidden">
        {ITEMS.map((it, i) => (
          <Image
            key={it.name}
            data-crop={i}
            src={it.crop}
            alt={i === active ? it.alt : ""}
            fill
            sizes="100vw"
            className={cx("object-cover", i !== 0 && "opacity-0")}
          />
        ))}
      </div>
    </div>
        </div>
      </div>
    </section>
  );
}
