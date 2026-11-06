"use client";

/**
 * "You just speak." as one sequence (anime.js timeline, looping calmly):
 *  1. The record button (GlassOrb) sits in the middle, rings pulsing out from it (Magic UI Ripple).
 *  2. The rings settle and a dark glass pill grows out of it unevenly: the left end runs far left carrying the button,
 *     the right end moves only a little (one 380 ms ease-out motion).
 *  3. What was said types in (about 28 ms a character): a glowing blue caret sweeps across, casting a cone of light.
 *  4. The words resolve into what was filed (Diary · Dr Tan · Fri 6 Nov · 3:00 PM, identical plain chips) and "Saved
 *     to Diary".
 *  5. The Diary's Appointments table, there from the start but faded, comes to full strength as the chips travel down
 *     along a short arc and land as a new row at the
 *     top (#187), the rows below make room, and the new row's light-blue tint fades.
 *  6. Everything folds back into the button, and it starts again.
 * Reduced motion: the finished state, still.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { animate as animateMotion, useMotionValue } from "motion/react";
import { createTimeline, stagger, utils } from "animejs";
import { GlassOrb } from "@/components/GlassOrb";
import { Ripple } from "@/components/magicui/Ripple";
import { cx } from "@/components/ui";

const SAID = "Dentist, Dr Tan, Friday 3 pm";
/** The table the entry is filed into, and the app it belongs to. */
const APP = "Diary";
/** The filed values and the column each lands in. */
const FILED: { label: string; to: string }[] = [
  { label: "Dr Tan", to: "who" },
  { label: "Fri 6 Nov", to: "day" },
  { label: "3:00 PM", to: "time" },
];
type Row = { id: number; what: string; who: string; day: string; time: string; added: string };
const NEW_ROW: Row = { id: 187, what: "Dentist", who: "Dr Tan", day: "Fri 6 Nov", time: "3:00 PM", added: "2026-10-31" };
const ROWS: Row[] = [
  { id: 186, what: "Haircut", who: "Kim's Barber", day: "Sun 1 Nov", time: "11:00 AM", added: "2026-10-30" },
  { id: 185, what: "Car service", who: "Auto City", day: "Mon 2 Nov", time: "9:00 AM", added: "2026-10-29" },
  { id: 184, what: "Call", who: "Mei Ling", day: "Tue 3 Nov", time: "8:30 PM", added: "2026-10-28" },
  { id: 183, what: "School meeting", who: "Ms Rao", day: "Thu 5 Nov", time: "4:00 PM", added: "2026-10-27" },
];
/** ID / What / With / Day / Time / Added; a phone shows What / With / Day. */
const GRID = "grid grid-cols-[1.4fr_1fr_1.1fr] items-center gap-3 px-3 sm:grid-cols-[2.75rem_1.5fr_1fr_1.2fr_1fr_1.1fr] sm:px-4";
const TINT = "#e0e9ff";
/** The table before anything is said: there, but faded and greyed. */
const STALE = { opacity: 0.38, filter: "saturate(0.3)" };
/** Every filed value looks the same: plain text on a quiet glass chip, no icons. */
const CHIP = "shrink-0 whitespace-nowrap rounded-full bg-white/[0.09] px-2.5 py-1 text-[12px] font-medium text-white/90 sm:px-3 sm:text-[14px]";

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
    const ripple = q("ripple");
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
    const FLIGHT = 480;
    const STAGGER = 40;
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

    // The pill grows out of the orb unevenly: its left end runs far left carrying the orb, its right end moves a little.
    // Both are one 380 ms ease-out motion. In the pill's own box (which spans from the orb's resting centre to the
    // stage's right edge), the starting shape is a short pill around the centred orb.
    const MOVE = 380;
    const closed = () => {
      const W = el.offsetWidth;
      const box = pill.offsetWidth;
      const orbCentre = W / 2 - (W - box); // the centred orb's middle, in the pill's box
      const left = Math.max(0, orbCentre - 0.14 * W);
      const right = Math.max(0, 0.16 * W);
      return `inset(0px ${right}px 0px ${left}px round 999px)`;
    };
    const OPEN = "inset(0px 0px 0px 0px round 999px)";

    // The very start of the scene: the orb centred and still, nothing said yet, the table there but stale.
    const toStart = () => {
      reset();
      setLive(false);
      utils.set(orb, { x: centre() });
      utils.set(pill, { opacity: 0 });
      utils.set([ripple, caret, cone, tick], { opacity: 0 });
      utils.set(table, { opacity: STALE.opacity, filter: STALE.filter });
    };
    toStart();
    // One run, start to the row settled, takes about 3.3 s; then it holds, folds back and loops.
    const tl = createTimeline({ autoplay: false, loop: true, loopDelay: 300, defaults: { ease: "outCubic" } });
    tl.add(ripple, { opacity: [0, 1], duration: 150 }, 0)
      // The orb sits in its ripple, then the ripple settles and the pill opens.
      .add(ripple, { opacity: 0, duration: 150 }, 500)
      .call(() => utils.set(pill, { clipPath: closed() }), 600)
      .add(pill, { opacity: [0, 1], duration: 100, ease: "linear" }, 600)
      .add(pill, { clipPath: [closed, OPEN], duration: MOVE, ease: "outExpo" }, 600)
      .add(orb, { x: [centre, 0], duration: MOVE, ease: "outExpo" }, 600)
      // Once open, the pill stops clipping, so the chips can fly out of it later.
      .call(() => (pill.style.clipPath = "none"), 990)
      .call(() => setLive(true), 650)
      .add([caret, cone], { opacity: [0, 1], duration: 120 }, 950)
      // About 28 ms a character.
      .add(sweep, { p: [0, 1], duration: SAID.length * 28, ease: "linear", onUpdate: draw }, 1000)
      .call(() => setLive(false), 1850)
      .add([caret, cone], { opacity: 0, duration: 150 }, 1850)
      // The words become what was filed.
      .add(transcript, { opacity: [1, 0], filter: ["blur(0px)", "blur(6px)"], duration: 180 }, 1880)
      .add(chips, { opacity: [0, 1], y: [8, 0], duration: 250, delay: stagger(40) }, 1950)
      .add(tick, { opacity: [0, 1], y: [6, 0], duration: 250 }, 2100)
      // The data flows into the table, which comes to life as the new row lands.
      .call(prepare, 2230)
      .add(table, { opacity: [STALE.opacity, 1], filter: [STALE.filter, "saturate(1)"], duration: 300 }, 2250)
      .add(newRow, { height: [0, () => refRow.offsetHeight], backgroundColor: TINT, duration: 400 }, 2250)
      .add(flight, { p: [0, 1], duration: FLIGHT + STAGGER * 3, ease: "linear", onUpdate: drawFlight }, 2250)
      .add(tag, { scale: [1, 1.08, 1], duration: 300, ease: "outQuad" }, 2700)
      .add(newCells, { opacity: [0, 1], duration: 200, delay: stagger(40) }, 2700)
      .add(newRow, { backgroundColor: [TINT, "#ffffff"], duration: 1200, ease: "outQuad" }, 2950)
      // Hold, then fold back: the same uneven motion, reversed.
      .add(tick, { opacity: 0, duration: 250, ease: "inCubic" }, 5200)
      .add(table, { opacity: STALE.opacity, filter: STALE.filter, duration: 350, ease: "inOutQuad" }, 5200)
      .add([...chips], { opacity: 0, duration: 200 }, 5200)
      .add(newRow, { height: 0, duration: 300, ease: "inOutCubic" }, 5450)
      .add(pill, { clipPath: [OPEN, closed], duration: MOVE, ease: "inOutCubic" }, 5450)
      .add(orb, { x: [0, centre], duration: MOVE, ease: "inOutCubic" }, 5450)
      .add(pill, { opacity: 0, duration: 120, ease: "linear" }, 5800)
      .call(reset, 5950);

    // Play while the scene is in place (and so the travelling orb has landed): start as soon as it is nearly there,
    // start over on every return, and go back to the start the moment it scrolls away, so the orb is centred for the
    // next arrival. Scrolling is never held: the page snaps to the scene, and the visitor can move on at any time.
    const section = root.closest("section");
    let active = false;
    let visits = 0;
    const check = () => {
      if (!section) return;
      const top = section.getBoundingClientRect().top;
      const vh = window.innerHeight;
      if (!active && Math.abs(top) < vh * 0.15) {
        active = true;
        visits += 1;
        toStart();
        tl.restart();
        tl.speed = visits > 1 ? 1.5 : 1;
      } else if (active && Math.abs(top) > vh * 0.5) {
        active = false;
        tl.pause();
        toStart();
      }
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
      tl.revert();
    };
  }, [reduced]);

  const hidden = !reduced && "opacity-0";

  return (
    <div ref={rootRef} className="flex w-full flex-col items-center">
      <p className="sr-only">
        You say “{SAID}”. storelah saves it to your {APP} as a new entry: Dentist, Dr Tan, Fri 6 Nov, 3:00 PM.
      </p>

      <div ref={stage} aria-hidden className="relative z-10 h-16 w-[min(34rem,100%)] sm:h-[4.75rem]">
        {/* Rings pulse out from the centred button before anything is said (Magic UI Ripple). */}
        <div
          data-part="ripple"
          className={cx(
            "pointer-events-none absolute left-1/2 top-1/2 size-[26rem] -translate-x-1/2 -translate-y-1/2 [mask-image:radial-gradient(closest-side,#000_40%,transparent)]",
            hidden,
          )}
        >
          {!reduced && <Ripple mainCircleSize={104} mainCircleOpacity={0.26} numCircles={5} color="143 184 255" />}
        </div>

        {/* The pill grows out of the button: its left end runs far left with it, its right end moves a little. */}
        <div
          data-part="pill"
          className="absolute inset-y-0 left-8 right-0 rounded-full border border-white/10 bg-[#0c0f16]/90 shadow-[inset_0_1px_0_rgb(255_255_255/0.06)] backdrop-blur sm:left-[2.375rem]"
          style={reduced ? undefined : { opacity: 0 }}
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
              <span data-part="chip" data-to="app" className={cx(CHIP, hidden)}>
                {APP}
              </span>
              {FILED.map((f) => (
                <span
                  key={f.label}
                  data-part="chip"
                  data-to={f.to}
                  className={cx(CHIP, hidden)}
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
        <div data-part="orb" data-orb-anchor="speak" className="absolute left-0 top-0 z-10">
          <GlassOrb level={level} live={live} className="size-16 sm:size-[4.75rem]" />
        </div>
      </div>

      <p data-part="tick" aria-hidden className={cx("mt-5 text-[13px] font-medium text-white/65", hidden)}>
        Saved to {APP}
      </p>

      {/* The Diary's Appointments table, as the app draws it. */}
      <div
        data-part="table"
        aria-hidden
        className="relative mt-7 w-[min(46rem,100%)] overflow-hidden rounded-[18px] bg-white text-left shadow-[0_24px_60px_-30px_rgb(0_0_0/0.55)] sm:mt-8"
        style={reduced ? undefined : STALE}
      >
        <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-3.5">
          <p className="text-[14px] font-medium text-ink sm:text-[15px]">Appointments</p>
          <span data-part="tag" data-target="app" className="rounded-full bg-[#eef2ff] px-2.5 py-0.5 text-[12px] font-semibold text-brand">
            {APP}
          </span>
        </div>
        <div className="mx-3 mb-3 overflow-hidden rounded-[12px] border border-[#e8e8eb] text-[12px] sm:mx-4 sm:mb-4 sm:text-[13px]">
          <div className={cx(GRID, "h-8 bg-[#f6f6f7] text-[11px] text-ink-3 sm:text-[12px]")}>
            <span className="max-sm:hidden">ID</span>
            <span>What</span>
            <span>With</span>
            <span>Day</span>
            <span className="max-sm:hidden">Time</span>
            <span className="max-sm:hidden">Added</span>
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
      <span {...cell("what", "font-medium")}>{row.what}</span>
      <span {...cell("who")}>{row.who}</span>
      <span {...cell("day")}>{row.day}</span>
      <span {...cell("time", "max-sm:hidden")}>{row.time}</span>
      <span {...cell("added", "text-ink-2 max-sm:hidden")}>{row.added}</span>
    </div>
  );
}
