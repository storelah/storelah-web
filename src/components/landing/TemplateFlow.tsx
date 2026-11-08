"use client";

/**
 * A template's tour (/tour/[slug]): its story told down the left, one short line a step, while its phone (DemoPhone,
 * the app's latest design, the Expenses artifact's v65) keeps up on the right, pinned. The step in view goes to the
 * phone; its lines come in as it arrives, figures counting up to what the phone itself shows. The tour opens and closes
 * on the mesh gradient, full bleed, its line in white; the steps between stay white. On a phone the phone pins to the
 * top, smaller, and the lines pass beneath it; while the first or last line is in view and has reached it, the phone
 * sits on the mesh too. Without script or with reduced motion every line is simply there.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useMotionValue } from "motion/react";
import { GlassOrb } from "@/components/GlassOrb";
import { DemoPhone, type DemoMessage } from "@/components/landing/DemoPhone";
import { MeshBackdrop } from "@/components/landing/MeshBackdrop";
import { cx } from "@/components/ui";
import type { FlowFig, FlowStep, FlowViz, Tour, WeekDay } from "@/lib/landing";

type Figures = Record<string, string>;
const REDUCE = "(prefers-reduced-motion: reduce)";
const reduced = () => window.matchMedia(REDUCE).matches;
function subscribeReduced(onChange: () => void) {
  const mq = window.matchMedia(REDUCE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
const narrow = () => window.matchMedia("(max-width: 767px)").matches;
const number = (s: string) => Number(s.replace(/[^\d.]/g, "")) || 0;
/** A step's pieces come in one after another: `--d` is each one's delay in ms. */
const delay = (ms: number) => ({ "--d": ms }) as React.CSSProperties;
/** The commitments' bars and dots, fading step by step from the first. */
const STACK_FADE = [1, 0.86, 0.72, 0.6, 0.48, 0.38];

/** Words with a hyphen never break at it ("To-do"). */
function Line({ text }: { text: string }) {
  return text.split(" ").map((w, i) => (
    <span key={i}>
      {i > 0 && " "}
      {w.includes("-") ? <span className="whitespace-nowrap">{w}</span> : w}
    </span>
  ));
}

/** A figure counting up from zero to its value as its step comes in. */
function CountUp({ value, on, ms = 900, wait = 120 }: { value: string; on: boolean; ms?: number; wait?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !on || reduced()) return;
    const target = number(value);
    let raf = 0;
    let t0: number | null = null;
    el.textContent = "0";
    const tick = (t: number) => {
      if (t0 === null) t0 = t + wait;
      const k = Math.max(0, Math.min(1, (t - t0) / ms));
      el.textContent = k >= 1 ? value : Math.round(target * (1 - Math.pow(1 - k, 3))).toLocaleString("en-US");
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.textContent = value;
    };
  }, [value, on, ms, wait]);
  return (
    <span ref={ref} key={value}>
      {value}
    </span>
  );
}

/** What was said, typed in as its step comes in. */
function TypeIn({ text, on }: { text: string; on: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !on || reduced()) return;
    let i = 0;
    let t: ReturnType<typeof setTimeout>;
    el.textContent = "";
    const step = () => {
      el.textContent = text.slice(0, ++i);
      if (i < text.length) t = setTimeout(step, 45);
    };
    t = setTimeout(step, 350);
    return () => {
      clearTimeout(t);
      el.textContent = text;
    };
  }, [text, on]);
  return <span ref={ref}>{text}</span>;
}

function Fig({ f, figures, on, wait }: { f: FlowFig; figures: Figures; on: boolean; wait?: number }) {
  return <CountUp value={figures[f.fig] ?? f.value} on={on} ms={f.countMs} wait={wait ?? (f.countMs ? 150 : 120)} />;
}

function Say({ text, on }: { text: string; on: boolean }) {
  const level = useMotionValue(1);
  return (
    <span className="say">
      <GlassOrb level={level} className="size-10" />
      <span>
        <TypeIn text={text} on={on} />
        <span className="caret" aria-hidden />
      </span>
    </span>
  );
}

function isWeek(x: unknown): x is WeekDay[] {
  return Array.isArray(x) && x.length === 7 && x.every((d) => d && typeof d.day === "string" && typeof d.work === "number" && typeof d.personal === "number");
}

function Viz({ viz, figures, week, on }: { viz: FlowViz; figures: Figures; week: WeekDay[] | null; on: boolean }) {
  switch (viz.kind) {
    case "stack":
      return (
        <div className="viz">
          <div className="cbar" aria-hidden>
            {viz.items.map((it, k) => (
              <i key={it.label} style={{ "--w": it.value, "--k": k, opacity: STACK_FADE[k] ?? 0.38 } as React.CSSProperties} />
            ))}
          </div>
          <ul className="clist2">
            {viz.items.map((it, k) => (
              <li key={it.label} style={{ "--k": k } as React.CSSProperties}>
                <span>
                  <i style={{ opacity: STACK_FADE[k] ?? 0.38 }} />
                  {it.label}
                </span>
                <b>{it.value.toLocaleString("en-US")}</b>
              </li>
            ))}
          </ul>
        </div>
      );
    case "share": {
      const rest = figures[viz.rest.fig] ?? viz.rest.value;
      const part = figures[viz.part.fig] ?? viz.part.value;
      return (
        <div className="viz ri" style={delay(160)}>
          <div className="lbar" aria-hidden>
            <i className="c" style={{ flexGrow: number(rest) }} />
            <i className="l" style={{ flexGrow: number(part) }} />
          </div>
          <div className="lbar-key">
            <span>
              <em className="bg-line" />
              {viz.rest.label} <b>{rest}</b>
            </span>
            <span>
              <em className="bg-b2" />
              {viz.part.label} <b>{part}</b>
            </span>
          </div>
        </div>
      );
    }
    case "split":
      return (
        <div className="viz ri" style={delay(120)}>
          <div className="split" aria-hidden>
            {viz.parts.map((p) => (
              <i key={p.label} className={p.tone} style={{ "--from": p.from, "--to": p.pct } as React.CSSProperties}>
                {p.pct}%
              </i>
            ))}
          </div>
          <div className="split-key">
            {viz.parts.map((p) => (
              <span key={p.label}>
                <em className={p.tone === "soft" ? "bg-b3" : "bg-b2"} />
                {p.label}{" "}
                <b>
                  {p.prefix} {figures[p.fig] ?? p.value}
                </b>
              </span>
            ))}
          </div>
        </div>
      );
    case "pills":
      return (
        <div className="viz pills">
          {viz.items.map((p, k) => (
            <span key={p.label} className="pill ri" style={delay(220 + k * 120)}>
              <i className={p.tone === "list-1" ? "bg-list-1" : "bg-list-2"} />
              {p.label}
            </span>
          ))}
        </div>
      );
    case "say":
      return (
        <div className="viz ri" style={delay(120)}>
          <Say text={viz.text} on={on} />
        </div>
      );
    case "chips":
      return (
        <div className="viz chips">
          {viz.items.map((c, k) => (
            <span key={c.label} className="chip ri" style={delay(200 + k * 120)}>
              {c.tone && <i className="bg-list-2" />}
              {c.label}
            </span>
          ))}
        </div>
      );
    case "week":
      return (
        <div className="viz mweek" role="group" aria-label={viz.label}>
          {(week ?? viz.days).map((d, i) => (
            <span key={d.day} className={cx("tile ri", d.day === viz.highlight && "on")} style={delay(160 + i * 70)}>
              <b>{d.day}</b>
              {d.work > 0 && (
                <small>
                  <em className="w">{d.work}</em> {viz.words.work}
                </small>
              )}
              {d.personal > 0 && (
                <small>
                  <em className="p">{d.personal}</em> {viz.words.personal}
                </small>
              )}
              {!d.work && !d.personal && <small>{viz.words.free}</small>}
            </span>
          ))}
        </div>
      );
    case "tick":
      return (
        <div className="viz ri" style={delay(120)}>
          <div className="tickrow">
            <span className="c">
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="m7.5 12.5 3 3 6-6.5" />
              </svg>
            </span>
            <span className="t">{viz.label}</span>
          </div>
        </div>
      );
  }
}

function Step({ step, figures, week, on }: { step: FlowStep; figures: Figures; week: WeekDay[] | null; on: boolean }) {
  const { big, viz } = step;
  return (
    <>
      <p className="line ri">{step.line}</p>
      {big && (
        <p className="big ri" style={delay(viz ? 80 : 140)}>
          {big.prefix} <Fig f={big} figures={figures} on={on} />
          {big.suffix && <small>{big.suffix}</small>}
        </p>
      )}
      {viz && <Viz viz={viz} figures={figures} week={week} on={on} />}
    </>
  );
}

export function TemplateFlow({ tour }: { tour: Tour }) {
  const chapter = useRef<HTMLDivElement>(null);
  const intro = useRef<HTMLDivElement>(null);
  const closing = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(tour.first);
  const still = useSyncExternalStore(subscribeReduced, reduced, () => false);
  const [meshy, setMeshy] = useState(false);
  const [figures, setFigures] = useState<Figures>({});
  const [week, setWeek] = useState<WeekDay[] | null>(null);
  const count = tour.steps.length + 2;

  // Where the bands sit, and which step is in view.
  useEffect(() => {
    const el = chapter.current;
    const bi = intro.current;
    const bc = closing.current;
    if (!el || !bi || !bc) return;
    const steps = [...el.querySelectorAll<HTMLElement>(".step")];
    const phone = el.querySelector<HTMLElement>(".ch-phone")!;

    // On a wide screen: the intro's full box, and a full screen around the closing line. On a phone: the intro with the
    // phone above it, and the closing line with room behind the phone that stays at the top.
    const layout = () => {
      const first = steps[0];
      const last = steps[steps.length - 1];
      if (narrow()) {
        el.style.setProperty("--hh", `${phone.offsetHeight}px`);
        Object.assign(bi.style, { top: "0px", height: `${first.offsetTop + first.offsetHeight}px` });
        Object.assign(bc.style, { top: `calc(${last.offsetTop}px - var(--ext))`, height: `calc(${last.offsetHeight}px + var(--ext))` });
      } else {
        Object.assign(bi.style, { top: `${first.offsetTop}px`, height: `${first.offsetHeight}px` });
        Object.assign(bc.style, { top: `calc(${last.offsetTop + last.offsetHeight / 2}px - 50svh)`, height: "100svh" });
      }
    };

    let current = tour.first;
    const pick = () => {
      const vh = window.innerHeight;
      const small = narrow();
      const line = small ? (Math.max(0, phone.getBoundingClientRect().bottom) + vh) / 2 : vh / 2;
      let n: number | null = null;
      steps.forEach((s, i) => {
        const r = s.getBoundingClientRect();
        if (r.top <= line && r.bottom >= line) n = i + 1;
      });
      if (n === null) {
        if (steps[0].getBoundingClientRect().top > line) n = tour.first;
        else if (steps[steps.length - 1].getBoundingClientRect().bottom < line) n = steps.length;
        else n = current;
      }
      current = n;
      setActive(n);
      const s0 = steps[n - 1];
      setMeshy(small && !!s0 && (n === 1 || n === steps.length) && s0.getBoundingClientRect().top <= phone.getBoundingClientRect().bottom + 4);
    };

    let frame = 0;
    const ask = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          pick();
        });
    };
    layout();
    ask();
    const ro = new ResizeObserver(() => {
      layout();
      ask();
    });
    ro.observe(el);
    let gone = false;
    document.fonts?.ready.then(() => {
      if (gone) return;
      layout();
      ask();
    });
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      ro.disconnect();
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
    };
  }, [tour.first]);

  // A light wheel guard, as full-page scrollers do it: one gesture moves one step, and never two, however hard the flick,
  // while a fresh swipe is taken at once. The first event of a gesture scrolls to the next (or previous) stop in a quick
  // ease-out; events are ignored while that runs. Once it lands, a new gesture starts as soon as the wheel has been
  // quiet for a moment, or a push rises against the decaying momentum tail; the tail itself is ignored. CSS snapping
  // (every step a stop, as on the landing) still serves the keyboard, touch and the scrollbar.
  useEffect(() => {
    const root = document.documentElement;
    const QUIET_MS = 90;
    const MOVE_MS = 450;
    const stops = () => {
      const vh = window.innerHeight;
      const max = root.scrollHeight - vh;
      return [...document.querySelectorAll<HTMLElement>(".flow .step, .endrow")]
        .map((el) => {
          const align = getComputedStyle(el).scrollSnapAlign.split(" ").pop();
          const r = el.getBoundingClientRect();
          const top = r.top + window.scrollY;
          const y = align === "start" ? top : align === "end" ? top + r.height - vh : top + r.height / 2 - vh / 2;
          return Math.round(Math.max(0, Math.min(max, y)));
        })
        .sort((a, b) => a - b);
    };
    let moving = false;
    let lastT = 0;
    let lastAbs = 0;
    let raf = 0;
    const jump = (y: number) => window.scrollTo({ top: y, behavior: "instant" });
    const land = (to: number) => {
      jump(to);
      root.style.scrollSnapType = "";
      root.style.scrollBehavior = "";
      moving = false;
    };
    const move = (to: number) => {
      if (reduced()) {
        jump(to);
        return;
      }
      // Snapping would pull each frame of the glide to a stop, so it rests until the glide lands on one.
      moving = true;
      root.style.scrollSnapType = "none";
      root.style.scrollBehavior = "auto";
      const from = window.scrollY;
      const t0 = performance.now();
      const frame = (t: number) => {
        const k = Math.min(1, (t - t0) / MOVE_MS);
        if (k >= 1) {
          raf = 0;
          land(to);
          return;
        }
        jump(from + (to - from) * (1 - Math.pow(1 - k, 3)));
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      const now = performance.now();
      const abs = Math.abs(e.deltaY);
      const fresh = !moving && (now - lastT > QUIET_MS || (abs > lastAbs * 1.5 && abs - lastAbs >= 4));
      lastT = now;
      lastAbs = abs;
      if (!fresh || abs < 4) return;
      const y = window.scrollY;
      const ys = stops();
      const to = e.deltaY > 0 ? ys.find((v) => v > y + 2) : ys.reverse().find((v) => v < y - 2);
      if (to !== undefined) move(to);
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(raf);
      root.style.scrollSnapType = "";
      root.style.scrollBehavior = "";
    };
  }, []);

  const onMessage = (d: DemoMessage) => {
    const f = d.figures;
    if (!f) return;
    const read: Figures = {};
    for (const [k, v] of Object.entries(f)) if (typeof v === "string") read[k] = v;
    setFigures(read);
    if (isWeek(f.tiles)) setWeek(f.tiles);
  };

  const isOn = (i: number) => still || active === i + 1;
  return (
    <section className="flow" style={tour.accent ? ({ "--tour-accent": tour.accent } as React.CSSProperties) : undefined}>
      <div ref={chapter} className={cx("chapter", meshy && "meshy")}>
        <MeshBackdrop ref={intro} seed={7} className="mesh-band" />
        <MeshBackdrop ref={closing} seed={23} className="mesh-band mesh-band-closing" />
        <div className="ch-phone">
          <div className="pin">
            <DemoPhone demo={tour.demo} title={tour.phoneTitle} step={Math.max(tour.first, active - 1)} onMessage={onMessage} />
          </div>
        </div>
        <div className="ch-steps">
          <div className={cx("step intro", isOn(0) && "on")}>
            <div className="step-in">
              <p className="line ri">
                <Line text={tour.intro} />
              </p>
            </div>
          </div>
          {tour.steps.map((s, i) => (
            <div key={s.line} className={cx("step", isOn(i + 1) && "on")}>
              <div className="step-in">
                <Step step={s} figures={figures} week={week} on={isOn(i + 1)} />
              </div>
            </div>
          ))}
          <div className={cx("step closing", isOn(count - 1) && "on")}>
            <div className="step-in">
              <p className="line ri">
                <Line text={tour.closing} />
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
