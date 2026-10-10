"use client";

/**
 * "You just speak." as one sequence (anime.js timeline, looping calmly):
 *  1. The record button (GlassOrb) sits in the middle.
 *  2. It slides left and a dark glass pill opens to its right, from behind it.
 *  3. What was said types in: a glowing blue caret sweeps across, casting a soft cone of light over the words.
 *  4. The words resolve into what was filed (Spending · RM 5.00 · Food · Cash) and a small "Saved to Spending" tick.
 *  5. The Spending app's table rises into view; the chips travel down along a short arc and land as a new row at the
 *     top (#187), the rows below make room, and the new row's light-blue tint fades.
 *  6. Everything folds back into the button, and it starts again.
 * Reduced motion: the finished state, still.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { animate as animateMotion, useMotionValue } from "motion/react";
import { createTimeline, stagger, utils } from "animejs";
import { GlassOrb } from "@/components/GlassOrb";
import { cx } from "@/components/ui";

const SAID = "Nasi lemak, five ringgit, cash";
/** The filed values and the column each lands in. */
const FILED: { label: string; to: string }[] = [
  { label: "RM 5.00", to: "amount" },
  { label: "Food", to: "category" },
  { label: "Cash", to: "payment" },
];
type Row = { id: number; item: string; amount: string; category: string; payment: string; date: string };
const NEW_ROW: Row = { id: 187, item: "Nasi lemak", amount: "RM 5.00", category: "Food", payment: "Cash", date: "2026-10-10" };
const ROWS: Row[] = [
  { id: 186, item: "Grab to work", amount: "RM 55.30", category: "Transport", payment: "Card", date: "2026-10-10" },
  { id: 185, item: "Cinema", amount: "RM 55.30", category: "Entertainment", payment: "Card", date: "2026-10-10" },
  { id: 184, item: "Lunch", amount: "RM 47.90", category: "Food", payment: "Card", date: "2026-10-10" },
  { id: 183, item: "Petrol", amount: "RM 58.10", category: "Transport", payment: "E-wallet", date: "2026-10-09" },
];
/** ID / Item / Amount / Category / Payment / Date; a phone shows Item / Amount / Category. */
const GRID = "grid grid-cols-[1.4fr_1fr_1.1fr] items-center gap-3 px-3 sm:grid-cols-[2.75rem_1.5fr_1fr_1.2fr_1fr_1.1fr] sm:px-4";
const TINT = "#e0e9ff";

const REDUCE = "(prefers-reduced-motion: reduce)";
function subscribeReduced(onChange: () => void) {
  const mq = window.matchMedia(REDUCE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function SpeakSequence() {
  const level = useMotionValue(1);
  const [live, setLive] = useState(false);
  const reduced = useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCE).matches, () => false);
  const rootRef = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!live) {
      level.set(1);
      return;
    }
    const pulse = animateMotion(level, [1, 1.05, 1.02, 1.07, 1.01, 1.04, 1], { duration: 1.3, repeat: Infinity, ease: "easeInOut" });
    return () => pulse.stop();
  }, [live, level]);

  useEffect(() => {
    const root = rootRef.current;
    const el = stage.current;
    if (!root || !el || reduced) return;
    const q = (s: string) => root.querySelector<HTMLElement>(`[data-part="${s}"]`)!;
    const orb = q("orb");
    const pill = q("pill");
    const words = q("words");
    const lit = q("lit");
    const caret = q("caret");
    const cone = q("cone");
    const transcript = q("transcript");
    const chips = [...root.querySelectorAll<HTMLElement>("[data-part='chip']")];
    const tick = q("tick");
    const table = q("table");
    const tag = q("tag");
    const newRow = q("newrow");
    const newCells = [...root.querySelectorAll<HTMLElement>("[data-part='newcell']")];
    const refRow = q("refrow");

    // Distance from the orb's resting place (left) to the middle of the stage.
    const centre = () => el.offsetWidth / 2 - orb.offsetWidth / 2;
    const sweep = { p: 0 };
    const draw = () => {
      const x = sweep.p * words.offsetWidth;
      lit.style.width = `${x}px`;
      caret.style.transform = `translateX(${x}px)`;
      cone.style.transform = `translate(${x}px, -50%)`;
    };

    // The chips fly into the table: each along a short arc (sideways first, then down) to its cell in the new row. The
    // flight is a function of one progress value the timeline drives, so it always agrees with the rest of the scene.
    let flights: { dx: number; dy: number }[] = [];
    const prepare = () => {
      const rowH = refRow.offsetHeight;
      const rowTop = newRow.getBoundingClientRect().top;
      flights = chips.map((chip) => {
        const cell = root.querySelector<HTMLElement>(`[data-target="${chip.dataset.to}"]`);
        const target = cell && cell.offsetParent ? cell : newRow;
        const c = chip.getBoundingClientRect();
        const t = target.getBoundingClientRect();
        const onTag = target === tag;
        return {
          dx: (onTag ? t.left + t.width / 2 - c.width / 2 : t.left) - c.left,
          dy: (onTag ? t.top + t.height / 2 : rowTop + rowH / 2) - (c.top + c.height / 2),
        };
      });
    };
    const FLIGHT = 900;
    const STAGGER = 90;
    const flight = { p: 0 };
    const drawFlight = () => {
      const ms = flight.p * (FLIGHT + STAGGER * (chips.length - 1));
      chips.forEach((chip, i) => {
        const f = flights[i];
        if (!f) return;
        const k = Math.min(1, Math.max(0, (ms - i * STAGGER) / FLIGHT));
        const outQuad = 1 - (1 - k) * (1 - k);
        utils.set(chip, { x: f.dx * outQuad, y: f.dy * k * k, opacity: k < 0.88 ? 1 : Math.max(0, 1 - (k - 0.88) / 0.12) });
      });
    };

    const reset = () => {
      sweep.p = 0;
      draw();
      flight.p = 0;
      utils.set(chips, { x: 0, y: 0, opacity: 0 });
      utils.set(newRow, { height: 0, backgroundColor: "#ffffff" });
      utils.set(newCells, { opacity: 0 });
      utils.set(transcript, { opacity: 1, filter: "blur(0px)" });
    };

    utils.set(orb, { x: centre() });
    const OPEN = "inset(0% 0% 0% 0% round 999px)";
    const SHUT = "inset(0% 100% 0% 0% round 999px)";
    const tl = createTimeline({ loop: true, loopDelay: 900, defaults: { ease: "outCubic" } });
    tl.add(orb, { x: [centre, 0], duration: 700, ease: "inOutCubic" }, 600)
      .add(pill, { clipPath: [SHUT, OPEN], duration: 750, ease: "inOutCubic" }, 750)
      // Once open, the pill stops clipping, so the chips can fly out of it later.
      .call(() => (pill.style.clipPath = "none"), 1520)
      .call(() => setLive(true), 1400)
      .add([caret, cone], { opacity: [0, 1], duration: 250 }, 1400)
      .add(sweep, { p: [0, 1], duration: 2100, ease: "linear", onUpdate: draw }, 1500)
      .call(() => setLive(false), 3700)
      .add([caret, cone], { opacity: 0, duration: 400 }, 3800)
      // The words become what was filed.
      .add(transcript, { opacity: [1, 0], filter: ["blur(0px)", "blur(6px)"], duration: 350 }, 4100)
      .add(chips, { opacity: [0, 1], y: [8, 0], duration: 420, delay: stagger(90) }, 4350)
      .add(tick, { opacity: [0, 1], y: [6, 0], duration: 420 }, 4800)
      // The Spending table rises; the data flows into it.
      .add(table, { opacity: [0, 1], y: [48, 0], duration: 650 }, 5000)
      .call(prepare, 5850)
      .add(newRow, { height: [0, () => refRow.offsetHeight], backgroundColor: TINT, duration: 520 }, 5900)
      .add(flight, { p: [0, 1], duration: FLIGHT + STAGGER * 3, ease: "linear", onUpdate: drawFlight }, 5900)
      .add(tag, { scale: [1, 1.08, 1], duration: 420, ease: "outQuad" }, 6760)
      .add(newCells, { opacity: [0, 1], duration: 260, delay: stagger(60) }, 6780)
      .add(newRow, { backgroundColor: [TINT, "#ffffff"], duration: 1500, ease: "outQuad" }, 7400)
      // Fold back.
      .add(tick, { opacity: 0, duration: 400, ease: "inCubic" }, 9000)
      .add(table, { opacity: 0, y: 32, duration: 400, ease: "inCubic" }, 9000)
      .add(pill, { clipPath: [OPEN, SHUT], duration: 650, ease: "inOutCubic" }, 9200)
      .add(orb, { x: centre, duration: 700, ease: "inOutCubic" }, 9500)
      .call(reset, 10300);

    const io = new IntersectionObserver(([e]) => (e.isIntersecting ? tl.play() : tl.pause()), { threshold: 0.3 });
    io.observe(el);
    return () => {
      io.disconnect();
      tl.revert();
    };
  }, [reduced]);

  const hidden = !reduced && "opacity-0";

  return (
    <div ref={rootRef} className="flex w-full flex-col items-center">
      <p className="sr-only">
        You say “{SAID}”. storelah saves it to your Spending app as a new entry: Nasi lemak, RM 5.00, Food, Cash.
      </p>

      <div ref={stage} aria-hidden className="relative z-10 h-16 w-[min(34rem,100%)] sm:h-[4.75rem]">
        {/* The pill opens to the right of the button, from behind it. */}
        <div
          data-part="pill"
          className="absolute inset-y-0 left-8 right-0 rounded-full border border-white/10 bg-[#0c0f16]/90 shadow-[inset_0_1px_0_rgb(255_255_255/0.06)] backdrop-blur sm:left-[2.375rem]"
          style={reduced ? undefined : { clipPath: "inset(0% 100% 0% 0% round 999px)" }}
        >
          <div className="absolute inset-y-0 left-10 right-4 flex items-center sm:left-16 sm:right-5">
            {/* What was said: dim words, lit up to the caret. */}
            <div data-part="transcript" className="relative whitespace-nowrap text-[15px] font-medium tracking-[-0.02em] sm:text-[19px]" style={reduced ? { opacity: 0 } : undefined}>
              <span data-part="words" className="text-white/25">
                {SAID}
              </span>
              <span data-part="lit" className="absolute inset-y-0 left-0 w-0 overflow-hidden text-white">
                {SAID}
              </span>
            </div>
            {/* What was filed. */}
            <div className="absolute inset-0 flex items-center gap-1 sm:gap-2">
              <span
                data-part="chip"
                data-to="app"
                className={cx("flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-brand py-1 pl-1 pr-2.5 text-[12px] font-semibold text-white sm:text-[14px]", hidden)}
              >
                <Image src="/app-icons/wallet.webp" alt="" width={40} height={40} className="size-5 sm:size-6" />
                Spending
              </span>
              {FILED.map((f) => (
                <span
                  key={f.label}
                  data-part="chip"
                  data-to={f.to}
                  className={cx("shrink-0 whitespace-nowrap rounded-full bg-white/[0.08] px-2 py-1 text-[12px] font-medium text-white/85 sm:px-3 sm:text-[14px]", hidden)}
                >
                  {f.label}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* The caret and its cone of light (outside the pill, so the light spills over the stage). */}
        <div className="pointer-events-none absolute inset-y-0 left-[4.5rem] text-[15px] sm:left-[6.375rem] sm:text-[19px]">
          <span data-part="cone" className="speak-cone absolute left-0 top-1/2 opacity-0">
            <span className="speak-cone-fan" />
          </span>
          <span data-part="caret" className="speak-caret absolute left-0 top-1/2 -mt-[0.8em] h-[1.6em] w-[2px] rounded-full opacity-0" />
        </div>

        {/* The record button. */}
        <div data-part="orb" className="absolute left-0 top-0 z-10">
          <GlassOrb level={level} live={live} className="size-16 sm:size-[4.75rem]" />
        </div>
      </div>

      <p data-part="tick" aria-hidden className={cx("mt-5 flex items-center gap-2 text-[13px] font-medium text-white/70", hidden)}>
        <span className="grid size-[18px] place-items-center rounded-full bg-brand text-white">
          <svg viewBox="0 0 16 16" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="m3.5 8.5 3 3 6-7" />
          </svg>
        </span>
        Saved to Spending
      </p>

      {/* The Spending app's table, as the app draws it. */}
      <div
        data-part="table"
        aria-hidden
        className="relative mt-7 w-[min(46rem,100%)] overflow-hidden rounded-[18px] bg-white text-left shadow-[0_24px_60px_-30px_rgb(0_0_0/0.55)] sm:mt-8"
        style={reduced ? undefined : { opacity: 0 }}
      >
        <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-3.5">
          <p className="text-[14px] font-medium text-ink sm:text-[15px]">Expenses</p>
          <span data-part="tag" data-target="app" className="flex items-center gap-1.5 rounded-full bg-[#eef2ff] py-0.5 pl-0.5 pr-2.5 text-[12px] font-semibold text-brand">
            <Image src="/app-icons/wallet.webp" alt="" width={40} height={40} className="size-5" />
            Spending
          </span>
        </div>
        <div className="mx-3 mb-3 overflow-hidden rounded-[12px] border border-[#e8e8eb] text-[12px] sm:mx-4 sm:mb-4 sm:text-[13px]">
          <div className={cx(GRID, "h-8 bg-[#f6f6f7] text-[11px] text-ink-3 sm:text-[12px]")}>
            <span className="max-sm:hidden">ID</span>
            <span>Item</span>
            <span>Amount</span>
            <span>Category</span>
            <span className="max-sm:hidden">Payment</span>
            <span className="max-sm:hidden">Date</span>
          </div>
          <div data-part="newrow" className="overflow-hidden bg-white" style={reduced ? undefined : { height: 0 }}>
            <RowCells row={NEW_ROW} cellPart="newcell" hidden={!reduced} />
          </div>
          {ROWS.map((r, i) => (
            <div key={r.id} data-part={i === 0 ? "refrow" : undefined}>
              <RowCells row={r} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function RowCells({ row, cellPart, hidden }: { row: Row; cellPart?: string; hidden?: boolean }) {
  const cell = (target?: string, className?: string) => ({
    "data-part": cellPart,
    "data-target": cellPart ? target : undefined,
    className: cx("truncate", hidden && "opacity-0", className),
  });
  return (
    <div className={cx(GRID, "h-9 border-t border-[#ececee] text-ink sm:h-10")}>
      <span {...cell(undefined, "text-[11px] text-ink-3 max-sm:hidden")}>#{row.id}</span>
      <span {...cell("item", "font-medium")}>{row.item}</span>
      <span {...cell("amount")}>{row.amount}</span>
      <span {...cell("category")}>{row.category}</span>
      <span {...cell("payment", "max-sm:hidden")}>{row.payment}</span>
      <span {...cell("date", "text-ink-2 max-sm:hidden")}>{row.date}</span>
    </div>
  );
}
