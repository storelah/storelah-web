"use client";

/**
 * "You just speak.": one calm loop while the scene is in view.
 *  1. You talk: a soft wave (three thin glowing lines, tapered at both ends) rises and moves like a voice.
 *  2. You stop: the wave settles, and your words come up in its place, word by word out of a blur.
 *  3. A row opens at the top of the table while the bottom row makes way (so nothing else moves), and the words that
 *     matter drop softly into their cells, one after another: the item, the place, the amount ("129.50" lands as
 *     "RM 129.50"). The rest fade. What you didn't say, it works out: the category, and when.
 *  4. The row's blue tint fades; it holds, clears, and listens again.
 * The table is quiet glass on the dark: hairlines only, the amount on the right; on a phone each row is two lines, the
 * place under the item. Without script or with reduced motion: as the loop ends, the row your words made, still
 * (marketing.css); the words themselves have dropped into it, so they show once.
 */
import { useEffect, useId, useRef } from "react";
import { reducedMotion } from "@/components/landing/reduced-motion";
import { SPEAK, type SpeakCell } from "@/lib/landing";

/** The wave's lines: frequency, phase, and share of the height. */
const LINES = [
  [1, 0, 1],
  [1.5, 2.1, 0.7],
  [2.2, 4.2, 0.45],
] as const;
const EASE = "cubic-bezier(.22, 1, .36, 1)";
const COLUMNS: SpeakCell[] = ["item", "loc", "cat", "when", "amt"];

function Row({ cells, live }: { cells: Record<SpeakCell, string>; live?: boolean }) {
  return (
    <div className="sp-row">
      {COLUMNS.map((c) => (
        <span key={c} className={`c-${c}`} data-cell={live ? c : undefined}>
          {cells[c]}
        </span>
      ))}
    </div>
  );
}

export function SpeakSequence() {
  const root = useRef<HTMLDivElement>(null);
  const gradient = `sp-wave-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  useEffect(() => {
    const el = root.current;
    const section = el?.closest("section");
    if (!el || !section || reducedMotion()) return;
    const wave = el.querySelector<SVGSVGElement>(".sp-wave")!;
    const said = el.querySelector<HTMLElement>(".sp-said")!;
    const paths = [...wave.querySelectorAll("path")];
    const segs = [...said.querySelectorAll<HTMLElement>(".seg")];
    const words = [...said.querySelectorAll<HTMLElement>(".w")];
    const newWrap = el.querySelector<HTMLElement>(".sp-new")!;
    const newRow = newWrap.firstElementChild as HTMLElement;
    const cells = [...newRow.querySelectorAll<HTMLElement>("[data-cell]")];
    const oldWrap = el.querySelector<HTMLElement>(".sp-old")!;

    // The wave, its height moving like a voice.
    let level = 0;
    let amp = 0;
    let raf = 0;
    let t0 = 0;
    const draw = (now: number) => {
      const t = (now - t0) / 1000;
      amp += (level - amp) * 0.08;
      const voice = 0.35 + 0.65 * Math.abs(Math.sin(t * 4.4) * Math.cos(t * 1.7 + 0.4));
      const a = amp * (0.3 + 0.7 * voice) * 44;
      paths.forEach((p, i) => {
        const [f, ph, share] = LINES[i];
        let d = "";
        for (let j = 0; j <= 96; j++) {
          const x = j / 96;
          const env = Math.pow(Math.sin(Math.PI * x), 2);
          const y = 60 + Math.sin(x * Math.PI * (3 + f * 2) + t * (3 + i) * (i % 2 ? -1 : 1) + ph) * env * a * share;
          d += `${j ? "L" : "M"}${(x * 600).toFixed(1)} ${y.toFixed(2)}`;
        }
        p.setAttribute("d", d);
      });
      raf = requestAnimationFrame(draw);
    };
    const startWave = () => {
      if (raf) return;
      t0 = performance.now();
      raf = requestAnimationFrame(draw);
    };
    const stopWave = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };

    const STOP = Symbol("stop");
    let run = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const wait = (ms: number, id: number) =>
      new Promise<void>((ok, no) => {
        const t = setTimeout(() => {
          timers.delete(t);
          if (id === run) ok();
          else no(STOP);
        }, ms);
        timers.add(t);
      });
    const later = (ms: number, id: number, fn: () => void) => {
      const t = setTimeout(() => {
        timers.delete(t);
        if (id === run) fn();
      }, ms);
      timers.add(t);
    };
    const anim = (n: Element, kf: Keyframe[], o: KeyframeAnimationOptions) => n.animate(kf, { fill: "forwards", easing: EASE, ...o });
    // Everything starts from the page's own styles: cancelling the animations is the reset.
    const reset = () => {
      el.getAnimations({ subtree: true }).forEach((a) => a.cancel());
      level = 0;
      amp = 0;
    };

    async function loop(id: number) {
      for (;;) {
        reset();
        // 1. You talk.
        startWave();
        level = 1;
        anim(wave, [{ opacity: 0 }, { opacity: 1 }], { duration: 450 });
        await wait(2100, id);
        // 2. You stop: the words come up where the wave was.
        level = 0;
        anim(wave, [{ opacity: 1, transform: "scaleX(1)" }, { opacity: 0, transform: "scaleX(.85)" }], { duration: 560, easing: "cubic-bezier(.4, 0, .2, 1)" });
        words.forEach((w, i) =>
          anim(w, [{ opacity: 0, filter: "blur(8px)", transform: "translateY(5px)" }, { opacity: 1, filter: "blur(0px)", transform: "none" }], { duration: 560, delay: 140 + i * 45 }),
        );
        await wait(760, id);
        stopWave();
        await wait(1200, id);
        // 3. A row opens and the words that matter drop into it.
        anim(newWrap, [{ height: "0px" }, { height: `${newRow.offsetHeight}px` }], { duration: 460 });
        anim(oldWrap, [{ height: `${oldWrap.offsetHeight}px`, opacity: 1 }, { height: "0px", opacity: 0 }], { duration: 460 });
        anim(newRow, [{ backgroundColor: "rgb(47 91 234 / .3)" }, { backgroundColor: "rgb(47 91 234 / .3)", offset: 0.35 }, { backgroundColor: "rgb(47 91 234 / 0)" }], { duration: 3400, easing: "ease-out" });
        await wait(480, id);
        const size = parseFloat(getComputedStyle(said).fontSize);
        let k = 0;
        segs.forEach((seg) => {
          const to = seg.dataset.to;
          if (!to) {
            anim(seg, [{ opacity: 1, filter: "blur(0px)" }, { opacity: 0, filter: "blur(4px)" }], { duration: 280 });
            return;
          }
          const cell = newRow.querySelector<HTMLElement>(`[data-cell="${to}"]`)!;
          const range = document.createRange();
          range.selectNodeContents(cell);
          const t = range.getBoundingClientRect();
          const b = seg.getBoundingClientRect();
          const z = parseFloat(getComputedStyle(cell).fontSize) / size;
          // The amount lands on the right, the rest on the left of their cells.
          const dx = to === "amt" ? t.right - b.width * z - b.left : t.left - b.left;
          const dy = t.top + t.height / 2 - (b.top + b.height / 2);
          const delay = k++ * 110;
          anim(
            seg,
            [
              { transform: "translate(0px, 0px) scale(1)", easing: "cubic-bezier(.3, 0, .5, 1)" },
              { transform: `translate(${(dx * 0.04).toFixed(1)}px, -7px) scale(1)`, offset: 0.16, easing: "cubic-bezier(.45, 0, .2, 1)" },
              { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${z.toFixed(3)})` },
            ],
            { duration: 950, delay, easing: "linear" },
          );
          later(delay + 920, id, () => {
            anim(seg, [{ opacity: 1 }, { opacity: 0 }], { duration: 180 });
            anim(cell, [{ opacity: 0 }, { opacity: 1 }], { duration: 180 });
          });
        });
        // What you didn't say, it works out.
        later(1250, id, () =>
          (["cat", "when"] as const).forEach((c, i) => anim(newRow.querySelector(`[data-cell="${c}"]`)!, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: i * 90 })),
        );
        await wait(4600, id);
        // 4. Clear, and listen again.
        anim(newWrap, [{ height: `${newRow.offsetHeight}px` }, { height: "0px" }], { duration: 420, easing: "cubic-bezier(.4, 0, .2, 1)" });
        anim(oldWrap, [{ height: "0px", opacity: 0 }, { height: `${(oldWrap.firstElementChild as HTMLElement).offsetHeight}px`, opacity: 1 }], { duration: 420, easing: "cubic-bezier(.4, 0, .2, 1)" });
        cells.forEach((c) => anim(c, [{ opacity: 1 }, { opacity: 0 }], { duration: 260 }));
        await wait(700, id);
      }
    }

    // Play while the scene is in place: from the start on every return, and back to the start once it scrolls away.
    let active = false;
    const check = () => {
      const top = section.getBoundingClientRect().top;
      const vh = window.innerHeight;
      if (!active && Math.abs(top) < vh * 0.15) {
        active = true;
        const id = ++run;
        loop(id).catch((e) => {
          if (e !== STOP) console.error(e);
        });
      } else if (active && Math.abs(top) > vh * 0.5) {
        active = false;
        run++;
        stopWave();
        reset();
      }
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      run++;
      timers.forEach(clearTimeout);
      stopWave();
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, []);

  const last = SPEAK.rows[SPEAK.rows.length - 1];
  return (
    <div ref={root} className="sp">
      <p className="sr-only">{SPEAK.description}</p>
      <div className="sp-voice" aria-hidden>
        <svg className="sp-wave" viewBox="0 0 600 120" preserveAspectRatio="none">
          <defs>
            <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="600" y2="0">
              <stop offset="0" stopColor="#8fb8ff" stopOpacity="0" />
              <stop offset=".22" stopColor="#8fb8ff" />
              <stop offset=".5" stopColor="#ffffff" />
              <stop offset=".78" stopColor="#8fb8ff" />
              <stop offset="1" stopColor="#8fb8ff" stopOpacity="0" />
            </linearGradient>
          </defs>
          {["w3", "w2", "w1"].map((w) => (
            <path key={w} className={w} d="M0 60H600" stroke={`url(#${gradient})`} />
          ))}
        </svg>
        <p className="sp-said">
          {SPEAK.said.map((part, i) => (
            <span key={i}>
              {i > 0 && !part.tight && " "}
              <span className="seg" data-to={part.to}>
                {part.text.split(" ").map((w, j) => (
                  <span key={j}>
                    {j > 0 && " "}
                    <span className="w">{w}</span>
                  </span>
                ))}
              </span>
            </span>
          ))}
        </p>
      </div>
      <div className="sp-table" aria-hidden>
        <div className="sp-top">
          <p>{SPEAK.table}</p>
          <span>{SPEAK.app}</span>
        </div>
        <div className="sp-row head">
          {COLUMNS.map((c) => (
            <span key={c} className={`c-${c}`}>
              {SPEAK.columns[c]}
            </span>
          ))}
        </div>
        <div className="sp-new">
          <Row cells={SPEAK.added} live />
        </div>
        {SPEAK.rows.slice(0, -1).map((r) => (
          <Row key={r.item} cells={r} />
        ))}
        {/* The bottom row makes way as the new one opens, so the table keeps its height. */}
        <div className="sp-old">
          <Row cells={last} />
        </div>
      </div>
    </div>
  );
}
