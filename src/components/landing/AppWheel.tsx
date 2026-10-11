"use client";

/**
 * The footer's centrepiece: every kind of app people could build, on a slowly turning drum (after the word-wheel
 * references). The middle line is bright with its 3D icon; lines above and below fade and tip away. It steps every
 * 1.8 s (anime.js) while on screen, endlessly (the list is drawn three times and jumps back unseen). Reduced motion:
 * still, the same faded list.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { animate, utils } from "animejs";
import { cx } from "@/components/ui";

const APPS: { name: string; icon?: string }[] = [
  { name: "Spending", icon: "wallet" },
  { name: "Workouts", icon: "dumbbell" },
  { name: "Invoices", icon: "invoice" },
  { name: "Savings jars", icon: "piggy_bank" },
  { name: "Car care", icon: "tool" },
  { name: "Meds", icon: "heart" },
  { name: "Groceries", icon: "shopping" },
  { name: "Shop sales", icon: "chart" },
  { name: "Meal plans", icon: "coffee" },
  { name: "Habits", icon: "check" },
  { name: "Bills", icon: "money" },
  { name: "Travel" },
  { name: "Study", icon: "book" },
  { name: "Pet care" },
];
const N = APPS.length;
const LOOP = [...APPS, ...APPS, ...APPS];
const STEP_MS = 1800;
const FADE = [1, 0.34, 0.16, 0.07, 0];

const REDUCE = "(prefers-reduced-motion: reduce)";
function subscribeReduced(onChange: () => void) {
  const mq = window.matchMedia(REDUCE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function AppWheel({ className }: { className?: string }) {
  const reduced = useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCE).matches, () => false);
  const [index, setIndex] = useState(N);
  const frame = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  const indexRef = useRef(index);
  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  // Turn the drum to `index`.
  useEffect(() => {
    const col = column.current;
    const box = frame.current;
    if (!col || !box) return;
    const rows = [...col.children] as HTMLElement[];
    const rowH = rows[0]?.offsetHeight ?? 0;
    const y = box.offsetHeight / 2 - rowH / 2 - index * rowH;
    const instant = !placed.current || reduced;
    placed.current = true;
    const set = (el: HTMLElement, props: Record<string, number | string>) =>
      instant ? utils.set(el, props) : animate(el, { ...props, duration: 700, ease: "inOutCubic" });
    set(col, { y });
    rows.forEach((row, i) => {
      const d = i - index;
      const far = Math.min(Math.abs(d), FADE.length - 1);
      set(row, { opacity: FADE[far], rotateX: Math.max(-60, Math.min(60, -d * 16)) });
    });
    // A full lap on: once the turn ends, jump back a lap (the same picture) so it never runs out.
    if (index < 2 * N) return;
    const t = setTimeout(() => {
      placed.current = false;
      setIndex(N);
    }, 750);
    return () => clearTimeout(t);
  }, [index, reduced]);

  // Keep the active line centred when the drum's height changes (the footer's roles opening below it).
  useEffect(() => {
    const box = frame.current;
    const col = column.current;
    if (!box || !col) return;
    const ro = new ResizeObserver(() => {
      const rowH = (col.children[0] as HTMLElement | undefined)?.offsetHeight ?? 0;
      utils.set(col, { y: box.offsetHeight / 2 - rowH / 2 - indexRef.current * rowH });
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  // Step while on screen.
  useEffect(() => {
    const box = frame.current;
    if (!box || reduced) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const io = new IntersectionObserver(([e]) => {
      clearInterval(timer);
      if (!e.isIntersecting) return;
      timer = setInterval(() => setIndex((i) => Math.min(i + 1, 2 * N)), STEP_MS);
    });
    io.observe(box);
    return () => {
      io.disconnect();
      clearInterval(timer);
    };
  }, [reduced]);

  return (
    <div ref={frame} className={cx("relative w-full overflow-hidden [perspective:900px]", className ?? "h-[min(30rem,58svh)]")}>
      <p className="sr-only">Apps you could build: {APPS.map((a) => a.name).join(", ")}.</p>
      <div ref={column} aria-hidden className="absolute inset-x-0 top-0 [transform-style:preserve-3d]">
        {LOOP.map((app, i) => (
          <div key={i} className="flex h-[clamp(3.25rem,8vw,5.25rem)] items-center justify-center gap-[0.35em] text-[clamp(2.25rem,6vw,4rem)] font-bold leading-none tracking-[-0.045em] text-white">
            {app.icon && <Image src={`/app-icons/${app.icon}.webp`} alt="" width={96} height={96} className="size-[0.9em]" />}
            <span>{app.name}</span>
          </div>
        ))}
      </div>
      {/* Fade the drum into the dark at the top and bottom. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(#0a0a0a,transparent_30%,transparent_70%,#0a0a0a)]" />
    </div>
  );
}
